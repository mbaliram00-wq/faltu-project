/**
 * E2E journey suites (J1–J9) against the live monolith.
 * Skips cleanly when the server is down (same contract as lifecycle.integration.test.ts).
 *
 * Run: make dev (or pnpm eco dev) then pnpm test:integration
 *
 * J1 — Food (menu store): order → pay → accept → prep → pack → assign → pick → deliver → settle
 * J2 — Grocery (dark store): order → pay → auto-accept → pick (short-pick evidence) → pack → deliver
 * J3 — Cancel before STORE_ACCEPTED → payment refunded + refund-ledger row
 * J8 — Grocery photo evidence storage + default-off proof policy + OTP fallback
 * J9 — Support cancellation requires an exact refund case and records the ledger/audit note
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { assertIsolatedTestDatabase } from '../../../../scripts/test-db-guard.js';
import { prisma } from '@faltu/db';
import { assertSupportRefundCaseAllowed } from '@faltu/modules/payment';
import { updateCase, withSupportRefundCaseAuthorization } from '@faltu/modules/support';

const BASE = process.env['API_URL'] ?? 'http://localhost:3000';
const WEBHOOK_SECRET = process.env['PAYMENT_WEBHOOK_SECRET'] ?? 'dev-webhook-secret-change-me';

const SEED = {
  buyerId: '11111111-1111-4111-8111-111111111111',
  adminId: '99999999-9999-4999-8999-999999999999',
  supportId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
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

/** Historical payment fixture: no checkout endpoint, gateway, or bank I/O.
 * The isolated development mock is used only to verify the existing refund
 * and authorization machinery. It is not an enabled payment provider.
 */
