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

/**
 * Refund-order outbox quiescence (Phase 3 test-infra). The shared monolith
 * drains PENDING rows on a 2s tick; a row still PENDING/PROCESSING for a
 * fixture order can commit ORDER_* OrderEvents *after* cleanup removes the
 * same rows (the FK race Phase 2 kept tripping). Waiting for the state that
 * ends future writes — no unsettled outbox rows for this order — is a
 * deterministic drain: a bounded state-poll sized to 2.5 worker ticks, not a
 * plain sleep. On timeout it falls through; the idempotent-cleanup retry
 * below still absorbs any last late write.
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
      await drainRefundOrderOutbox(orderId);
      // The shared integration monolith runs the refund-order outbox worker on
      // a 2s tick: an ORDER_REFUNDED OrderEvent can commit after even the
      // second orderEvent.deleteMany below has resolved, so the order delete
      // hits OrderEvent_orderId_fkey (observed live; Phase 1 already added the
      // second delete as a partial mitigation). Every statement here is an
      // idempotent deleteMany, so rerunning the whole pass converges once the
      // worker has quiesced; app assertions have already run and are not
      // affected. Budget ~3.5s >= one worker tick.
      for (let attempt = 0; ; attempt++) {
        try {
          // Status transitions write OrderEvent rows with a restrictive order FK.
          await prisma.orderEvent.deleteMany({ where: { orderId } });
          await prisma.refundOrderOutbox.deleteMany({ where: { id: outbox.id } });
          await prisma.refund.deleteMany({ where: { id: refund.id } });
          await prisma.payment.deleteMany({ where: { id: paymentId } });
          // OrderEvents (order-module domain events) FK-reference the order with no
          // cascade — delete dependents first or the FK blocks order removal.
          await prisma.orderEvent.deleteMany({ where: { orderId } });
          // The pending test suite's monolith runs the order-events bus against
          // this same test database: a transition can materialize a durable
          // Notification for this buyer during the test or even after the earlier
          // cleanup deleteMany calls resolved. Its User FK would block the user
          // removal, so it must go before Store/User like any other dependent.
          await prisma.notification.deleteMany({ where: { userId } });
          await prisma.order.deleteMany({ where: { id: orderId } });
          await prisma.store.deleteMany({ where: { id: storeId } });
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

beforeAll(() => {
  if (!testDatabaseUrl || !/test/.test(new URL(testDatabaseUrl).pathname)) {
    throw new Error('refund worker integration requires an isolated TEST_DATABASE_URL');
  }
});

describe('refund order outbox worker (real PostgreSQL)', () => {
  it('claims a pending full refund, advances the order, and acknowledges exactly once', async () => {
    const fixture = await seedFixture();
    try {
      for (let i = 0; i < 20; i++) {
        const row = await prisma.refundOrderOutbox.findUnique({ where: { id: fixture.outboxId }, select: { status: true } });
        if (row?.status === 'PROCESSED') break;
        await processRefundOrderSideEffects({});
        await new Promise((r) => setTimeout(r, 50));
      }
      const [outbox, order] = await Promise.all([
        prisma.refundOrderOutbox.findUnique({ where: { id: fixture.outboxId } }),
        prisma.order.findUnique({ where: { id: fixture.orderId } }),
      ]);
      expect(outbox).toMatchObject({ status: 'PROCESSED', attempts: 1, leaseToken: null, lockedUntil: null });
      expect(order).toMatchObject({ status: 'REFUNDED' });
      const before = await prisma.refundOrderOutbox.findUnique({ where: { id: fixture.outboxId } });
      await processRefundOrderSideEffects({});
      const after = await prisma.refundOrderOutbox.findUnique({ where: { id: fixture.outboxId } });
      expect(after).toMatchObject({ status: 'PROCESSED', attempts: 1 });
      expect(after?.processedAt?.getTime()).toBe(before?.processedAt?.getTime());
    } finally {
      await fixture.cleanup();
    }
  });

  it('duplicate outbox delivery is idempotent: reopening the row replays to the settled state', async () => {
    const fixture = await seedFixture();
    try {
      for (let i = 0; i < 20; i++) {
        const row = await prisma.refundOrderOutbox.findUnique({ where: { id: fixture.outboxId }, select: { status: true } });
        if (row?.status === 'PROCESSED') break;
        await processRefundOrderSideEffects({});
        await new Promise((r) => setTimeout(r, 50));
      }
      const beforeEvents = await prisma.orderEvent.findMany({ where: { orderId: fixture.orderId } });
      // A duplicate/at-least-once delivery re-opens the same row.
      await prisma.refundOrderOutbox.update({
        where: { id: fixture.outboxId },
        data: { status: 'PENDING', attempts: 0, processedAt: null, leaseToken: null, lockedUntil: null },
      });
      for (let i = 0; i < 20; i++) {
        const row = await prisma.refundOrderOutbox.findUnique({ where: { id: fixture.outboxId }, select: { status: true } });
        if (row?.status === 'PROCESSED') break;
        await processRefundOrderSideEffects({});
        await new Promise((r) => setTimeout(r, 50));
      }
      const order = await prisma.order.findUnique({ where: { id: fixture.orderId }, select: { status: true, version: true } });
      expect(order).toMatchObject({ status: 'REFUNDED' }); // advanceToRefunded short-circuits
      const afterEvents = await prisma.orderEvent.findMany({ where: { orderId: fixture.orderId } });
      expect(afterEvents).toEqual(beforeEvents); // no duplicate audit rows
      const outbox = await prisma.refundOrderOutbox.findUnique({ where: { id: fixture.outboxId } });
      expect(outbox).toMatchObject({ status: 'PROCESSED', attempts: 1 });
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
      for (let i = 0; i < 20; i++) {
        const row = await prisma.refundOrderOutbox.findUnique({ where: { id: fixture.outboxId }, select: { status: true } });
        if (row?.status === 'PROCESSED') break;
        await processRefundOrderSideEffects({});
        await new Promise((r) => setTimeout(r, 50));
      }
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
      for (let i = 0; i < 20; i++) {
        const row = await prisma.refundOrderOutbox.findUnique({ where: { id: fixture.outboxId }, select: { status: true } });
        if (row?.status === 'PROCESSED') break;
        await processRefundOrderSideEffects({});
        await new Promise((r) => setTimeout(r, 50));
      }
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
      // `run` may ack foreign rows sharing the disposable DB; the supersession
      // proof is the fixture row staying PROCESSING with the newer token.
      await run;
      expect(await prisma.refundOrderOutbox.findUnique({ where: { id: fixture.outboxId } })).toMatchObject({
        status: 'PROCESSING',
        leaseToken: 'newer-worker-token',
      });
      // The newer owner can replay the idempotent transition and acknowledge.
      await prisma.refundOrderOutbox.update({
        where: { id: fixture.outboxId },
        data: { lockedUntil: new Date(Date.now() - 1_000) },
      });
      for (let i = 0; i < 20; i++) {
        const row = await prisma.refundOrderOutbox.findUnique({ where: { id: fixture.outboxId }, select: { status: true } });
        if (row?.status === 'PROCESSED') break;
        await processRefundOrderSideEffects({});
        await new Promise((r) => setTimeout(r, 50));
      }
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
