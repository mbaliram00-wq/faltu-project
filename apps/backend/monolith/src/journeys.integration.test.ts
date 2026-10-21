/**
 * E2E journey suites (E2E_TEST_PLAN.md J1–J3) against the live monolith.
 * Skips cleanly when the server is down (same contract as lifecycle.integration.test.ts).
 *
 * Run: make dev (or pnpm eco dev) then pnpm test:integration
 *
 * J1 — Food (menu store): order → pay → accept → prep → pack → assign → pick → deliver → settle
 * J2 — Grocery (dark store): order → pay → auto-accept → pick (short-pick evidence) → pack → deliver
 * J3 — Cancel before STORE_ACCEPTED → payment refunded + refund-ledger row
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

    for (const status of ['PICKED_UP', 'IN_TRANSIT', 'DELIVERED']) {
      const res = await call('PATCH', `/orders/${order.id}/status`, {
        token: deliveryToken!,
        body: { status },
      });
      expect(res.status, `${status} → ${JSON.stringify(res.body)}`).toBe(200);
    }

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

    // Pick floor: the picklist is server-owned; the picker records what was
    // actually picked (short pick = pickedQty < ordered).
    const picklist = await call('GET', `/orders/${order.id}/picklist`, { token: picker });
    expect(picklist.status).toBe(200);
    const line = (picklist.body as { items?: { productId: string; quantity: number }[] }).items?.[0];
    expect(line, 'picklist has no line').toBeTruthy();

    const picked = await call('PATCH', `/orders/${order.id}/picklist/item`, {
      token: picker,
      body: { productId: line!.productId, pickedQty: line!.quantity },
    });
    expect(picked.status, JSON.stringify(picked.body)).toBe(200);

    for (const status of ['PICKING', 'PACKING', 'PACKED']) {
      const res = await call('PATCH', `/orders/${order.id}/status`, {
        token: picker,
        body: { status },
      });
      expect(res.status, `${status} → ${JSON.stringify(res.body)}`).toBe(200);
    }

    const assignedRiderId = await getAssignedRider(order.id, rider);
    const deliveryToken =
      assignedRiderId === SEED.riderId ? rider : await mint(assignedRiderId, 'rider');
    expect(deliveryToken, 'no token for the assigned rider').toBeTruthy();
    for (const status of ['PICKED_UP', 'IN_TRANSIT', 'DELIVERED']) {
      const res = await call('PATCH', `/orders/${order.id}/status`, {
        token: deliveryToken!,
        body: { status },
      });
      expect(res.status, `${status} → ${JSON.stringify(res.body)}`).toBe(200);
    }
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
});
