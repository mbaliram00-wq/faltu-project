/**
 * Order state-machine CAS race reproduction (Phase 4).
 *
 * Target invariant: a single `PACKED → ASSIGNED` transition must produce
 * exactly one `OrderEvent` (fromStatus PACKED) and one version increment, even
 * when two callers race. Before the Phase-4 fix the service-level gate ran on a
 * stale read while the repo re-read inside the tx, letting a loser write an
 * `ASSIGNED → ASSIGNED` audit edge.
 */
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';

import { prisma } from '@faltu/db';
import { transitionOrder } from '@faltu/modules/order';

import { assertIsolatedTestDatabase } from '../../../../scripts/test-db-guard.js';

beforeAll(() => {
  assertIsolatedTestDatabase({
    testUrl: process.env.TEST_DATABASE_URL, devUrl: process.env.DEV_DATABASE_URL, nodeEnv: process.env.NODE_ENV,
  });
  if (process.env.DATABASE_URL !== process.env.TEST_DATABASE_URL) {
    throw new Error('Order race integration requires the isolated test worker');
  }
});

const ACTOR = 'integration:cas-race';

function assign(orderId: string) {
  const riderId = randomUUID();
  return transitionOrder(orderId, 'ASSIGNED', ACTOR, {}, {
    claimAssignment: async tx => {
      await tx.dispatchAssignment.create({ data: { orderId, riderId, status: 'ASSIGNED' } });
    },
  });
}

async function seedPackedOrder() {
  const suffix = randomUUID();
  const userId = randomUUID();
  const storeId = randomUUID();
  const orderId = randomUUID();
  await prisma.user.create({ data: { id: userId, role: 'buyer' } });
  await prisma.store.create({ data: { id: storeId, name: 'cas-race-' + suffix } });
  await prisma.order.create({
    data: { id: orderId, buyerId: userId, storeId, status: 'PACKED', totalPaisa: 1_000 },
  });
  return {
    userId, storeId, orderId,
    async cleanup() {
      await prisma.dispatchAssignment.deleteMany({ where: { orderId } });
      await prisma.orderEvent.deleteMany({ where: { orderId } });
      await prisma.order.deleteMany({ where: { id: orderId } });
      await prisma.store.deleteMany({ where: { id: storeId } });
      await prisma.user.deleteMany({ where: { id: userId } });
    },
  };
}

describe('order CAS race (real PostgreSQL)', () => {
  it('two concurrent PACKED→ASSIGNED produce exactly one audit edge (×10)', async () => {
    for (let i = 0; i < 10; i++) {
      const f = await seedPackedOrder();
      try {
        const before = await prisma.order.findUnique({ where: { id: f.orderId }, select: { version: true } });
        const settled = await Promise.allSettled([
          assign(f.orderId),
          assign(f.orderId),
        ]);
        const wins = settled.filter(s => s.status === 'fulfilled' && s.value?.status === 'ASSIGNED');
        expect(wins).toHaveLength(1);
        expect(await prisma.dispatchAssignment.count({ where: { orderId: f.orderId } })).toBe(1);

        const fresh = await prisma.order.findUnique({ where: { id: f.orderId }, select: { status: true, version: true } });
        expect(fresh?.status).toBe('ASSIGNED');
        expect((fresh?.version ?? 0) - (before?.version ?? 0)).toBe(1);

        const events = await prisma.orderEvent.findMany({ where: { orderId: f.orderId, toStatus: 'ASSIGNED' } });
        expect(events).toHaveLength(1);
        expect(events[0]?.fromStatus).toBe('PACKED');
        // No illegal edge ever.
        const illegal = await prisma.orderEvent.findMany({
          where: { orderId: f.orderId, fromStatus: 'ASSIGNED', toStatus: 'ASSIGNED' },
        });
        expect(illegal).toHaveLength(0);
      } finally {
        await f.cleanup();
      }
    }
  });

  it('refuses a generic ASSIGNED transition without a rider or an event', async () => {
    const f = await seedPackedOrder();
    try {
      await expect(transitionOrder(f.orderId, 'ASSIGNED', ACTOR)).rejects.toMatchObject({
        statusCode: 409, details: { code: 'ASSIGNMENT_REQUIRED' },
      });
      expect(await prisma.orderEvent.count({ where: { orderId: f.orderId } })).toBe(0);
      expect(await prisma.order.findUnique({ where: { id: f.orderId }, select: { status: true, version: true } }))
        .toEqual({ status: 'PACKED', version: 0 });
    } finally {
      await f.cleanup();
    }
  });

  it('illegal transition (PACKED→PICKED_UP) is refused and writes no edge', async () => {
    const f = await seedPackedOrder();
    try {
      const res = await transitionOrder(f.orderId, 'PICKED_UP', ACTOR);
      expect(res).toBeNull();
      const events = await prisma.orderEvent.findMany({ where: { orderId: f.orderId } });
      expect(events).toHaveLength(0);
      const fresh = await prisma.order.findUnique({ where: { id: f.orderId }, select: { status: true } });
      expect(fresh?.status).toBe('PACKED');
    } finally {
      await f.cleanup();
    }
  });

  it('rejects a concurrent jump to IN_TRANSIT on either side of the winning claim', async () => {
    const f = await seedPackedOrder();
    try {
      // PICKED_UP becomes legal after ASSIGNED. IN_TRANSIT is illegal on both sides.
      const [winner, illegal] = await Promise.all([
        assign(f.orderId),
        transitionOrder(f.orderId, 'IN_TRANSIT', ACTOR),
      ]);
      expect(winner?.status).toBe('ASSIGNED');
      expect(illegal).toBeNull();
      expect(await prisma.orderEvent.findMany({
        where: { orderId: f.orderId }, select: { fromStatus: true, toStatus: true },
      })).toEqual([{ fromStatus: 'PACKED', toStatus: 'ASSIGNED' }]);
    } finally {
      await f.cleanup();
    }
  });
});
