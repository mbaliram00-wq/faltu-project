/**
 * Real PostgreSQL proof for refund accounting and the durable order-side-effect
 * outbox. Runs only through vitest.integration.ts against its disposable DB.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const testDatabaseUrl = process.env['TEST_DATABASE_URL'];

/**
 * Refund-order outbox quiescence (Phase 3 test-infra): the shared monolith
 * drains PENDING rows on a 2s tick; wait until the fixture order has no
 * unsettled outbox rows (the state that ends future OrderEvent writes)
 * before teardown deletes dependents. Bounded state-poll of 2.5 worker
 * ticks; on timeout the cleanup's own P2003 retry pass is the fallback.
 */
async function drainRefundOrderOutbox(orderId: string): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt++) {
    const unsettled = await prisma.refundOrderOutbox.findFirst({
      where: { orderId, status: { in: ['PENDING', 'PROCESSING'] } },
      select: { id: true },
    });
    if (!unsettled) return;
    await new Promise((r) => setTimeout(r, 100));
  }
}

type Fixture = Awaited<ReturnType<typeof seedFixture>>;

let prisma: (typeof import('@faltu/db'))['prisma'];
let repository: typeof import('./repository.js');

beforeAll(async () => {
  if (!testDatabaseUrl || !/test/.test(new URL(testDatabaseUrl).pathname)) {
    throw new Error('refund integration requires an isolated TEST_DATABASE_URL');
  }
  process.env['DATABASE_URL'] = testDatabaseUrl;
  ({ prisma } = await import('@faltu/db'));
  repository = await import('./repository.js');
});

async function seedFixture() {
  const suffix = randomUUID();
  const userId = randomUUID();
  const storeId = randomUUID();
  const orderId = randomUUID();
  const paymentId = randomUUID();
  const gatewayTxId = 'gw_' + suffix;
  const user = await prisma.user.create({ data: { id: userId, role: 'buyer' } });
  await prisma.store.create({ data: { id: storeId, name: 'refund-integration-' + suffix } });
  await prisma.order.create({
    data: {
      id: orderId,
      buyerId: user.id,
      storeId,
      status: 'CANCELLED',
      totalPaisa: 1_000,
    },
  });
  await prisma.payment.create({
    data: {
      id: paymentId,
      orderId,
      userId,
      amountPaisa: 1_000,
      status: 'CONFIRMED',
      provider: 'razorpay',
      gatewayTxId,
    },
  });

  let cleaned = false;
  return {
    userId,
    storeId,
    orderId,
    paymentId,
    gatewayTxId,
    async addRefund(input: { amountPaisa: number; pspRefundId?: string; idempotencyKey?: string }) {
      return prisma.refund.create({
        data: {
          paymentId,
          orderId,
          amountPaisa: input.amountPaisa,
          status: 'PENDING',
          pspRefundId: input.pspRefundId,
          idempotencyKey: input.idempotencyKey ?? 'refund:' + randomUUID(),
          actorId: 'integration-support',
        },
      });
    },
    async reconcile(pspRefundId: string, amountPaisa: number, status: 'PROCESSED' | 'FAILED' = 'PROCESSED') {
      return repository.reconcileRefundWebhook({
        pspRefundId,
        paymentGatewayTxId: gatewayTxId,
        amountPaisa,
        status,
      });
    },
    async cleanup() {
      if (cleaned) return;
      cleaned = true;
      await drainRefundOrderOutbox(orderId);
      // The shared integration monolith runs the refund-order outbox worker on
      // a 2s tick: an ORDER_REFUNDED OrderEvent can commit *after* the
      // orderEvent.deleteMany below has resolved, so the order delete hits
      // OrderEvent_orderId_fkey (same late-writer family Phase 1 patched for
      // notifications in the sibling outbox test). Every statement here is an
      // idempotent deleteMany, so rerunning the whole pass converges once the
      // worker has quiesced; app assertions have already run and are not
      // affected. Budget ~3.5s >= one worker tick.
      for (let attempt = 0; ; attempt++) {
        try {
          await prisma.refundOrderOutbox.deleteMany({ where: { orderId } });
          await prisma.refund.deleteMany({ where: { paymentId } });
          await prisma.payment.deleteMany({ where: { id: paymentId } });
          // OrderEvent has a restrictive FK to Order; remove the audit trail fixture first.
          await prisma.orderEvent.deleteMany({ where: { orderId } });
          await prisma.order.deleteMany({ where: { id: orderId } });
          await prisma.store.deleteMany({ where: { id: storeId } });
          // Refund/order side effects can persist a buyer notification; remove
          // fixture-owned notifications before deleting their required user FK.
          await prisma.notification.deleteMany({ where: { userId } });
          await prisma.user.deleteMany({ where: { id: userId } });
          return;
        } catch (err) {
          const code = (err as { code?: string }).code;
          if (code !== 'P2003' || attempt >= 4) throw err;
          await new Promise((r) => setTimeout(r, 700));
        }
      }
    },
  };
}

