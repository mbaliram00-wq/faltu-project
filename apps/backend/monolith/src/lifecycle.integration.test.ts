/**
 * Optional live lifecycle smoke (monolith + DB + seed).
 * Skips cleanly when server is down.
 *
 * Run: make dev  (or pnpm eco dev) then pnpm test:integration
 */
import { describe, it, expect, beforeAll } from 'vitest';

const BASE = process.env['API_URL'] ?? 'http://localhost:3000';
const WEBHOOK_SECRET = process.env['PAYMENT_WEBHOOK_SECRET'] ?? 'dev-webhook-secret-change-me';

const SEED = {
  buyerId: '11111111-1111-4111-8111-111111111111',
  storeId: '22222222-2222-4222-8222-222222222222',
  productId: '33333333-3333-4333-8333-333333333333',
  productPricePaisa: 4500,
} as const;

async function mintBuyerToken(): Promise<string | null> {
  try {
    process.env['JWT_SECRET'] ??= 'development-secret-not-for-production';
    const { signToken } = await import('@faltu/utils/auth');
    return signToken({ sub: SEED.buyerId, role: 'buyer' });
  } catch {
    return null;
  }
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
