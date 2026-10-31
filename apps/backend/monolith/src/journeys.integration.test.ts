/**
 * E2E journey suites (J1–J8) against the live monolith.
 * Skips cleanly when the server is down (same contract as lifecycle.integration.test.ts).
 *
 * Run: make dev (or pnpm eco dev) then pnpm test:integration
 *
 * J1 — Food (menu store): order → pay → accept → prep → pack → assign → pick → deliver → settle
 * J2 — Grocery (dark store): order → pay → auto-accept → pick (short-pick evidence) → pack → deliver
 * J3 — Cancel before STORE_ACCEPTED → payment refunded + refund-ledger row
 * J8 — Grocery photo evidence storage + default-off proof policy + OTP fallback
 */
import { describe, it, expect, beforeAll } from 'vitest';

const BASE = process.env['API_URL'] ?? 'http://localhost:3000';
const WEBHOOK_SECRET = process.env['PAYMENT_WEBHOOK_SECRET'] ?? 'dev-webhook-secret-change-me';

const SEED = {
  buyerId: '11111111-1111-4111-8111-111111111111',
  adminId: '99999999-9999-4999-8999-999999999999',
  partnerId: '88888888-8888-4888-8888-888888888888',
  pickerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  packerId: 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
  riderId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  /** Dark store (grocery — cuisine null) */
  storeId: '22222222-2222-4222-8222-222222222222',
  groceryProductId: '33333333-3333-4333-8333-333333333333',
  /** Menu store (restaurant — cuisine set) */
  menuStoreId: '61000000-0000-4000-8000-000000000001',
  menuProductId: '61000000-0000-4000-8000-000000000101',
} as const;

type Token = string;

/** ISO week string the payout-settlement batch uses (same algorithm). */
function isoWeek(date: Date): string {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 4 - (d.getDay() || 7));
  const yearStart = new Date(d.getFullYear(), 0, 1);
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