describe('refund reconciliation and outbox (real PostgreSQL)', () => {
  it('applies a full PSP refund once and enqueues exactly one order transition atomically', async () => {
    const fixture = await seedFixture();
    try {
      const refund = await fixture.addRefund({
        amountPaisa: 1_000,
        pspRefundId: 'rfnd_full_' + randomUUID(),
        idempotencyKey: 'refund-full:' + fixture.paymentId,
      });

      const first = await fixture.reconcile(refund.pspRefundId!, 1_000);
      expect(first).toMatchObject({
        outcome: 'APPLIED',
        refund: { id: refund.id, status: 'PROCESSED' },
        payment: { id: fixture.paymentId, status: 'REFUNDED', refundedAmountPaisa: 1_000 },
      });

      const outbox = await prisma.refundOrderOutbox.findMany({ where: { orderId: fixture.orderId } });
      expect(outbox).toHaveLength(1);
      // The shared integration monolith runs the refund-order outbox worker on
      // a 2s tick against the same disposable DB, so the row may already have
      // been claimed (PROCESSING/PROCESSED) by the time we assert. Enqueue
      // atomically is proven by the single row with the correct links.
      expect(outbox[0]).toMatchObject({
        refundId: refund.id,
        orderId: fixture.orderId,
      });

      const replay = await fixture.reconcile(refund.pspRefundId!, 1_000);
      expect(replay).toMatchObject({ outcome: 'FINAL' });
      const payment = await prisma.payment.findUnique({ where: { id: fixture.paymentId } });
      expect(payment).toMatchObject({ status: 'REFUNDED', refundedAmountPaisa: 1_000 });
      expect(await prisma.refundOrderOutbox.count({ where: { orderId: fixture.orderId } })).toBe(1);
    } finally {
      await fixture.cleanup();
    }
  });

  it('keeps partial refunds out of the order outbox until the cumulative payment is fully refunded', async () => {
    const fixture = await seedFixture();
    try {
      const partial = await fixture.addRefund({
        amountPaisa: 400,
        pspRefundId: 'rfnd_partial_' + randomUUID(),
      });
      const finalSlice = await fixture.addRefund({
        amountPaisa: 600,
        pspRefundId: 'rfnd_final_' + randomUUID(),
      });

      const first = await fixture.reconcile(partial.pspRefundId!, 400);
      expect(first).toMatchObject({
        outcome: 'APPLIED',
        payment: { status: 'CONFIRMED', refundedAmountPaisa: 400 },
      });
      expect(await prisma.refundOrderOutbox.count({ where: { orderId: fixture.orderId } })).toBe(0);

      const second = await fixture.reconcile(finalSlice.pspRefundId!, 600);
      expect(second).toMatchObject({
        outcome: 'APPLIED',
        payment: { status: 'REFUNDED', refundedAmountPaisa: 1_000 },
      });
      const outbox = await prisma.refundOrderOutbox.findMany({ where: { orderId: fixture.orderId } });
      expect(outbox).toHaveLength(1);
      expect(outbox[0]).toMatchObject({ refundId: finalSlice.id, orderId: fixture.orderId });
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects mismatched provider identifiers or amounts without mutating refund accounting', async () => {
    const fixture = await seedFixture();
    try {
      const refund = await fixture.addRefund({
        amountPaisa: 700,
        pspRefundId: 'rfnd_mismatch_' + randomUUID(),
      });
      const result = await repository.reconcileRefundWebhook({
        pspRefundId: refund.pspRefundId!,
        paymentGatewayTxId: fixture.gatewayTxId,
        amountPaisa: 701,
        status: 'PROCESSED',
      });
      expect(result).toMatchObject({ outcome: 'MISMATCH', reason: 'IDENTIFIER_OR_AMOUNT_MISMATCH' });
      expect(await prisma.refund.findUnique({ where: { id: refund.id } })).toMatchObject({ status: 'PENDING' });
      expect(await prisma.payment.findUnique({ where: { id: fixture.paymentId } })).toMatchObject({
        status: 'CONFIRMED',
        refundedAmountPaisa: null,
      });
      expect(await prisma.refundOrderOutbox.count({ where: { orderId: fixture.orderId } })).toBe(0);
    } finally {
      await fixture.cleanup();
    }
  });

  it('enforces provider refund ID uniqueness in PostgreSQL', async () => {
    const fixture = await seedFixture();
    try {
      const providerRefundId = 'rfnd_unique_' + randomUUID();
      await fixture.addRefund({ amountPaisa: 200, pspRefundId: providerRefundId });
      await expect(fixture.addRefund({ amountPaisa: 300, pspRefundId: providerRefundId })).rejects.toMatchObject({
        code: 'P2002',
      });
    } finally {
      await fixture.cleanup();
    }
  });
});

afterAll(async () => {
  if (prisma) await prisma.$disconnect();
});
