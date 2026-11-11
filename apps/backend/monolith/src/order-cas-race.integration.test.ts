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
import { describe, expect, it } from 'vitest';

import { prisma } from '@faltu/db';
import { transitionOrder } from '@faltu/modules/order';

const ACTOR = 'integration:cas-race';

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
          transitionOrder(f.orderId, 'ASSIGNED', ACTOR),
          transitionOrder(f.orderId, 'ASSIGNED', ACTOR),
        ]);
        const fulfilled = settled.filter((s) => s.status === 'fulfilled');
        expect(fulfilled.length).toBeGreaterThanOrEqual(1);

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

  it('concurrent legal vs illegal: illegal never writes an edge', async () => {
    const f = await seedPackedOrder();
    try {
      const settled = await Promise.allSettled([
        transitionOrder(f.orderId, 'ASSIGNED', ACTOR),
        transitionOrder(f.orderId, 'PICKED_UP', ACTOR),
      ]);
      // The illegal one must not have succeeded in writing.
      const fresh = await prisma.order.findUnique({ where: { id: f.orderId }, select: { status: true } });
      expect(['PACKED', 'ASSIGNED']).toContain(fresh?.status);
      const events = await prisma.orderEvent.findMany({ where: { orderId: f.orderId } });
      // Any written event must be a legal PACKED→ASSIGNED, never PICKED_UP.
      for (const e of events) expect(e.toStatus).not.toBe('PICKED_UP');
      if (fresh?.status === 'ASSIGNED') {
        expect(events.filter((e) => e.toStatus === 'ASSIGNED')).toHaveLength(1);
      }
    } finally {
      await f.cleanup();
    }
  });
});