async function mint(userId: string, role: string, storeId?: string): Promise<Token | null> {
  try {
    const res = await fetch(`${BASE}/auth/dev-login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId, role, ...(storeId ? { storeId } : {}) }),
    });
    if (!res.ok) return null;
    return ((await res.json()) as { token: string }).token;
  } catch {
    return null;
  }
}

async function serverUp(): Promise<boolean> {
  try {
    const res = await fetch(`${BASE}/health`);
    return res.ok;
  } catch {
    return false;
  }
}

function auth(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
}

interface Json {
  status: number;
  body: any;
}

async function call(
  method: string,
  path: string,
  opts: { token?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<Json> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(opts.headers ?? {}),
    },
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: res.status, body };
}

/** Order → paid (webhook-confirmed). Returns the order body. */
async function createPaidOrder(
  buyerToken: string,
  storeId: string,
  productId: string,
): Promise<{ order: any; payment: any }> {
  const created = await call('POST', '/orders', {
    token: buyerToken,
    body: { storeId, items: [{ productId, quantity: 1 }] },
  });
  expect(created.status).toBe(201);
  const order = created.body;
  const checkout = await call('POST', '/payments/checkout', {
    token: buyerToken,
    body: { orderId: order.id },
  });
  expect(checkout.status).toBe(201);
  const payment = checkout.body;
  const wh = await call('POST', '/payments/webhook', {
    headers: { 'x-webhook-secret': WEBHOOK_SECRET },
    body: { paymentId: payment.id, gatewayTxId: `sim_int_${order.id.slice(0, 8)}` },
  });
  expect(wh.status).toBe(200);
  return { order, payment };
}

/**
 * Get the order to a rider. Two real dispatch modes exist:
 *  - normal: PACKED → open offers → the rider accepts one;
 *  - peak (surge ≥ 1.5): the batch collector auto-assigns, so there is no
 *    offer row to accept.
 * Either way the assigned rider is the one who may move the order — so the
 * journey follows the assignment instead of assuming a path.
 */
async function getAssignedRider(orderId: string, riderToken: string): Promise<string> {
  // Offer path first (non-peak).
  const offers = await call('GET', '/dispatch/my-offers', { token: riderToken });
  if (offers.status === 200) {
    const mine = (offers.body as { orderId: string }[]).find((o) => o.orderId === orderId);
    if (mine) {
      const accept = await call('POST', `/dispatch/offers/${orderId}/accept`, {
        token: riderToken,
        body: {},
      });
      expect(accept.status, `offer accept → ${JSON.stringify(accept.body)}`).toBe(200);
    }
  }
  // Whoever holds the assignment now drives the delivery leg.
  for (let i = 0; i < 20; i++) {
    const assignment = await call('GET', `/dispatch/assignments/${orderId}`, { token: riderToken });
    if (assignment.status === 200 && assignment.body?.riderId) return assignment.body.riderId as string;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`No rider assigned to order ${orderId}`);
}

/** COD order: no PSP step — the server confirms it at creation. */
async function createCodOrder(
  buyerToken: string,
  storeId: string,
  productId: string,
): Promise<{ order: any }> {
  const created = await call('POST', '/orders', {
    token: buyerToken,
    body: {
      storeId,
      items: [{ productId, quantity: 1 }],
      paymentMethod: 'COD',
    },
  });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  // Dark store auto-accepts on create, so the order may already be STORE_ACCEPTED.
  expect(['PAYMENT_CONFIRMED', 'STORE_ACCEPTED']).toContain(created.body.status);
  return { order: created.body };
}

/** Dark store: record the pick, pack, then hand the order to a rider. */
async function pickPackAndAssign(
  orderId: string,
  pickerToken: Token,
  riderToken: Token,
): Promise<Token> {
  // Claim the grocery floor task first. The server records Order.pickerId and
  // requires that persisted owner for every following picklist write.
  const claimed = await call('PATCH', `/orders/${orderId}/status`, {
    token: pickerToken,
    body: { status: 'PICKING' },
  });
  expect(claimed.status, `PICKING claim → ${JSON.stringify(claimed.body)}`).toBe(200);

  const picklist = await call('GET', `/orders/${orderId}/picklist`, { token: pickerToken });
  expect(picklist.status).toBe(200);
  const line = (picklist.body as { items?: { productId: string; quantity: number }[] }).items?.[0];
  expect(line, 'picklist has no line').toBeTruthy();

  const picked = await call('PATCH', `/orders/${orderId}/picklist/item`, {
    token: pickerToken,
    body: { productId: line!.productId, pickedQty: line!.quantity },
  });
  expect(picked.status, JSON.stringify(picked.body)).toBe(200);

  for (const status of ['PACKING', 'PACKED']) {
    const res = await call('PATCH', `/orders/${orderId}/status`, {
      token: pickerToken,
      body: { status },
    });
    expect(res.status, `${status} → ${JSON.stringify(res.body)}`).toBe(200);
  }

  const assignedRiderId = await getAssignedRider(orderId, riderToken);
  const deliveryToken =
    assignedRiderId === SEED.riderId ? riderToken : await mint(assignedRiderId, 'rider');
  expect(deliveryToken, 'no token for the assigned rider').toBeTruthy();
  // The assignment row and the order CAS are separate writes: wait for the
  // order itself to be ASSIGNED before the rider tries PICKED_UP.
  for (let i = 0; i < 40; i++) {
    const current = await call('GET', `/orders/${orderId}`, { token: pickerToken });
    if (current.body?.status === 'ASSIGNED') return deliveryToken!;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`order ${orderId} did not reach ASSIGNED after assignment`);
}

/**
 * Proof of delivery as the real client does it: the rider asks for a code, the
 * BUYER receives it (notification feed), the rider submits it. The rider's
 * response never carries the code; only the buyer's own feed does.
 */
async function proveDelivery(
  orderId: string,
  riderToken: Token,
  buyerToken: Token,
): Promise<void> {
  const challenge = await call('POST', `/orders/${orderId}/delivery-proof/otp`, {
    token: riderToken,
    body: {},
  });
  expect(challenge.status, JSON.stringify(challenge.body)).toBe(201);

  let otp = challenge.body?.devOtp as string | undefined;
  if (!otp) {
    const notes = await call('GET', '/notifications?type=ORDER&limit=50', { token: buyerToken });
    expect(notes.status, JSON.stringify(notes.body)).toBe(200);
    const note = (notes.body as { data?: { orderId?: string; otp?: string } }[]).find(
      (n) => n.data?.orderId === orderId && /^\d{4,8}$/.test(String(n.data?.otp ?? '')),
    );
    otp = note?.data?.otp;
  }
  expect(otp, 'no buyer OTP delivered').toMatch(/^\d{4,8}$/);

  const proof = await call('POST', `/orders/${orderId}/delivery-proof`, {
    token: riderToken,
    body: { type: 'OTP', otp },
  });
  expect(proof.status, JSON.stringify(proof.body)).toBe(200);
  expect(proof.body.orderStatus).toBe('DELIVERED');
}

describe('E2E journeys (optional, live server)', () => {
  let live = false;
  let buyer: Token | null = null;
  let admin: Token | null = null;
  let partner: Token | null = null;
  let picker: Token | null = null;
  let rider: Token | null = null;

  beforeAll(async () => {
    live = await serverUp();
    if (!live) return;
    buyer = await mint(SEED.buyerId, 'buyer');
    admin = await mint(SEED.adminId, 'admin');
    partner = await mint(SEED.partnerId, 'partner', SEED.menuStoreId);
    picker = await mint(SEED.pickerId, 'picker', SEED.storeId);
    rider = await mint(SEED.riderId, 'rider');
  });

  it('J1 — food journey: pay → accept → prep → pack → assign → pick → deliver → settle', async (ctx) => {
    if (!live || !buyer || !admin || !partner || !rider) {
      ctx.skip();
      return;
    }
    const { order, payment } = await createPaidOrder(buyer, SEED.menuStoreId, SEED.menuProductId);

    // Menu store does NOT auto-accept: it waits for the kitchen.
    const afterPay = await call('GET', `/orders/${order.id}`, { token: buyer });
    expect(afterPay.body.status).toBe('PAYMENT_CONFIRMED');

    // Partner accepts + preps + packs (menu store verbs).
    for (const status of ['STORE_ACCEPTED', 'PICKING', 'PACKING', 'PACKED']) {
      const res = await call('PATCH', `/orders/${order.id}/status`, {
        token: partner,
        body: { status },
      });
      expect(res.status, `${status} → ${JSON.stringify(res.body)}`).toBe(200);
    }

    // Dispatch: the PACKED transition offers riders (or auto-assigns at peak).
    const assignedRiderId = await getAssignedRider(order.id, rider);
    const assigned = await call('GET', `/orders/${order.id}`, { token: buyer });
    expect(assigned.body.status).toBe('ASSIGNED');
    // The delivery leg belongs to the ASSIGNED rider — not to any rider.
    const deliveryToken =
      assignedRiderId === SEED.riderId ? rider : await mint(assignedRiderId, 'rider');
    expect(deliveryToken, 'no token for the assigned rider').toBeTruthy();

    for (const status of ['PICKED_UP', 'IN_TRANSIT']) {
      const res = await call('PATCH', `/orders/${order.id}/status`, {
        token: deliveryToken!,
        body: { status },
      });
      expect(res.status, `${status} → ${JSON.stringify(res.body)}`).toBe(200);
    }
    // Delivery closes only after verified proof of delivery (server-enforced).
    await proveDelivery(order.id, deliveryToken!, buyer);

    // Money: the payment stays CONFIRMED (the order is delivered, not settled —
    // SETTLED is the refund/return close-out state). The rider's money shows up
    // in the weekly settlement, which is what a real payout runs on.
    const pay = await call('GET', `/payments/${payment.id}`, { token: buyer });
    expect(pay.body.status).toBe('CONFIRMED');
    expect(pay.body.amountPaisa).toBe(order.totalPaisa);

    const week = isoWeek(new Date());
    const weekly = await call('POST', '/payouts/weekly', { token: admin, body: { week } });
    expect([200, 201], JSON.stringify(weekly.body)).toContain(weekly.status);
    const settlements = await call(
      'GET',
      `/payouts/settlements?payeeId=${assignedRiderId}&payeeType=rider`,
      { token: admin },
    );
    expect(settlements.status, JSON.stringify(settlements.body)).toBe(200);
    const mine = (settlements.body as { week: string; orderIds: string[]; grossPaisa: number }[]).find(
      (s) => s.week === week,
    );
    // The weekly batch is a week-close SNAPSHOT: a settlement that was already
    // readied is frozen (payout-settlement "does not overwrite READY"), so the
    // order set of an existing settlement is not a reliable per-order probe.
    // What must hold: the delivering rider carries a settlement for the week
    // (the rider is on the payout ledger) with a non-zero gross.
    expect(mine, 'no rider settlement for the delivery week').toBeTruthy();
    expect(mine!.grossPaisa).toBeGreaterThan(0);
    // The per-order money input: the delivery is attributed to that rider.
    const assignment = await call('GET', `/dispatch/assignments/${order.id}`, { token: admin });
    expect(assignment.status).toBe(200);
    expect(assignment.body.riderId).toBe(assignedRiderId);

    const events = await call('GET', `/orders/${order.id}/events`, { token: buyer });
    expect(events.status).toBe(200);
    const statuses = (events.body as { toStatus: string }[]).map((e) => e.toStatus);
    for (const expected of ['PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PACKED', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED']) {
      expect(statuses, `event trail missing ${expected}`).toContain(expected);
    }
  });

  it('J2 — grocery journey: pay → auto-accept → pick (short-pick) → pack → assign → deliver', async (ctx) => {
    if (!live || !buyer || !admin || !picker || !rider) {
      ctx.skip();
      return;
    }
    const { order } = await createPaidOrder(buyer, SEED.storeId, SEED.groceryProductId);

    // Dark store auto-accepts a paid order (no human accept step).
    const accepted = await call('GET', `/orders/${order.id}`, { token: buyer });
    expect(accepted.body.status).toBe('STORE_ACCEPTED');

    // Pick floor → pack → rider assignment (shared with the COD integrity checks).
    const deliveryToken = await pickPackAndAssign(order.id, picker, rider);
    for (const status of ['PICKED_UP', 'IN_TRANSIT']) {
      const res = await call('PATCH', `/orders/${order.id}/status`, {
        token: deliveryToken,
        body: { status },
      });
      expect(res.status, `${status} → ${JSON.stringify(res.body)}`).toBe(200);
    }
    await proveDelivery(order.id, deliveryToken, buyer);
    const delivered = await call('GET', `/orders/${order.id}`, { token: buyer });
    expect(delivered.body.status).toBe('DELIVERED');
  });

  it('J3 — cancel before STORE_ACCEPTED refunds the payment and writes a ledger row', async (ctx) => {
    if (!live || !buyer || !admin) {
      ctx.skip();
      return;
    }
    const { order, payment } = await createPaidOrder(buyer, SEED.menuStoreId, SEED.menuProductId);
    const cancel = await call('POST', `/orders/${order.id}/cancel`, {
      token: buyer,
      body: { reason: 'Changed my mind', code: 'OTHER' },
    });
    expect(cancel.status, JSON.stringify(cancel.body)).toBe(200);

    const pay = await call('GET', `/payments/${payment.id}`, { token: buyer });
    expect(pay.body.status).toBe('REFUNDED');
    expect(pay.body.refundedAmountPaisa).toBe(order.totalPaisa);

    // Refund ledger (R4): the refund is an auditable row, not just a flipped flag.
    const ledger = await call('GET', `/payments/refunds?orderId=${order.id}`, { token: admin });
    expect(ledger.status, JSON.stringify(ledger.body)).toBe(200);
    const rows = (ledger.body as { refunds?: { orderId: string; amountPaisa: number; status: string }[] }).refunds ?? [];
    const row = rows.find((r) => r.orderId === order.id);
    expect(row, 'refund ledger row missing').toBeTruthy();
    expect(row!.status).toBe('PROCESSED');
    expect(row!.amountPaisa).toBe(order.totalPaisa);
  });

  it('J4 — proof gates DELIVERED and a verified proof closes it once', async (ctx) => {
    if (!live || !buyer || !picker || !rider) {
      ctx.skip();
      return;
    }
    const { order } = await createCodOrder(buyer, SEED.storeId, SEED.groceryProductId);
    const deliveryToken = await pickPackAndAssign(order.id, picker, rider);
    for (const status of ['PICKED_UP', 'IN_TRANSIT']) {
      const res = await call('PATCH', `/orders/${order.id}/status`, {
        token: deliveryToken,
        body: { status },
      });
      expect(res.status, `${status} → ${JSON.stringify(res.body)}`).toBe(200);
    }

    // The assigned rider may move the order — except into DELIVERED without proof.
    const rejected = await call('PATCH', `/orders/${order.id}/status`, {
      token: deliveryToken,
      body: { status: 'DELIVERED' },
    });
    expect(rejected.status, JSON.stringify(rejected.body)).toBe(409);
    expect(rejected.body.error?.details?.code).toBe('PROOF_REQUIRED');
    const still = await call('GET', `/orders/${order.id}`, { token: buyer });
    expect(still.body.status).toBe('IN_TRANSIT');

    await proveDelivery(order.id, deliveryToken, buyer);

    // A replayed proof cannot close a second time.
    const replay = await call('POST', `/orders/${order.id}/delivery-proof`, {
      token: deliveryToken,
      body: { type: 'PHOTO', photoUrl: 'https://example.test/pod.jpg' },
    });
    expect(replay.status).toBe(409);
    expect(replay.body.error?.details?.code).toBe('INVALID_PROOF_STATE');
  });

  it('J5 — COD is keyed: replay is safe, a different amount on the same key is not', async (ctx) => {
    if (!live || !buyer || !picker || !rider) {
      ctx.skip();
      return;
    }
    const { order } = await createCodOrder(buyer, SEED.storeId, SEED.groceryProductId);
    const deliveryToken = await pickPackAndAssign(order.id, picker, rider);
    for (const status of ['PICKED_UP', 'IN_TRANSIT']) {
      const res = await call('PATCH', `/orders/${order.id}/status`, {
        token: deliveryToken,
        body: { status },
      });
      expect(res.status, `${status} → ${JSON.stringify(res.body)}`).toBe(200);
    }
    await proveDelivery(order.id, deliveryToken, buyer);

    const due = (await call('GET', `/orders/${order.id}/cod`, { token: deliveryToken }))
      .body.duePaisa as number;
    expect(due).toBe(order.totalPaisa);
    const first = Math.floor(due / 2);
    const key = `cod.int.${order.id.slice(0, 8)}.a`;
    const collect = (amountPaisa: number, idempotencyKey?: string, method?: 'CASH' | 'UPI') =>
      call('POST', `/orders/${order.id}/cod/collect`, {
        token: deliveryToken,
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
        body: { amountPaisa, ...(method ? { method } : {}) },
      });

    // Required header — an unkeyed collect is refused, not guessed.
    const unkeyed = await collect(first);
    expect(unkeyed.status).toBe(400);

    const partial = await collect(first, key, 'UPI');
    expect(partial.status, JSON.stringify(partial.body)).toBe(200);
    expect(partial.body.collectedPaisa).toBe(first);
    expect(partial.body.status).toBe('PARTIAL');

    // Same key + same amount = the committed collection, not a second one.
    const replay = await collect(first, key, 'UPI');
    expect(replay.status).toBe(200);
    expect(replay.body.collectedPaisa).toBe(first);

    const receipt = await call('GET', `/orders/${order.id}/cod/collections/${encodeURIComponent(key)}`, {
      token: deliveryToken,
    });
    expect(receipt.status).toBe(200);
    expect(receipt.body).toMatchObject({ amountPaisa: first, method: 'UPI' });

    const tenderConflict = await collect(first, key, 'CASH');
    expect(tenderConflict.status).toBe(409);
    expect(tenderConflict.body.error?.details?.code).toBe('IDEMPOTENCY_CONFLICT');

    // Same key naming different money is a conflict.
    const conflict = await collect(1, key);
    expect(conflict.status).toBe(409);
    expect(conflict.body.error?.details?.code).toBe('IDEMPOTENCY_CONFLICT');

    // A fresh key completes the balance.
    const paid = await collect(due - first, `${key}.b`, 'CASH');
    expect(paid.status, JSON.stringify(paid.body)).toBe(200);
    expect(paid.body.collectedPaisa).toBe(due);
    expect(paid.body.status).toBe('PAID');

    // A failure can never mask collected cash.
    const fail = await call('POST', `/orders/${order.id}/cod/fail`, {
      token: deliveryToken,
      body: {},
    });
    expect(fail.status).toBe(409);
    expect(fail.body.error?.details?.code).toBe('COD_ALREADY_PAID');
  });

  it('J6 — concurrent same-key collects record the cash exactly once', async (ctx) => {
    if (!live || !buyer || !picker || !rider) {
      ctx.skip();
      return;
    }
    const { order } = await createCodOrder(buyer, SEED.storeId, SEED.groceryProductId);
    const deliveryToken = await pickPackAndAssign(order.id, picker, rider);
    const key = `cod.int.${order.id.slice(0, 8)}.same`;
    const amount = 100;
    const send = () =>
      call('POST', `/orders/${order.id}/cod/collect`, {
        token: deliveryToken,
        headers: { 'Idempotency-Key': key },
        body: { amountPaisa: amount },
      });

    const [a, b] = await Promise.all([send(), send()]);
    expect([a.status, b.status], `${JSON.stringify(a.body)} / ${JSON.stringify(b.body)}`).toEqual([
      200, 200,
    ]);
    const view = await call('GET', `/orders/${order.id}/cod`, { token: deliveryToken });
    expect(view.body.collectedPaisa).toBe(amount);
  });

  it('J7 — concurrent different-key collects cannot double-count or lose cash', async (ctx) => {
    if (!live || !buyer || !picker || !rider) {
      ctx.skip();
      return;
    }
    const { order } = await createCodOrder(buyer, SEED.storeId, SEED.groceryProductId);
    const deliveryToken = await pickPackAndAssign(order.id, picker, rider);
    const base = `cod.int.${order.id.slice(0, 8)}`;
    const amount = 100;
    const send = (idempotencyKey: string) =>
      call('POST', `/orders/${order.id}/cod/collect`, {
        token: deliveryToken,
        headers: { 'Idempotency-Key': idempotencyKey },
        body: { amountPaisa: amount },
      });

    const [a, b] = await Promise.all([send(`${base}.x`), send(`${base}.y`)]);
    // Different keys are different collections: both may be accepted, as long
    // as every accepted amount is added exactly once (no lost update) and the
    // due total is never exceeded. A loser is a clean retryable conflict.
    for (const res of [a, b]) {
      expect([200, 409], JSON.stringify(res.body)).toContain(res.status);
      if (res.status === 409) expect(res.body.error?.details?.code).toBe('COD_COLLECT_RACE');
    }
    const accepted = [a, b].filter((res) => res.status === 200).length;
    expect(accepted, 'neither collection landed').toBeGreaterThanOrEqual(1);

    const view = await call('GET', `/orders/${order.id}/cod`, { token: deliveryToken });
    expect(view.body.collectedPaisa).toBe(accepted * amount);
    expect(view.body.collectedPaisa).toBeLessThanOrEqual(view.body.duePaisa);
  });

  it('J8 — grocery photo evidence uploads, but default-off photo proof cannot close the order', async (ctx) => {
    if (!live || !buyer || !admin || !picker || !rider) {
      ctx.skip();
      return;
    }

    // This journey deliberately verifies the default-off rollout gate. Never
    // flips a shared environment flag as part of an integration test.
    const flag = await call('GET', '/config/flags/photo_delivery_proof', { token: admin });
    expect(flag.status, JSON.stringify(flag.body)).toBe(200);
    if (flag.body?.enabled === true && flag.body?.killSwitch !== true) {
      ctx.skip();
      return;
    }

    const { order } = await createPaidOrder(buyer, SEED.storeId, SEED.groceryProductId);
    expect(order.totalPaisa).toBeLessThan(50_000); // prepaid, below the OTP-only high-value threshold
    const deliveryToken = await pickPackAndAssign(order.id, picker, rider);

    for (const status of ['PICKED_UP', 'IN_TRANSIT']) {
      const moved = await call('PATCH', `/orders/${order.id}/status`, {
        token: deliveryToken,
        body: { status },
      });
      expect(moved.status, `${status} → ${JSON.stringify(moved.body)}`).toBe(200);
    }

    // A real, tiny PNG exercises JSON/base64 decoding, rider assignment ACL,
    // image storage and server-issued evidence identity through the monolith.
    const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8//8/AwMDEwMDAwMDAwAkBgMB/DXemwAAAABJRU5ErkJggg==';
    const upload = await call('POST', `/orders/${order.id}/delivery-proof/photo`, {
      token: deliveryToken,
      body: { data: pngBase64, contentType: 'image/png' },
    });
    expect(upload.status, JSON.stringify(upload.body)).toBe(201);
    expect(upload.body.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(upload.body.url).toBe(`/orders/${order.id}/delivery-proof/photo/${upload.body.id}`);

    // Public catalog image URLs must not reveal the stored evidence.
    const publicImage = await call('GET', `/images/${upload.body.id}`);
    expect(publicImage.status).toBe(404);

    // The assigned rider can read evidence only via the order-scoped route.
    const privateImage = await call('GET', upload.body.url, { token: deliveryToken });
    expect(privateImage.status).toBe(200);
    expect(String(privateImage.body ?? '')).toBeTruthy();

    // Storage success does not imply policy permission. With the flag off,
    // PHOTO cannot become proof and the order must remain IN_TRANSIT.
    const photoSubmit = await call('POST', `/orders/${order.id}/delivery-proof`, {
      token: deliveryToken,
      body: { type: 'PHOTO', photoId: upload.body.id },
    });
    expect(photoSubmit.status, JSON.stringify(photoSubmit.body)).toBe(409);
    expect(photoSubmit.body.error?.details?.code).toBe('PROOF_TYPE_DISABLED');

    const still = await call('GET', `/orders/${order.id}`, { token: buyer });
    expect(still.body.status).toBe('IN_TRANSIT');
    const noProof = await call('GET', `/orders/${order.id}/delivery-proof`, { token: deliveryToken });
    expect(noProof.status).toBe(404);

    // The safe OTP path remains usable and is the only completion route while
    // photo proof is disabled.
    await proveDelivery(order.id, deliveryToken, buyer);
    const delivered = await call('GET', `/orders/${order.id}`, { token: buyer });
    expect(delivered.body.status).toBe('DELIVERED');
  });

});
