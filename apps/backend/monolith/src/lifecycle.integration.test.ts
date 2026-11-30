/**
 * Optional live lifecycle smoke (monolith + DB + seed).
 * Skips cleanly when server is down.
 *
 * Run: make dev  (or pnpm eco dev) then pnpm test:integration
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { prisma } from '@faltu/db';
import { createCheckout, markRefunded, type PaymentServiceDeps } from '@faltu/modules/payment';
import { assertIsolatedTestDatabase } from '../../../../scripts/test-db-guard.js';

const BASE = process.env['API_URL'] ?? 'http://localhost:3000';

const SEED = {
  buyerId: '11111111-1111-4111-8111-111111111111',
  storeId: '22222222-2222-4222-8222-222222222222',
  productId: '33333333-3333-4333-8333-333333333333',
  productPricePaisa: 4500,
} as const;

async function mintTokenFor(sub: string, role: string): Promise<string | null> {
  try {
    const res = await fetch(`${BASE}/auth/dev-login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId: sub, role }),
    });
    if (!res.ok) return null;
    return ((await res.json()) as { token: string }).token;
  } catch {
    return null;
  }
}

async function mintBuyerToken(): Promise<string | null> {
  return mintTokenFor(SEED.buyerId, 'buyer');
}

async function mintAdminToken(): Promise<string | null> {
  return mintTokenFor('99999999-9999-4999-8999-999999999999', 'admin');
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

  it('unavailable prepaid leaves stock untouched; COD auto-accept and cancellation release stock', async (ctx) => {
    if (!live || !token) {
      ctx.skip();
      return;
    }

    // Use an exclusive SKU: other integration files concurrently reserve the
    // shared demo product. Keep the exact quantity assertions, and require the
    // guarded disposable DB before creating synthetic fixture records.
    assertIsolatedTestDatabase({
      testUrl: process.env.TEST_DATABASE_URL,
      devUrl: process.env.DEV_DATABASE_URL,
      nodeEnv: process.env.NODE_ENV,
    });
    if (process.env.DATABASE_URL !== process.env.TEST_DATABASE_URL ||
        !process.env.API_URL || BASE !== process.env.API_URL) {
      throw new Error('COD stock fixture requires the isolated integration runtime');
    }
    expect(adminToken).toBeTruthy();
    const productId = randomUUID();
    await prisma.$transaction(async (tx) => {
      await tx.product.create({ data: {
        id: productId, storeId: SEED.storeId, name: 'Isolated COD cancellation SKU',
        pricePaisa: SEED.productPricePaisa,
      } });
      await tx.stockSlot.create({ data: {
        storeId: SEED.storeId, productId, quantity: 10, status: 'AVAILABLE',
      } });
    });
    // The disposable test database is dropped by global teardown.

    const headers = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };

    // Inventory levels are store-managed data: reads need an authorized
    // principal (buyer gets 403 — access.ts hardening). Use the admin token.
    const adminHeaders = {
      Authorization: `Bearer ${adminToken}`,
      'Content-Type': 'application/json',
    };
    const invBefore = (await fetch(`${BASE}/inventory/${SEED.storeId}/${productId}`, {
      headers: adminHeaders,
    }).then((r) => r.json())) as { available: number; reserved: number };

    expect(invBefore.available).toBe(10);
    expect(invBefore.reserved).toBe(0);

    // The integration monolith explicitly disables YouPI. Reject both the
    // legacy omitted tender and explicit PREPAID before any durable writes.
    for (const paymentMethod of [undefined, 'PREPAID'] as const) {
      const key = randomUUID();
      const rejected = await fetch(`${BASE}/orders`, {
        method: 'POST',
        headers: { ...headers, 'Idempotency-Key': key },
        body: JSON.stringify({
          storeId: SEED.storeId,
          paymentMethod,
          items: [{ productId, quantity: 1 }],
        }),
      });
      expect(rejected.status).toBe(409);
      expect(await rejected.json()).toMatchObject({
        error: { details: { code: 'ONLINE_PAYMENT_UNAVAILABLE' } },
      });
      expect(await prisma.orderCreationIdempotency.count({
        where: { buyerId: SEED.buyerId, key },
      })).toBe(0);
      expect(await prisma.orderItem.count({ where: { productId } })).toBe(0);

      const invRejected = await fetch(`${BASE}/inventory/${SEED.storeId}/${productId}`, {
        headers: adminHeaders,
      });
      expect(invRejected.status).toBe(200);
      expect(await invRejected.json()).toMatchObject({
        available: invBefore.available,
        reserved: invBefore.reserved,
      });
    }

    const orderRes = await fetch(`${BASE}/orders`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        storeId: SEED.storeId,
        paymentMethod: 'COD',
        items: [{ productId: productId, quantity: 1 }],
      }),
    });
    expect(orderRes.status).toBe(201);
    const order = (await orderRes.json()) as { id: string; totalPaisa: number; deliveryFeePaisa: number; status: string };
    expect(order.status).toBe('STORE_ACCEPTED');
    // Exact amount decomposition: no tips/discounts in this seed purchase.
    expect(Number.isSafeInteger(order.deliveryFeePaisa)).toBe(true);
    expect(order.deliveryFeePaisa).toBeGreaterThanOrEqual(0);
    expect(order.totalPaisa).toBe(SEED.productPricePaisa + order.deliveryFeePaisa);

    // COD acceptance is an order transition, not evidence of cash collection
    // or a captured online payment. Inspect the durable financial records.
    expect(await prisma.order.findUnique({ where: { id: order.id } })).toMatchObject({
      paymentMethod: 'COD',
      codDuePaisa: order.totalPaisa,
      codCollectedPaisa: 0,
      codStatus: 'UNPAID',
    });
    expect(await prisma.payment.findUnique({ where: { orderId: order.id } })).toBeNull();

    const orderAfter = (await fetch(`${BASE}/orders/${order.id}`, { headers }).then((r) =>
      r.json(),
    )) as { status: string };
    // Mode Q (CONTEXT.md "Auto-accept"): the seeded demo store is dark
    // (cuisine null), so a paid order has no human accept step and moves
    // straight to STORE_ACCEPTED (actor system:auto-accept). A menu store
    // would stop at PAYMENT_CONFIRMED for the kitchen.
    expect(orderAfter.status).toBe('STORE_ACCEPTED');

    const invMid = (await fetch(`${BASE}/inventory/${SEED.storeId}/${productId}`, {
      headers: adminHeaders,
    }).then((r) => r.json())) as { available: number; reserved: number };
    expect(invMid.available).toBe(invBefore.available - 1);
    expect(invMid.reserved).toBe(invBefore.reserved + 1);

    // Buyer may cancel from STORE_ACCEPTED → releases the HARD reserve
    const cancelRes = await fetch(`${BASE}/orders/${order.id}/status`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ status: 'CANCELLED' }),
    });
    expect(cancelRes.status).toBe(200);

    const invEnd = (await fetch(`${BASE}/inventory/${SEED.storeId}/${productId}`, {
      headers: adminHeaders,
    }).then((r) => r.json())) as { available: number; reserved: number };
    expect(invEnd.available).toBe(invBefore.available);
    expect(invEnd.reserved).toBe(invBefore.reserved);

    // Cancelling an uncollected COD order cannot produce a PSP refund or
    // manufacture collection evidence. Do not assume cancellation clears due.
    expect(await prisma.order.findUnique({ where: { id: order.id } })).toMatchObject({
      status: 'CANCELLED',
      paymentMethod: 'COD',
      codCollectedPaisa: 0,
    });
    expect(await prisma.payment.findUnique({ where: { orderId: order.id } })).toBeNull();
    expect(await prisma.refund.count({ where: { orderId: order.id } })).toBe(0);
    expect(await prisma.codCollection.count({ where: { orderId: order.id } })).toBe(0);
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

  it('orders Idempotency-Key: replay same key → same COD order; different body rejected (409)', async (ctx) => {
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
      paymentMethod: 'COD',
      items: [{ productId: SEED.productId, quantity: 1 }],
    };

    const firstRes = await fetch(`${BASE}/orders`, {
      method: 'POST',
      headers: { ...headers, 'Idempotency-Key': key },
      body: JSON.stringify(body),
    });
    expect(firstRes.status).toBe(201);
    const first = (await firstRes.json()) as { id: string; totalPaisa: number; deliveryFeePaisa: number };
    expect(Number.isSafeInteger(first.deliveryFeePaisa)).toBe(true);
    expect(first.deliveryFeePaisa).toBeGreaterThanOrEqual(0);
    expect(first.totalPaisa).toBe(SEED.productPricePaisa + first.deliveryFeePaisa);

    // Same key + same body → 200 with the SAME order.
    const replayRes = await fetch(`${BASE}/orders`, {
      method: 'POST',
      headers: { ...headers, 'Idempotency-Key': key },
      body: JSON.stringify(body),
    });
    expect(replayRes.status).toBe(200);
    const replay = (await replayRes.json()) as { id: string };
    expect(replay.id).toBe(first.id);

    // Same key + DIFFERENT body → 409 IDEMPOTENCY_KEY_CONFLICT (durable idempotency
    // now body-compares, like payments/checkout). The original order is untouched.
    const diffRes = await fetch(`${BASE}/orders`, {
      method: 'POST',
      headers: { ...headers, 'Idempotency-Key': key },
      body: JSON.stringify({
        storeId: SEED.storeId,
        paymentMethod: 'COD',
        items: [{ productId: SEED.productId, quantity: 2 }],
      }),
    });
    expect(diffRes.status).toBe(409);
    const diffBody = (await diffRes.json()) as { error?: { details?: { code?: string } } };
    expect(diffBody.error?.details?.code).toBe('IDEMPOTENCY_KEY_CONFLICT');

    // Mapping now lives in the durable OrderCreationIdempotency table (survives
    // Redis loss). Verify the committed row binds the buyer + key + orderId.
    // (No Redis TTL assertion — Redis is no longer on this path.)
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
          paymentMethod: 'COD',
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
      paymentMethod: 'COD',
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
    // One durable claim wins. A concurrent loser can replay immediately or
    // receive the documented in-flight response if the winner takes longer.
    expect([a.status, b.status].filter(status => status === 201)).toHaveLength(1);
    const winner = a.status === 201 ? a : b;
    const loser = a.status === 201 ? b : a;
    const orderA = (await winner.json()) as { id: string };
    if (loser.status === 409) {
      expect(await loser.json()).toMatchObject({ error: { details: { code: 'IDEMPOTENCY_IN_FLIGHT' } } });
    } else {
      expect(loser.status).toBe(200);
      expect(await loser.json()).toMatchObject({ id: orderA.id });
    }
    const replay = await fetch(`${BASE}/orders`, {
      method: 'POST',
      headers: { ...headers, 'Idempotency-Key': key },
      body: JSON.stringify(body),
    });
    expect(replay.status).toBe(200);
    expect(await replay.json()).toMatchObject({ id: orderA.id });
    const list = (await fetch(`${BASE}/orders`, { headers }).then((r) => r.json())) as {
      id: string;
    }[];
    expect(list.filter((o) => o.id === orderA.id).length).toBe(1);
  });

  it('C2.3: synthetic PSP report with 1 deliberate mismatch is flagged', async (ctx) => {
    if (!live || !token || !adminToken) {
      ctx.skip();
      return;
    }
    const adminHeaders = { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' };
    assertIsolatedTestDatabase({
      testUrl: process.env.TEST_DATABASE_URL,
      devUrl: process.env.DEV_DATABASE_URL,
      nodeEnv: process.env.NODE_ENV,
    });
    if (process.env.DATABASE_URL !== process.env.TEST_DATABASE_URL) {
      throw new Error('Historical settlement fixture requires the guarded disposable database');
    }
    // Historical ledger fixture on a dedicated UTC day. No provider capture
    // or webhook is called; 2500 paisa exceeds the 1000-paisa tolerance.
    const reportDate = '2000-01-02';
    const fixtureTime = new Date(reportDate + 'T12:00:00Z');
    const order = await prisma.order.create({ data: {
      buyerId: SEED.buyerId, storeId: SEED.storeId, status: 'PAYMENT_CONFIRMED',
      totalPaisa: 4500, paymentMethod: 'PREPAID', createdAt: fixtureTime,
    } });
    await prisma.payment.create({ data: {
      orderId: order.id, userId: SEED.buyerId, amountPaisa: 4500,
      status: 'CONFIRMED', provider: 'razorpay', gatewayTxId: 'historical-settlement-' + order.id,
      createdAt: fixtureTime,
    } });
    const batchId = `sim_c23_${Date.now()}`;
    const ingestRes = await fetch(`${BASE}/payouts/financial-settlement`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        reportDate,
        provider: 'razorpay',
        pspBatchId: batchId,
        pspGrossPaisa: 2_000,
        pspFeesPaisa: 0,
        pspNetPaisa: 2_000,
        rawReport: { rows: 1 },
      }),
    });
    expect(ingestRes.status).toBe(201);
    const ingested = (await ingestRes.json()) as { status: string; variancePaisa: number };
    expect(ingested.status).toBe('MISMATCH_UNDER');
    expect(ingested.variancePaisa).toBe(-2_500);

    const mismatches = (await fetch(`${BASE}/payouts/mismatches?limit=5`, {
      headers: adminHeaders,
    }).then((r) => r.json())) as { pspBatchId: string; status: string }[];
    expect(mismatches.some((m) => m.pspBatchId === batchId && m.status === 'MISMATCH_UNDER')).toBe(true);
  });
});

/**
 * Exercise YouPI's persistence boundary using the real disposable database
 * and deterministic injected adapter. No PSP network calls, bank settlement,
 * stock mutation, or legacy confirmation endpoint is involved.
 */