async function createHistoricalPaidOrder(
  buyerToken: string,
  storeId: string,
  productId: string,
  provider: 'mock' | 'razorpay' = 'mock',
): Promise<{ order: any; payment: any }> {
  assertIsolatedTestDatabase({
    testUrl: process.env.TEST_DATABASE_URL,
    devUrl: process.env.DEV_DATABASE_URL,
    nodeEnv: process.env.NODE_ENV,
  });
  if (process.env.DATABASE_URL !== process.env.TEST_DATABASE_URL ||
      !process.env.API_URL || BASE !== process.env.API_URL) {
    throw new Error('Historical fixture requires the isolated integration runtime');
  }
  const identity = await call('GET', '/me', { token: buyerToken });
  expect(identity.status).toBe(200);
  expect(identity.body.sub ?? identity.body.id).toBe(SEED.buyerId);
  const product = await prisma.product.findFirstOrThrow({ where: { id: productId, storeId } });
  const orderId = randomUUID();
  // These cases only use menu stores, which have no retail-stock reservation.
  expect(storeId).toBe(SEED.menuStoreId);
  const { order, payment } = await prisma.$transaction(async (tx) => {
    const order = await tx.order.create({ data: {
      id: orderId, buyerId: SEED.buyerId, storeId,
      status: 'PAYMENT_CONFIRMED', paymentMethod: 'PREPAID',
      totalPaisa: product.pricePaisa,
      items: { create: [{ productId, quantity: 1, unitPricePaisa: product.pricePaisa }] },
    } });
    const payment = await tx.payment.create({ data: {
      orderId, userId: SEED.buyerId, provider, amountPaisa: order.totalPaisa,
      status: 'CONFIRMED', gatewayTxId: 'historical-test-' + orderId,
    } });
    return { order, payment };
  });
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

/**
 * The assignment row and the order CAS are separate writes, so a rider can be
 * resolvable while the order is still PACKED. Poll the order itself.
 */
async function waitForAssigned(orderId: string, token: Token): Promise<void> {
  for (let i = 0; i < 40; i++) {
    const current = await call('GET', `/orders/${orderId}`, { token });
    if (current.body?.status === 'ASSIGNED') return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`order ${orderId} did not reach ASSIGNED after assignment`);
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
  await waitForAssigned(orderId, pickerToken);
  return deliveryToken!;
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

/**
 * Real rider failure/recovery path shared by food and grocery journeys.
 * The rider must explicitly record the failure reason, may retry once, and
 * can return the order to the store. A returned order is terminal for riders.
 */
async function failRetryAndReturn(
  orderId: string,
  riderToken: Token,
  buyerToken: Token,
): Promise<void> {
  const steps: { status: string; reason?: string }[] = [
    { status: 'PICKED_UP' },
    { status: 'IN_TRANSIT' },
    { status: 'FAILED_DELIVERY', reason: 'CUSTOMER_UNAVAILABLE' },
    { status: 'RE_ATTEMPT' },
    { status: 'IN_TRANSIT' },
    { status: 'FAILED_DELIVERY', reason: 'CUSTOMER_UNAVAILABLE' },
    { status: 'RETURNED' },
  ];

  for (const step of steps) {
    const result = await call('PATCH', `/orders/${orderId}/status`, {
      token: riderToken,
      body: { status: step.status, ...(step.reason ? { reason: step.reason } : {}) },
    });
    expect(result.status, `${step.status} → ${JSON.stringify(result.body)}`).toBe(200);
    expect(result.body.status).toBe(step.status);
  }

  const returned = await call('GET', `/orders/${orderId}`, { token: buyerToken });
  expect(returned.status).toBe(200);
  expect(returned.body.status).toBe('RETURNED');

  const events = await call('GET', `/orders/${orderId}/events`, { token: buyerToken });
  expect(events.status).toBe(200);
  const eventRows = events.body as { toStatus: string; note?: string }[];
  const failures = eventRows.filter((event) => event.toStatus === 'FAILED_DELIVERY');
  expect(failures).toHaveLength(2);
  expect(failures.map((event) => event.note)).toEqual([
    'CUSTOMER_UNAVAILABLE',
    'CUSTOMER_UNAVAILABLE',
  ]);
  expect(eventRows.map((event) => event.toStatus)).toContain('RETURNED');
  expect(eventRows.map((event) => event.toStatus)).not.toContain('DELIVERED');

  // A lost response after RETURNED is safe to replay and cannot release stock twice.
  const returnReplay = await call('PATCH', `/orders/${orderId}/status`, {
    token: riderToken,
    body: { status: 'RETURNED' },
  });
  expect(returnReplay.status).toBe(200);
  expect(returnReplay.body.status).toBe('RETURNED');

  // No rider action may reopen a returned order.
  const lateRetry = await call('PATCH', `/orders/${orderId}/status`, {
    token: riderToken,
    body: { status: 'RE_ATTEMPT' },
  });
  expect(lateRetry.status).toBe(403);
  const stillReturned = await call('GET', `/orders/${orderId}`, { token: buyerToken });
  expect(stillReturned.body.status).toBe('RETURNED');
}

async function createRefundCase(
  buyerToken: Token,
  supportToken: Token,
  orderId: string,
  opts: { intent?: string; status?: 'OPEN' | 'RESOLVED' | 'CLOSED' } = {},
): Promise<string> {
  const created = await call('POST', '/support', {
    token: buyerToken,
    body: {
      subject: 'Refund request',
      message: 'Please review the payment for this order.',
      orderId,
    },
  });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const caseId = created.body.id as string;
  const updated = await call('PATCH', `/support/${caseId}`, {
    token: supportToken,
    body: {
      intent: opts.intent ?? 'refund',
      ...(opts.status ? { status: opts.status } : {}),
    },
  });
  expect(updated.status, JSON.stringify(updated.body)).toBe(200);
  return caseId;
}

describe('E2E journeys (optional, live server)', () => {
  let live = false;
  let buyer: Token | null = null;
  let admin: Token | null = null;
  let support: Token | null = null;
  let partner: Token | null = null;
  let picker: Token | null = null;
  let rider: Token | null = null;

  beforeAll(async () => {
    live = await serverUp();
    if (!live) return;
    buyer = await mint(SEED.buyerId, 'buyer');
    admin = await mint(SEED.adminId, 'admin');
    support = await mint(SEED.supportId, 'support');
    partner = await mint(SEED.partnerId, 'partner', SEED.menuStoreId);
    picker = await mint(SEED.pickerId, 'picker', SEED.storeId);
    rider = await mint(SEED.riderId, 'rider');
  });

  it('deduplicates simultaneous support creates and replies per authenticated actor', async () => {
    assertIsolatedTestDatabase({
      testUrl: process.env.TEST_DATABASE_URL,
      devUrl: process.env.DEV_DATABASE_URL,
      nodeEnv: process.env.NODE_ENV,
    });
    if (!live || !buyer || !rider || process.env.DATABASE_URL !== process.env.TEST_DATABASE_URL ||
        !process.env.API_URL || BASE !== process.env.API_URL) {
      throw new Error('Support race test requires the guarded integration runtime and synthetic buyer/rider');
    }
    const headers = { 'Idempotency-Key': randomUUID() };
    const body = { subject: 'Synthetic support race', message: 'Synthetic first message' };
    const caseIds = new Set<string>();
    for (const token of [buyer, rider]) {
      const create = () => call('POST', '/support', { token, headers, body });
      const [a, b] = await Promise.all([create(), create()]);
      expect([a.status, b.status]).toEqual([201, 201]);
      expect(a.body.id).toBeTruthy();
      expect(a.body.id).toBe(b.body.id);
      caseIds.add(a.body.id);
      expect(a.body).not.toHaveProperty('idempotencyHash');
      const path = '/support/' + a.body.id + '/replies';
      const reply = () => call('POST', path, { token, headers, body: { body: 'Synthetic reply' } });
      const [c, d] = await Promise.all([reply(), reply()]);
      expect([c.status, d.status]).toEqual([201, 201]);
      expect(c.body.id).toBeTruthy();
      expect(c.body.id).toBe(d.body.id);
      expect(c.body).not.toHaveProperty('idempotencyKey');
      const changed = await call('POST', path, { token, headers, body: { body: 'Changed' } });
      expect(changed.status).toBe(409);
      expect(await prisma.supportCaseMessage.count({ where: { caseId: a.body.id } })).toBe(2);
    }
    expect(caseIds.size).toBe(2);
    expect(await prisma.supportCase.count({ where: { idempotencyKey: headers['Idempotency-Key'] } })).toBe(2);
  });

  it('J1 — food journey: COD → accept → prep → pack → assign → deliver; rider payout stays blocked without an approved rate card', async (ctx) => {
    if (!live || !buyer || !admin || !partner || !rider) {
      ctx.skip();
      return;
    }
    const { order } = await createCodOrder(buyer, SEED.menuStoreId, SEED.menuProductId);

    // Menu store does NOT auto-accept: it waits for the kitchen.
    const afterPlacement = await call('GET', `/orders/${order.id}`, { token: buyer });
    expect(afterPlacement.body.status).toBe('PAYMENT_CONFIRMED');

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
    await waitForAssigned(order.id, buyer);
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

    // COD delivery is not proof of cash collection. Verify the outstanding
    // amount through the authorized collection view, not a synthetic PSP.
    const cod = await call('GET', `/orders/${order.id}/cod`, { token: deliveryToken! });
    expect(cod.status, JSON.stringify(cod.body)).toBe(200);
    expect(cod.body.duePaisa).toBe(order.totalPaisa);
    expect(cod.body.collectedPaisa).toBe(0);

    // Rider settlement remains fail-closed until Finance/Operations approve a rate card.
    const week = isoWeek(new Date());
    const weekly = await call('POST', '/payouts/weekly', { token: admin, body: { week } });
    expect(weekly.status, JSON.stringify(weekly.body)).toBe(409);
    expect(weekly.body.error?.code).toBe('CONFLICT');
    expect(weekly.body.error?.details).toMatchObject({
      code: 'RIDER_RATE_CARD_NOT_CONFIGURED',
      week,
    });
    expect(weekly.body.error?.details?.affectedDeliveryCount).toBeGreaterThan(0);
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

  it('J2 — grocery journey: COD → auto-accept → pick (short-pick) → pack → assign → deliver', async (ctx) => {
    if (!live || !buyer || !admin || !picker || !rider) {
      ctx.skip();
      return;
    }
    const { order } = await createCodOrder(buyer, SEED.storeId, SEED.groceryProductId);

    // Dark store auto-accepts a COD order (no human accept step).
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
    const { order, payment } = await createHistoricalPaidOrder(buyer, SEED.menuStoreId, SEED.menuProductId);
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

  it('J9 — support cancellation requires an exact OPEN/RESOLVED refund case and records the refund', async (ctx) => {
    if (!live || !buyer || !admin || !support || !rider) {
      ctx.skip();
      return;
    }

    const { order: target, payment: targetPayment } = await createHistoricalPaidOrder(
      buyer,
      SEED.menuStoreId,
      SEED.menuProductId,
    );
    const { order: other } = await createHistoricalPaidOrder(
      buyer,
      SEED.menuStoreId,
      SEED.menuProductId,
    );

    const wrongOrderCase = await createRefundCase(buyer, support, other.id);
    const wrongIntentCase = await createRefundCase(buyer, support, target.id, { intent: 'delivery' });
    const closedCase = await createRefundCase(buyer, support, target.id, { status: 'CLOSED' });
    const validCase = await createRefundCase(buyer, support, target.id, { status: 'RESOLVED' });

    const attemptCancel = (caseId?: string) =>
      call('POST', `/orders/${target.id}/cancel`, {
        token: support!,
        body: {
          reason: 'Customer support refund request',
          code: 'OTHER',
          ...(caseId ? { caseId } : {}),
        },
      });

    for (const [label, response] of await Promise.all([
      attemptCancel().then((r) => ['missing case', r] as const),
      attemptCancel(wrongOrderCase).then((r) => ['wrong order', r] as const),
      attemptCancel(wrongIntentCase).then((r) => ['wrong intent', r] as const),
      attemptCancel(closedCase).then((r) => ['closed case', r] as const),
    ])) {
      expect(response.status, `${label}: ${JSON.stringify(response.body)}`).toBe(403);
    }

    const unchangedOrder = await call('GET', `/orders/${target.id}`, { token: support });
    expect(unchangedOrder.status).toBe(200);
    expect(unchangedOrder.body.status).toBe('PAYMENT_CONFIRMED');
    const unchangedPayment = await call('GET', `/payments/${targetPayment.id}`, { token: support });
    expect(unchangedPayment.status).toBe(200);
    expect(unchangedPayment.body.status).toBe('CONFIRMED');

    // Deterministic TOCTOU proof: hold the case advisory lock while the
    // durable PENDING refund claim is inserted. A concurrent case-close waits
    // for the lock, then observes the committed claim and rejects the mutation.
    const lockClaimKey = `refund_case_lock_${targetPayment.id}`;
    let claimReady!: () => void;
    const claimReadyPromise = new Promise<void>((resolve) => { claimReady = resolve; });
    let releaseClaim!: () => void;
    const releaseClaimPromise = new Promise<void>((resolve) => { releaseClaim = resolve; });
    let claimError: unknown;
    const claimTransaction = withSupportRefundCaseAuthorization(
      validCase,
      SEED.supportId,
      (supportCase) => assertSupportRefundCaseAllowed(targetPayment, supportCase),
      async (_appendAuditNote, tx) => {
        await tx.refund.create({
          data: {
            idempotencyKey: lockClaimKey,
            paymentId: targetPayment.id,
            orderId: target.id,
            amountPaisa: target.totalPaisa,
            status: 'PENDING',
            actorId: SEED.supportId,
            supportCaseId: validCase,
          },
        });
        claimReady();
        await releaseClaimPromise;
      },
    ).catch((error: unknown) => {
      claimError = error;
      claimReady();
      throw error;
    });

    try {
      await claimReadyPromise;
      if (claimError) throw claimError;
      const closeCase = updateCase(validCase, {
        status: 'CLOSED',
        agentId: SEED.supportId,
      });
      const lockProbe = await prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<Array<{ locked: boolean }>>`
          SELECT pg_try_advisory_xact_lock(19007, hashtext(${validCase})) AS locked
        `;
        return rows[0]?.locked ?? true;
      });
      expect(lockProbe).toBe(false);

      // A call that ignores the case lock would complete before this deadline.
      const closeCompletedEarly = await Promise.race([
        closeCase.then(() => true, () => true),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 100)),
      ]);
      expect(closeCompletedEarly).toBe(false);

      releaseClaim();
      await claimTransaction;
      await expect(closeCase).rejects.toMatchObject({
        statusCode: 409,
        details: expect.objectContaining({ code: 'REFUND_RECONCILIATION_REQUIRED' }),
      });
    } finally {
      releaseClaim();
      await claimTransaction.catch(() => undefined);
      await prisma.refund.deleteMany({ where: { idempotencyKey: lockClaimKey } });
    }

    const caseAfterRace = await call('GET', `/support/${validCase}`, { token: support });
    expect(caseAfterRace.status).toBe(200);
    expect(caseAfterRace.body.status).toBe('RESOLVED');

    const cancelled = await attemptCancel(validCase);
    expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
    expect(cancelled.body.refund?.paymentStatus).toBe('REFUNDED');

    const refundedPayment = await call('GET', `/payments/${targetPayment.id}`, { token: support });
    expect(refundedPayment.status).toBe(200);
    expect(refundedPayment.body.status).toBe('REFUNDED');
    expect(refundedPayment.body.refundedAmountPaisa).toBe(target.totalPaisa);

    const ledger = await call('GET', `/payments/refunds?orderId=${target.id}`, { token: admin });
    expect(ledger.status, JSON.stringify(ledger.body)).toBe(200);
    const rows = (ledger.body as { refunds?: { orderId: string; status: string; amountPaisa: number }[] }).refunds ?? [];
    expect(rows.some((row) =>
      row.orderId === target.id && row.status === 'PROCESSED' && row.amountPaisa === target.totalPaisa,
    )).toBe(true);

    const auditedCase = await call('GET', `/support/${validCase}`, { token: support });
    expect(auditedCase.status).toBe(200);
    expect(auditedCase.body.messages?.some((message: { authorRole: string; body: string }) =>
      message.authorRole === 'support' && message.body.includes('Refund issued after order cancellation'),
    )).toBe(true);

    // The other order's valid case was deliberately rejected for the target.
    // It still authorizes that exact order and lets the journey leave no pending payment behind.
    const otherCancelled = await call('POST', `/orders/${other.id}/cancel`, {
      token: support,
      body: { reason: 'Close test order', code: 'OTHER', caseId: wrongOrderCase },
    });
    expect(otherCancelled.status, JSON.stringify(otherCancelled.body)).toBe(200);
    expect(otherCancelled.body.refund?.paymentStatus).toBe('REFUNDED');

    // A PSP can report "pending" first and confirm the refund in a later
    // webhook. The durable claim must keep the case immutable until that
    // webhook records the audit marker and Support message.
    const { order: webhookOrder, payment: webhookPayment } = await createHistoricalPaidOrder(
      buyer,
      SEED.menuStoreId,
      SEED.menuProductId,
      'razorpay',
    );
    await prisma.order.update({
      where: { id: webhookOrder.id },
      data: { status: 'CANCELLED' },
    });
    const webhookCase = await createRefundCase(buyer, support, webhookOrder.id, { status: 'RESOLVED' });
    const webhookPaymentGatewayId = webhookPayment.gatewayTxId;
    const webhookPspRefundId = `rfnd_support_${webhookOrder.id.replace(/-/g, '').slice(0, 16)}`;
    const webhookRefundKey = `refund_${webhookPayment.id}`;
    await prisma.refund.create({
      data: {
        paymentId: webhookPayment.id,
        orderId: webhookOrder.id,
        amountPaisa: webhookOrder.totalPaisa,
        status: 'PENDING',
        // Simulate Razorpay creating the refund while our request times out
        // before its response (and provider refund ID) reaches Faltu.
        pspRefundId: null,
        reason: `Support case ${webhookCase}`,
        actorId: SEED.supportId,
        supportCaseId: webhookCase,
        idempotencyKey: webhookRefundKey,
      },
    });

    const refundWebhook = await call('POST', '/payments/webhook', {
      headers: { 'x-webhook-secret': WEBHOOK_SECRET },
      body: {
        event: 'refund.processed',
        payload: {
          refund: {
            entity: {
              entity: 'refund',
              id: webhookPspRefundId,
              payment_id: webhookPaymentGatewayId,
              amount: webhookOrder.totalPaisa,
              status: 'processed',
              receipt: webhookRefundKey,
              notes: { faltuRefundIdempotencyKey: webhookRefundKey },
            },
          },
        },
      },
    });
    // Production composition retires legacy callbacks, even authenticated
    // ones. A pending historical refund must remain unresolved and keep its
    // authorizing case locked until an approved reconciliation process acts.
    expect(refundWebhook.status, JSON.stringify(refundWebhook.body)).toBe(404);
    const unchangedRefund = await prisma.refund.findUniqueOrThrow({
      where: { idempotencyKey: webhookRefundKey },
    });
    expect(unchangedRefund.status).toBe('PENDING');
    expect(unchangedRefund.pspRefundId).toBeNull();
    expect(unchangedRefund.supportCaseAuditRecordedAt).toBeNull();
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: webhookPayment.id } })).status).toBe('CONFIRMED');
    const webhookAudit = await call('GET', `/support/${webhookCase}`, { token: support });
    expect(webhookAudit.status).toBe(200);
    expect(webhookAudit.body.messages?.some((message: { body: string }) =>
      message.body.includes('Refund issued:'),
    )).toBe(false);
    const closePendingCase = await call('PATCH', `/support/${webhookCase}`, {
      token: support, body: { status: 'CLOSED' },
    });
    expect(closePendingCase.status, JSON.stringify(closePendingCase.body)).toBe(409);
    expect(closePendingCase.body.error?.details?.code).toBe('REFUND_RECONCILIATION_REQUIRED');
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

    const unapprovedUpi = await collect(first, key + '.upi', 'UPI');
    expect(unapprovedUpi.status).toBe(409);
    expect(unapprovedUpi.body.error?.details?.code).toBe('DELIVERY_UPI_UNAVAILABLE');
    const unchanged = await call('GET', `/orders/${order.id}/cod`, { token: deliveryToken });
    expect(unchanged.body.collectedPaisa).toBe(0);

    const partial = await collect(first, key, 'CASH');
    expect(partial.status, JSON.stringify(partial.body)).toBe(200);
    expect(partial.body.collectedPaisa).toBe(first);
    expect(partial.body.status).toBe('PARTIAL');

    // Same key + same amount = the committed collection, not a second one.
    const replay = await collect(first, key, 'CASH');
    expect(replay.status).toBe(200);
    expect(replay.body.collectedPaisa).toBe(first);

    const receipt = await call('GET', `/orders/${order.id}/cod/collections/${encodeURIComponent(key)}`, {
      token: deliveryToken,
    });
    expect(receipt.status).toBe(200);
    expect(receipt.body).toMatchObject({ amountPaisa: first, method: 'CASH' });

    const tenderConflict = await collect(first, key, 'UPI');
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

  it('J8 — default-off photo proof rejects evidence upload and cannot close the order', async (ctx) => {
    if (!live || !buyer || !admin || !picker || !rider) {
      ctx.skip();
      return;
    }

    // This journey verifies the default-off rollout gate. It never flips a
    // shared environment flag or stores evidence the client cannot use.
    const flag = await call('GET', '/config/flags/photo_delivery_proof', { token: admin });
    expect(flag.status, JSON.stringify(flag.body)).toBe(200);
    if (flag.body?.enabled === true && flag.body?.killSwitch !== true) {
      ctx.skip();
      return;
    }

    const { order } = await createCodOrder(buyer, SEED.storeId, SEED.groceryProductId);
    // COD requires OTP; photo evidence must remain unavailable when the flag is off.
    const deliveryToken = await pickPackAndAssign(order.id, picker, rider);

    for (const status of ['PICKED_UP', 'IN_TRANSIT']) {
      const moved = await call('PATCH', `/orders/${order.id}/status`, {
        token: deliveryToken,
        body: { status },
      });
      expect(moved.status, `${status} → ${JSON.stringify(moved.body)}`).toBe(200);
    }

    // The upload route itself is flag-gated. Default-off means no storage write
    // and no server-issued evidence ID is returned.
    const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8//8/AwMDEwMDAwMDAwAkBgMB/DXemwAAAABJRU5ErkJggg==';
    const upload = await call('POST', `/orders/${order.id}/delivery-proof/photo`, {
      token: deliveryToken,
      body: { data: pngBase64, contentType: 'image/png' },
    });
    expect(upload.status, JSON.stringify(upload.body)).toBe(409);
    expect(upload.body.error?.details?.code).toBe('PROOF_TYPE_DISABLED');
    expect(upload.body.id).toBeUndefined();

    // COD requires OTP before evidence policy is evaluated; a guessed or stale
    // photo ID cannot bypass that stronger recipient-verification requirement.
    const photoSubmit = await call('POST', `/orders/${order.id}/delivery-proof`, {
      token: deliveryToken,
      body: { type: 'PHOTO', photoId: '00000000-0000-4000-8000-000000000000' },
    });
    expect(photoSubmit.status, JSON.stringify(photoSubmit.body)).toBe(409);
    expect(photoSubmit.body.error?.details?.code).toBe('OTP_REQUIRED_FOR_ORDER');

    const still = await call('GET', `/orders/${order.id}`, { token: buyer });
    expect(still.body.status).toBe('IN_TRANSIT');
    const noProof = await call('GET', `/orders/${order.id}/delivery-proof`, { token: deliveryToken });
    expect(noProof.status).toBe(404);

    // OTP is the safe supported completion path while photo proof is disabled.
    await proveDelivery(order.id, deliveryToken, buyer);
    const delivered = await call('GET', `/orders/${order.id}`, { token: buyer });
    expect(delivered.body.status).toBe('DELIVERED');
  });

  it('J10 — food rider records delivery failures, retries once, then returns the order', async (ctx) => {
    if (!live || !buyer || !partner || !rider) {
      ctx.skip();
      return;
    }
    const { order } = await createCodOrder(buyer, SEED.menuStoreId, SEED.menuProductId);

    for (const status of ['STORE_ACCEPTED', 'PICKING', 'PACKING', 'PACKED']) {
      const prepared = await call('PATCH', `/orders/${order.id}/status`, {
        token: partner,
        body: { status },
      });
      expect(prepared.status, `${status} → ${JSON.stringify(prepared.body)}`).toBe(200);
    }

    const assignedRiderId = await getAssignedRider(order.id, rider);
    const deliveryToken =
      assignedRiderId === SEED.riderId ? rider : await mint(assignedRiderId, 'rider');
    expect(deliveryToken, 'no token for the assigned food rider').toBeTruthy();

    await waitForAssigned(order.id, buyer);
    const assigned = await call('GET', `/orders/${order.id}`, { token: buyer });
    expect(assigned.body.status).toBe('ASSIGNED');
    await failRetryAndReturn(order.id, deliveryToken!, buyer);
  });

  it('J11 — grocery rider records delivery failures, retries once, then returns the order', async (ctx) => {
    if (!live || !buyer || !picker || !rider) {
      ctx.skip();
      return;
    }
    const { order } = await createCodOrder(buyer, SEED.storeId, SEED.groceryProductId);
    const deliveryToken = await pickPackAndAssign(order.id, picker, rider);
    await failRetryAndReturn(order.id, deliveryToken, buyer);
  });

  it('J12 — masked rider calling stays disabled without explicit provider and privacy approval', async (ctx) => {
    if (!live || !rider) {
      ctx.skip();
      return;
    }
    const capability = await call('GET', '/dispatch/contact-capability', { token: rider });
    expect(capability.status, JSON.stringify(capability.body)).toBe(200);
    if (capability.body?.enabled === true) {
      // A configured provider is an account/approval-specific sandbox, not a
      // shared integration fixture. Never allocate real provider numbers here.
      ctx.skip();
      return;
    }
    expect(capability.body).toEqual({ enabled: false });

    const denied = await call('POST', '/dispatch/orders/11111111-1111-4111-8111-111111111111/contact-session', {
      token: rider,
    });
    expect(denied.status, JSON.stringify(denied.body)).toBe(503);
    expect(JSON.stringify(denied.body)).not.toMatch(/\\+91\\d{8,}/);
  });

});
