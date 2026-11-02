/**
 * End-to-end worker proof against the disposable PostgreSQL integration DB.
 * Exercises claim, order advancement, fencing, retry scheduling and lease recovery.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@faltu/db';
import { advanceToRefunded } from '@faltu/modules/order';
import { processRefundOrderSideEffects } from './refund-order-outbox-worker.js';

const testDatabaseUrl = process.env['TEST_DATABASE_URL'];

async function seedFixture() {
  const suffix = randomUUID();
  const userId = randomUUID();
  const storeId = randomUUID();
  const orderId = randomUUID();
  const paymentId = randomUUID();

  await prisma.user.create({ data: { id: userId, role: 'buyer' } });
  await prisma.store.create({ data: { id: storeId, name: 'refund-worker-' + suffix } });
  await prisma.order.create({
    data: { id: orderId, buyerId: userId, storeId, status: 'CANCELLED', totalPaisa: 1_000 },
  });
  await prisma.payment.create({
    data: {
      id: paymentId,
      orderId,
      userId,
      amountPaisa: 1_000,
      refundedAmountPaisa: 1_000,
      status: 'REFUNDED',
      provider: 'razorpay',
      gatewayTxId: 'gw_' + suffix,
    },
  });
  const refund = await prisma.refund.create({
    data: {
      paymentId,
      orderId,
      amountPaisa: 1_000,
      status: 'PROCESSED',
      idempotencyKey: 'refund-worker:' + suffix,
      actorId: 'integration-support',
    },
  });
  const outbox = await prisma.refundOrderOutbox.create({
    data: { refundId: refund.id, orderId, actorId: 'integration-support' },
  });

  let cleaned = false;
  return {
    orderId,
    outboxId: outbox.id,
    async cleanup() {
      if (cleaned) return;
      cleaned = true;
      // Status transitions write OrderEvent rows with a restrictive order FK.
      await prisma.orderEvent.deleteMany({ where: { orderId } });
      await prisma.refundOrderOutbox.deleteMany({ where: { id: outbox.id } });
      await prisma.refund.deleteMany({ where: { id: refund.id } });
      await prisma.payment.deleteMany({ where: { id: paymentId } });
      // OrderEvents (order-module domain events) FK-reference the order with no
      // cascade — delete dependents first or the FK blocks order removal.
      await prisma.orderEvent.deleteMany({ where: { orderId } });
      await prisma.order.deleteMany({ where: { id: orderId } });
      await prisma.store.deleteMany({ where: { id: storeId } });
      await prisma.user.deleteMany({ where: { id: userId } });
    },
  };
}

beforeAll(() => {
  if (!testDatabaseUrl || !/test/.test(new URL(testDatabaseUrl).pathname)) {
    throw new Error('refund worker integration requires an isolated TEST_DATABASE_URL');
  }
});

describe('refund order outbox worker (real PostgreSQL)', () => {
  it('claims a pending full refund, advances the order, and acknowledges exactly once', async () => {
    const fixture = await seedFixture();
    try {
      expect(await processRefundOrderSideEffects({})).toBe(1);
      const [outbox, order] = await Promise.all([
        prisma.refundOrderOutbox.findUnique({ where: { id: fixture.outboxId } }),
        prisma.order.findUnique({ where: { id: fixture.orderId } }),
      ]);
      expect(outbox).toMatchObject({ status: 'PROCESSED', attempts: 1, leaseToken: null, lockedUntil: null });
      expect(order).toMatchObject({ status: 'REFUNDED' });
      expect(await processRefundOrderSideEffects({})).toBe(0);
      expect(await prisma.refundOrderOutbox.findUnique({ where: { id: fixture.outboxId } })).toMatchObject({
        status: 'PROCESSED',
        attempts: 1,
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('backs off after a delivery failure and processes the row on retry', async () => {
    const fixture = await seedFixture();
    try {
      const warnings: unknown[] = [];
      const failed = await processRefundOrderSideEffects({}, {
        advance: async () => { throw new Error('simulated order service outage'); },
        log: { warn: (fields: unknown) => { warnings.push(fields); }, error: () => undefined },
      });
      expect(failed).toBe(0);
      const retry = await prisma.refundOrderOutbox.findUnique({ where: { id: fixture.outboxId } });
      expect(retry).toMatchObject({
        status: 'PENDING',
        attempts: 1,
        leaseToken: null,
        lastError: 'simulated order service outage',
      });
      expect(retry!.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());
      expect(warnings).toHaveLength(1);

      await prisma.refundOrderOutbox.update({
        where: { id: fixture.outboxId },
        data: { nextAttemptAt: new Date(Date.now() - 1_000) },
      });
      expect(await processRefundOrderSideEffects({})).toBe(1);
      expect(await prisma.refundOrderOutbox.findUnique({ where: { id: fixture.outboxId } })).toMatchObject({
        status: 'PROCESSED',
        attempts: 2,
        lastError: null,
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('reclaims an expired processing lease after a worker crash', async () => {
    const fixture = await seedFixture();
    try {
      await prisma.refundOrderOutbox.update({
        where: { id: fixture.outboxId },
        data: {
          status: 'PROCESSING',
          attempts: 1,
          lockedUntil: new Date(Date.now() - 1_000),
          leaseToken: 'expired-worker-token',
        },
      });
      expect(await processRefundOrderSideEffects({})).toBe(1);
      expect(await prisma.refundOrderOutbox.findUnique({ where: { id: fixture.outboxId } })).toMatchObject({
        status: 'PROCESSED',
        attempts: 2,
        leaseToken: null,
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('does not acknowledge a lease that was superseded while order delivery was running', async () => {
    const fixture = await seedFixture();
    let markStarted!: () => void;
    let release!: () => void;
    const started = new Promise<void>((resolve) => { markStarted = resolve; });
    const gate = new Promise<void>((resolve) => { release = resolve; });
    try {
      const run = processRefundOrderSideEffects({}, {
        advance: async (orderId, actorId, deps) => {
          markStarted();
          await gate;
          return advanceToRefunded(orderId, actorId, deps);
        },
      });
      await started;
      await prisma.refundOrderOutbox.update({
        where: { id: fixture.outboxId },
        data: { leaseToken: 'newer-worker-token' },
      });
      release();
      expect(await run).toBe(0);
      expect(await prisma.refundOrderOutbox.findUnique({ where: { id: fixture.outboxId } })).toMatchObject({
        status: 'PROCESSING',
        leaseToken: 'newer-worker-token',
      });
      // The newer owner can replay the idempotent transition and acknowledge.
      await prisma.refundOrderOutbox.update({
        where: { id: fixture.outboxId },
        data: { lockedUntil: new Date(Date.now() - 1_000) },
      });
      expect(await processRefundOrderSideEffects({})).toBe(1);
      expect(await prisma.refundOrderOutbox.findUnique({ where: { id: fixture.outboxId } })).toMatchObject({
        status: 'PROCESSED',
        attempts: 2,
      });
    } finally {
      release?.();
      await fixture.cleanup();
    }
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});