describe('isolated YouPI checkout persistence', () => {
  async function fixture() {
    assertIsolatedTestDatabase({
      testUrl: process.env.TEST_DATABASE_URL,
      devUrl: process.env.DEV_DATABASE_URL,
      nodeEnv: process.env.NODE_ENV,
    });
    if (process.env.DATABASE_URL !== process.env.TEST_DATABASE_URL) {
      throw new Error('Payment fixture requires the guarded disposable database');
    }
    const buyerId = randomUUID();
    const storeId = randomUUID();
    const orderId = randomUUID();
    const key = 'isolated-youpi-' + randomUUID();
    await prisma.user.create({ data: { id: buyerId, role: 'buyer' } });
    await prisma.store.create({ data: { id: storeId, name: 'isolated-youpi-' + storeId } });
    await prisma.order.create({ data: { id: orderId, buyerId, storeId, status: 'CREATED',
      paymentMethod: 'PREPAID', totalPaisa: 4500 } });
    let providerCalls = 0;
    const deps: PaymentServiceDeps = {
      getOrder: async (id) => prisma.order.findUnique({
        where: { id }, select: { id: true, buyerId: true, totalPaisa: true, status: true, paymentMethod: true },
      }),
      youpi: {
        async createPayment({ paymentId }) {
          providerCalls++;
          // This is an inert fixture URL, never opened or fetched.
          const session = 'test-' + paymentId;
          return { paymentId: session, checkoutUrl: 'https://checkout.invalid/' + session };
        },
        verifyWebhook() { throw new Error('No callbacks accepted by checkout fixture'); },
      },
      onConfirmed: async () => { throw new Error('A hosted session cannot confirm payment'); },
    };
    const input = { orderId, userId: buyerId, idempotencyKey: key };
    return {
      buyerId, orderId, storeId, input, deps,
      providerCalls: () => providerCalls,
      async cleanup() {
        await prisma.payment.deleteMany({ where: { orderId } });
        await prisma.order.deleteMany({ where: { id: orderId } });
        await prisma.store.deleteMany({ where: { id: storeId } });
        await prisma.user.deleteMany({ where: { id: buyerId } });
      },
    };
  }

  it('replays the same key and rejects a different order for the same key', async () => {
    const f = await fixture();
    const other = await fixture();
    try {
      const first = await createCheckout(f.input, f.deps);
      const replay = await createCheckout(f.input, f.deps);
      expect(first.replayed).toBe(false);
      expect(replay.replayed).toBe(true);
      expect(replay.payment.id).toBe(first.payment.id);
      expect(replay.payment.youpiPaymentId).toBe(first.payment.youpiPaymentId);
      expect(replay.payment.amountPaisa).toBe(4500);
      expect(replay.payment.status).toBe('PENDING');
      await expect(createCheckout({ ...other.input, idempotencyKey: f.input.idempotencyKey }, other.deps))
        .rejects.toMatchObject({ details: { code: 'IDEMPOTENCY_KEY_CONFLICT' } });
      expect(await prisma.payment.count({ where: { orderId: other.orderId } })).toBe(0);
    } finally { await other.cleanup(); await f.cleanup(); }
  });

  it('rejects another buyer before provider I/O and never creates their payment', async () => {
    const f = await fixture();
    const other = await fixture();
    try {
      await createCheckout(f.input, f.deps);
      const calls = f.providerCalls();
      await expect(createCheckout({ ...f.input, userId: other.buyerId }, f.deps))
        .rejects.toMatchObject({ statusCode: 403 });
      expect(f.providerCalls()).toBe(calls);
      expect(await prisma.payment.count({ where: { orderId: f.orderId } })).toBe(1);
    } finally { await other.cleanup(); await f.cleanup(); }
  });

  it('concurrent same-key requests converge on one durable pending session', async () => {
    const f = await fixture();
    try {
      const [a, b] = await Promise.all([createCheckout(f.input, f.deps), createCheckout(f.input, f.deps)]);
      expect([a.replayed, b.replayed].sort()).toEqual([false, true]);
      expect(a.payment.id).toBe(b.payment.id);
      expect(a.payment.youpiPaymentId).toBe(b.payment.youpiPaymentId);
      expect(await prisma.payment.count({ where: { orderId: f.orderId } })).toBe(1);
      expect((await prisma.order.findUniqueOrThrow({ where: { id: f.orderId } })).status).toBe('CREATED');
    } finally { await f.cleanup(); }
  });

  it('does not expose a pending hosted URL after cancellation', async () => {
    const f = await fixture();
    try {
      const first = await createCheckout(f.input, f.deps);
      // Deliberate fixture state change, not an application transition.
      await prisma.order.update({ where: { id: f.orderId }, data: { status: 'CANCELLED' } });
      const calls = f.providerCalls();
      await expect(createCheckout(f.input, f.deps))
        .rejects.toMatchObject({ details: { code: 'ORDER_NOT_PAYABLE' } });
      expect(f.providerCalls()).toBe(calls);
      expect((await prisma.payment.findUniqueOrThrow({ where: { id: first.payment.id } })).status).toBe('PENDING');
    } finally { await f.cleanup(); }
  });

  it('retains historical confirmed payment replay without initiating another session or refund', async () => {
    const f = await fixture();
    try {
      // A synthetic historical row in a disposable DB is fixture evidence,
      // not evidence of a bank capture or an authorized production transition.
      const row = await prisma.payment.create({ data: {
        orderId: f.orderId, userId: f.buyerId, provider: 'youpi',
        amountPaisa: 4500, status: 'CONFIRMED', idempotencyKey: f.input.idempotencyKey,
      } });
      await prisma.order.update({ where: { id: f.orderId }, data: { status: 'PAYMENT_CONFIRMED' } });
      const replay = await createCheckout(f.input, f.deps);
      expect(replay.replayed).toBe(true);
      expect(replay.payment.id).toBe(row.id);
      expect(replay.youpi).toBeUndefined();
      expect(f.providerCalls()).toBe(0);
      await expect(markRefunded(row.id, f.buyerId, f.deps))
        .rejects.toMatchObject({ details: { code: 'YOUPI_REFUND_UNAVAILABLE' } });
      expect(await prisma.refund.count({ where: { paymentId: row.id } })).toBe(0);
      expect((await prisma.payment.findUniqueOrThrow({ where: { id: row.id } })).status).toBe('CONFIRMED');
    } finally { await f.cleanup(); }
  });
});
