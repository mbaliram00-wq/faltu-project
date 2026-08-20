/**
 * Optional live lifecycle smoke (monolith + DB + seed).
 * Skips cleanly when server is down.
 *
 * Run: make dev  (or pnpm eco dev) then pnpm test:integration
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { Redis } from 'ioredis';

const BASE = process.env['API_URL'] ?? 'http://localhost:3000';
const WEBHOOK_SECRET = process.env['PAYMENT_WEBHOOK_SECRET'] ?? 'dev-webhook-secret-change-me';

const SEED = {
  buyerId: '11111111-1111-4111-8111-111111111111',
  storeId: '22222222-2222-4222-8222-222222222222',
  productId: '33333333-3333-4333-8333-333333333333',
  productPricePaisa: 4500,
} as const;

async function mintTokenFor(sub: string, role: string): Promise<string | null> {
  try {
    process.env['JWT_SECRET'] ??= 'development-secret-not-for-production';
    const { signToken } = await import('@faltu/utils/auth');
    return signToken({ sub, role });
  } catch {
    return null;
  }
}

async function mintBuyerToken(): Promise<string | null> {
  return mintTokenFor(SEED.buyerId, 'buyer');
}

async function mintAdminToken(): Promise<string | null> {
  try {
    process.env['JWT_SECRET'] ??= 'development-secret-not-for-production';
    const { signToken } = await import('@faltu/utils/auth');
    return signToken({ sub: '00000000-0000-4000-8000-000000000000', role: 'admin' });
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

describe('lifecycle integration (optional)', () => {
  let token: string | null = null;
  let adminToken: string | null = null;
  let live = false;

  beforeAll(async () => {
    live = await serverUp();
    if (live) {
      token = await mintBuyerToken();
      adminToken = await mintAdminToken();
    }
  });

  it('order → checkout → webhook → cancel releases stock', async (ctx) => {
    if (!live || !token) {
      ctx.skip();
      return;
    }

    const headers = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };

    const invBefore = (await fetch(`${BASE}/inventory/${SEED.storeId}/${SEED.productId}`, {
      headers,
    }).then((r) => r.json())) as { available: number; reserved: number };

    const orderRes = await fetch(`${BASE}/orders`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        storeId: SEED.storeId,
        items: [{ productId: SEED.productId, quantity: 1 }],
      }),
    });
    expect(orderRes.status).toBe(201);
    const order = (await orderRes.json()) as { id: string; totalPaisa: number; status: string };
    expect(order.status).toBe('CREATED');
    expect(order.totalPaisa).toBe(SEED.productPricePaisa);

    const payRes = await fetch(`${BASE}/payments/checkout`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ orderId: order.id }),
    });
    expect(payRes.status).toBe(201);
    const payment = (await payRes.json()) as { id: string; amountPaisa: number };
    expect(payment.amountPaisa).toBe(order.totalPaisa);

    const whRes = await fetch(`${BASE}/payments/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-webhook-secret': WEBHOOK_SECRET,
      },
      body: JSON.stringify({
        paymentId: payment.id,
        gatewayTxId: `sim_int_${order.id.slice(0, 8)}`,
      }),
    });
    expect(whRes.status).toBe(200);

    const orderAfter = (await fetch(`${BASE}/orders/${order.id}`, { headers }).then((r) =>
      r.json(),
    )) as { status: string };
    expect(orderAfter.status).toBe('PAYMENT_CONFIRMED');

    const invMid = (await fetch(`${BASE}/inventory/${SEED.storeId}/${SEED.productId}`, {
      headers,
    }).then((r) => r.json())) as { available: number; reserved: number };
    expect(invMid.available).toBe(invBefore.available - 1);
    expect(invMid.reserved).toBe(invBefore.reserved + 1);

    // Buyer may cancel from PAYMENT_CONFIRMED → releases HARD stock
    const cancelRes = await fetch(`${BASE}/orders/${order.id}/status`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ status: 'CANCELLED' }),
    });
    expect(cancelRes.status).toBe(200);

    const invEnd = (await fetch(`${BASE}/inventory/${SEED.storeId}/${SEED.productId}`, {
      headers,
    }).then((r) => r.json())) as { available: number; reserved: number };
    expect(invEnd.available).toBe(invBefore.available);
    expect(invEnd.reserved).toBe(invBefore.reserved);
  });

  it('payments/checkout Idempotency-Key: replay returns same payment, different body → 409', async (ctx) => {
    if (!live || !token) {
      ctx.skip();
      return;
    }
    const headers = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };

    const orderRes = await fetch(`${BASE}/orders`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        storeId: SEED.storeId,
        items: [{ productId: SEED.productId, quantity: 1 }],
      }),
    });
    expect(orderRes.status).toBe(201);
    const order = (await orderRes.json()) as { id: string };

    const key = `checkout_${order.id}`;
    const body = { orderId: order.id };

    const firstRes = await fetch(`${BASE}/payments/checkout`, {
      method: 'POST',
      headers: { ...headers, 'Idempotency-Key': key },
      body: JSON.stringify(body),
    });
    expect(firstRes.status).toBe(201);
    const first = (await firstRes.json()) as { id: string; status: string };
    expect(first.status).toBe('PENDING');

    // Same key + same body → 200 with the SAME payment, no duplicate row.
    const replayRes = await fetch(`${BASE}/payments/checkout`, {
      method: 'POST',
      headers: { ...headers, 'Idempotency-Key': key },
      body: JSON.stringify(body),
    });
    expect(replayRes.status).toBe(200);
    const replay = (await replayRes.json()) as { id: string };
    expect(replay.id).toBe(first.id);

    const byOrder = (await fetch(`${BASE}/payments/by-order/${order.id}`, {
      headers,
    }).then((r) => r.json())) as { id: string };
    expect(byOrder.id).toBe(first.id);

    // Same key + different body → 409 IDEMPOTENCY_KEY_CONFLICT.
    const conflictRes = await fetch(`${BASE}/payments/checkout`, {
      method: 'POST',
      headers: { ...headers, 'Idempotency-Key': key },
      body: JSON.stringify({ orderId: order.id, provider: 'stripe' }),
    });
    expect(conflictRes.status).toBe(409);
    const conflict = (await conflictRes.json()) as {
      error: { code: string; details?: { code?: string } };
    };
    expect(conflict.error.details?.code).toBe('IDEMPOTENCY_KEY_CONFLICT');
  });

  it('payments/checkout: invalid Idempotency-Key format → 400 BAD_REQUEST', async (ctx) => {
    if (!live || !token) {
      ctx.skip();
      return;
    }
    const headers = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
    // Regex is ^[A-Za-z0-9._:-]{8,128}$ — one too-short key, one illegal char.
    for (const bad of ['short', 'bad key!']) {
      const res = await fetch(`${BASE}/payments/checkout`, {
        method: 'POST',
        headers: { ...headers, 'Idempotency-Key': bad },
        body: JSON.stringify({ orderId: '00000000-0000-4000-8000-000000000001' }),
      });
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error: { code: string; message: string } };
      expect(body.error.code).toBe('BAD_REQUEST');
      expect(body.error.message).toContain('8–128');
    }
  });

  it('payments/checkout: replay same key after CONFIRMED → 409 ORDER_NOT_PAYABLE (order-status check precedes key replay)', async (ctx) => {
    if (!live || !token) {
      ctx.skip();
      return;
    }
    const headers = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };

    const order = (await fetch(`${BASE}/orders`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        storeId: SEED.storeId,
        items: [{ productId: SEED.productId, quantity: 1 }],
      }),
    }).then((r) => r.json())) as { id: string };

    const key = `checkout_confirm_${order.id}`;
    const body = { orderId: order.id };

    const created = await fetch(`${BASE}/payments/checkout`, {
      method: 'POST',
      headers: { ...headers, 'Idempotency-Key': key },
      body: JSON.stringify(body),
    });
    expect(created.status).toBe(201);
    const payment = (await created.json()) as { id: string };

    const whRes = await fetch(`${BASE}/payments/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-webhook-secret': WEBHOOK_SECRET },
      body: JSON.stringify({
        paymentId: payment.id,
        gatewayTxId: `sim_idem_conf_${order.id.slice(0, 8)}`,
      }),
    });
    expect(whRes.status).toBe(200);

    // Actual contract (service.ts createCheckout): the order-status gate
    // (CHECKOUT_STATUSES = CREATED/PENDING_PAYMENT) runs BEFORE the
    // idempotency-key lookup, so a replayed checkout on a confirmed order is
    // 409 ORDER_NOT_PAYABLE — the row is NOT returned (see gap report).
    const replay = await fetch(`${BASE}/payments/checkout`, {
      method: 'POST',
      headers: { ...headers, 'Idempotency-Key': key },
      body: JSON.stringify(body),
    });
    expect(replay.status).toBe(409);
    const conflict = (await replay.json()) as {
      error: { code: string; details?: { code?: string } };
    };
    expect(conflict.error.code).toBe('CONFLICT');
    expect(conflict.error.details?.code).toBe('ORDER_NOT_PAYABLE');
  });

  it("payments/checkout: key reuse across users never returns the other user's payment", async (ctx) => {
    if (!live || !token || !adminToken) {
      ctx.skip();
      return;
    }
    // User B = seeded admin (only one seeded buyer; service checks are
    // role-agnostic — ownership is a userId comparison). Note: must be a sub
    // that exists in User (Order FK) — the generic mintAdminToken uses a
    // non-seeded sub (00000000-...) which fails the FK on order create.
    const adminSub = '99999999-9999-4999-8999-999999999999';
    const adminForOrders = await mintTokenFor(adminSub, 'admin');
    if (!adminForOrders) {
      ctx.skip();
      return;
    }
    const buyerA = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const userB = { Authorization: `Bearer ${adminForOrders}`, 'Content-Type': 'application/json' };

    // A: order + keyed checkout.
    const orderA = (await fetch(`${BASE}/orders`, {
      method: 'POST',
      headers: buyerA,
      body: JSON.stringify({
        storeId: SEED.storeId,
        items: [{ productId: SEED.productId, quantity: 1 }],
      }),
    }).then((r) => r.json())) as { id: string };
    const key = `checkout_cross_${Date.now()}`;
    const payRes = await fetch(`${BASE}/payments/checkout`, {
      method: 'POST',
      headers: { ...buyerA, 'Idempotency-Key': key },
      body: JSON.stringify({ orderId: orderA.id }),
    });
    expect(payRes.status).toBe(201);
    const payA = (await payRes.json()) as { id: string };

    // B replays A's key with A's order → 403 (order-ownership check precedes the key lookup).
    const bOnAOrder = await fetch(`${BASE}/payments/checkout`, {
      method: 'POST',
      headers: { ...userB, 'Idempotency-Key': key },
      body: JSON.stringify({ orderId: orderA.id }),
    });
    expect(bOnAOrder.status).toBe(403);
    const forbiddenBody = (await bOnAOrder.json()) as { error: { code: string } };
    expect(forbiddenBody.error.code).toBe('FORBIDDEN');

    // B replays A's key with B's own order → 409 IDEMPOTENCY_KEY_CONFLICT
    // (userId mismatch), never A's payment as a 200.
    const orderBRes = await fetch(`${BASE}/orders`, {
      method: 'POST',
      headers: userB,
      body: JSON.stringify({
        storeId: SEED.storeId,
        items: [{ productId: SEED.productId, quantity: 1 }],
      }),
    });
    expect(orderBRes.status).toBe(201);
    const orderB = (await orderBRes.json()) as { id: string };
    const bOnOwnOrder = await fetch(`${BASE}/payments/checkout`, {
      method: 'POST',
      headers: { ...userB, 'Idempotency-Key': key },
      body: JSON.stringify({ orderId: orderB.id }),
    });
    expect(bOnOwnOrder.status).toBe(409);
    const conflictBody = (await bOnOwnOrder.json()) as {
      error: { code: string; details?: { code?: string; paymentId?: string } };
    };
    expect(conflictBody.error.code).toBe('CONFLICT');
    expect(conflictBody.error.details?.code).toBe('IDEMPOTENCY_KEY_CONFLICT');
    expect(conflictBody.error.details?.paymentId).toBe(payA.id);
  });

  it('payments/checkout: concurrent same-key double-tap → one payment (201 + 409 PAYMENT_EXISTS, same row)', async (ctx) => {
    if (!live || !token) {
      ctx.skip();
      return;
    }
    const headers = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };

    const order = (await fetch(`${BASE}/orders`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        storeId: SEED.storeId,
        items: [{ productId: SEED.productId, quantity: 1 }],
      }),
    }).then((r) => r.json())) as { id: string };

    const key = `checkout_race_${Date.now()}`;
    const body = { orderId: order.id };
    const [a, b] = await Promise.all([
      fetch(`${BASE}/payments/checkout`, {
        method: 'POST',
        headers: { ...headers, 'Idempotency-Key': key },
        body: JSON.stringify(body),
      }),
      fetch(`${BASE}/payments/checkout`, {
        method: 'POST',
        headers: { ...headers, 'Idempotency-Key': key },
        body: JSON.stringify(body),
      }),
    ]);
    // Actual contract: exactly one payment row. The loser surfaces the
    // orderId unique-constraint violation FIRST (Payment.orderId is @unique),
    // so it gets 409 PAYMENT_EXISTS — not a 200 replay (see gap report:
    // idempotencyKey-unique race path is masked by the orderId-unique check).
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const winner = a.status === 201 ? (await a.json()) : (await b.json());
    const loser = a.status === 201 ? b : a;
    const loserBody = (await loser.json()) as {
      error: { code: string; details?: { code?: string; orderId?: string } };
    };
    expect(loserBody.error.code).toBe('CONFLICT');
    expect(loserBody.error.details?.code).toBe('PAYMENT_EXISTS');
    expect(loserBody.error.details?.orderId).toBe(order.id);

    // The one payment row is the winner's — replay now returns it as 200.
    const byOrder = (await fetch(`${BASE}/payments/by-order/${order.id}`, {
      headers,
    }).then((r) => r.json())) as { id: string };
    expect(byOrder.id).toBe((winner as { id: string }).id);
    const replay = await fetch(`${BASE}/payments/checkout`, {
      method: 'POST',
      headers: { ...headers, 'Idempotency-Key': key },
      body: JSON.stringify(body),
    });
    expect(replay.status).toBe(200);
    const replayed = (await replay.json()) as { id: string };
    expect(replayed.id).toBe((winner as { id: string }).id);
  });

  it('orders Idempotency-Key: replay same key → same order; different body ignored (200)', async (ctx) => {
    if (!live || !token) {
      ctx.skip();
      return;
    }
    const headers = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
    const key = `order_create_${Date.now()}`;
    const body = {
      storeId: SEED.storeId,
      items: [{ productId: SEED.productId, quantity: 1 }],
    };

    const firstRes = await fetch(`${BASE}/orders`, {
      method: 'POST',
      headers: { ...headers, 'Idempotency-Key': key },
      body: JSON.stringify(body),
    });
    expect(firstRes.status).toBe(201);
    const first = (await firstRes.json()) as { id: string; totalPaisa: number };
    expect(first.totalPaisa).toBe(SEED.productPricePaisa);

    // Same key + same body → 200 with the SAME order.
    const replayRes = await fetch(`${BASE}/orders`, {
      method: 'POST',
      headers: { ...headers, 'Idempotency-Key': key },
      body: JSON.stringify(body),
    });
    expect(replayRes.status).toBe(200);
    const replay = (await replayRes.json()) as { id: string };
    expect(replay.id).toBe(first.id);

    // Same key + DIFFERENT body → handler resolves the key before creating:
    // still 200 with the original order, body NOT applied (actual contract —
    // orders do not body-compare, unlike payments/checkout).
    const diffRes = await fetch(`${BASE}/orders`, {
      method: 'POST',
      headers: { ...headers, 'Idempotency-Key': key },
      body: JSON.stringify({
        storeId: SEED.storeId,
        items: [{ productId: SEED.productId, quantity: 2 }],
      }),
    });
    expect(diffRes.status).toBe(200);
    const diff = (await diffRes.json()) as { id: string; totalPaisa: number };
    expect(diff.id).toBe(first.id);
    expect(diff.totalPaisa).toBe(SEED.productPricePaisa);

    // Mapping lives in Redis with the documented 24h TTL.
    const redis = new Redis(process.env['REDIS_URL'] ?? 'redis://localhost:6379');
    try {
      const ttl = await redis.ttl(`faltu:idem:orders:${key}`);
      expect(ttl).toBeGreaterThan(86_000);
      expect(ttl).toBeLessThanOrEqual(86_400);
    } finally {
      redis.disconnect();
    }
  });

  it('orders Idempotency-Key: invalid format → 400 BAD_REQUEST', async (ctx) => {
    if (!live || !token) {
      ctx.skip();
      return;
    }
    const headers = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
    for (const bad of ['short', 'bad key!']) {
      const res = await fetch(`${BASE}/orders`, {
        method: 'POST',
        headers: { ...headers, 'Idempotency-Key': bad },
        body: JSON.stringify({
          storeId: SEED.storeId,
          items: [{ productId: SEED.productId, quantity: 1 }],
        }),
      });
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error: { code: string; message: string } };
      expect(body.error.code).toBe('BAD_REQUEST');
      expect(body.error.message).toContain('8–128');
    }
  });

  it('orders Idempotency-Key: concurrent same-key double-tap returns one order id', async (ctx) => {
    if (!live || !token) {
      ctx.skip();
      return;
    }
    const headers = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
    const key = `order_race_${Date.now()}`;
    const body = {
      storeId: SEED.storeId,
      items: [{ productId: SEED.productId, quantity: 1 }],
    };
    const [a, b] = await Promise.all([
      fetch(`${BASE}/orders`, {
        method: 'POST',
        headers: { ...headers, 'Idempotency-Key': key },
        body: JSON.stringify(body),
      }),
      fetch(`${BASE}/orders`, {
        method: 'POST',
        headers: { ...headers, 'Idempotency-Key': key },
        body: JSON.stringify(body),
      }),
    ]);
    // SETNX dedup: one create, one replay of the winner's order id.
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    const orderA = (await a.json()) as { id: string };
    const orderB = (await b.json()) as { id: string };
    expect(orderA.id).toBe(orderB.id);
  });

  it('C2.3: synthetic PSP report with 1 deliberate mismatch is flagged', async (ctx) => {
    if (!live || !token || !adminToken) {
      ctx.skip();
      return;
    }
    const buyerHeaders = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const adminHeaders = { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' };

    // Seed a CONFIRMED payment in the internal ledger (4500 paisa).
    const orderRes = await fetch(`${BASE}/orders`, {
      method: 'POST',
      headers: buyerHeaders,
      body: JSON.stringify({
        storeId: SEED.storeId,
        items: [{ productId: SEED.productId, quantity: 1 }],
      }),
    });
    expect(orderRes.status).toBe(201);
    const order = (await orderRes.json()) as { id: string; totalPaisa: number };
    const payRes = await fetch(`${BASE}/payments/checkout`, {
      method: 'POST',
      headers: buyerHeaders,
      body: JSON.stringify({ orderId: order.id }),
    });
    expect(payRes.status).toBe(201);
    const payment = (await payRes.json()) as { id: string };
    const whRes = await fetch(`${BASE}/payments/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-webhook-secret': WEBHOOK_SECRET },
      body: JSON.stringify({ paymentId: payment.id, gatewayTxId: `sim_c23_${order.id.slice(0, 8)}` }),
    });
    expect(whRes.status).toBe(200);

    // PSP report omits ₹5 of the internal ₹45 → deliberate MISMATCH_UNDER.
    const batchId = `sim_c23_${Date.now()}`;
    const ingestRes = await fetch(`${BASE}/payouts/financial-settlement`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        reportDate: new Date().toISOString().slice(0, 10),
        provider: 'razorpay',
        pspBatchId: batchId,
        pspGrossPaisa: 4_000,
        pspFeesPaisa: 0,
        pspNetPaisa: 4_000,
        rawReport: { rows: 1 },
      }),
    });
    expect(ingestRes.status).toBe(201);
    const ingested = (await ingestRes.json()) as { status: string; variancePaisa: number };
    expect(ingested.status).toBe('MISMATCH_UNDER');
    expect(ingested.variancePaisa).toBeLessThan(-1_000);

    const mismatches = (await fetch(`${BASE}/payouts/mismatches?limit=5`, {
      headers: adminHeaders,
    }).then((r) => r.json())) as { pspBatchId: string; status: string }[];
    expect(mismatches.some((m) => m.pspBatchId === batchId && m.status === 'MISMATCH_UNDER')).toBe(true);
  });
});
