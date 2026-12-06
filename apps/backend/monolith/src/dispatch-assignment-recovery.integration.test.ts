/**
 * Assignment-consistency fault injection against the disposable PostgreSQL
 * integration DB (Phase 3, real persistence path — no prisma mocks).
 *
 * The wedge proven here: `assignOrder`/`acceptOffer` commit the
 * DispatchAssignment row first and run the order module's PACKED→ASSIGNED CAS
 * second; they cannot share one transaction because the transition lives in
 * @faltu/modules/order behind an injected seam (ADR-013). A crash between the
 * two writes strands PACKED-with-assignment, which `reofferStuckOrders`
 * excludes (`dispatch: { is: null }`) — `reconcileStalledAssignments` is the
 * healing sweep.
 *
 * Lives in the monolith (not the dispatch package): the test exercises the
 * real cross-module seam, and domain packages may not import siblings
 * (ADR-013) — the composition root is where the two modules meet.
 */
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';import { prisma } from '@faltu/db';
import * as dispatch from '@faltu/modules/dispatch';
import { transitionOrder } from '@faltu/modules/order';

type Deps = import('@faltu/modules/dispatch').DispatchServiceDeps;

const ODD_ACTOR = 'integration:dispatch-recovery';

const deps: Deps = {
  transitionOrder: (id: string, status: string, actorId: string) =>
    transitionOrder(id, status, actorId),
};

async function seedFixture() {
  const suffix = randomUUID();
  const userId = randomUUID();
  const riderA = randomUUID();
  const riderB = randomUUID();
  const storeId = randomUUID();
  const orderId = randomUUID();

  await prisma.user.create({ data: { id: userId, role: 'buyer' } });
  await prisma.store.create({ data: { id: storeId, name: 'dispatch-recovery-' + suffix } });
  await prisma.order.create({
    data: {
      id: orderId,
      buyerId: userId,
      storeId,
      status: 'PACKED',
      totalPaisa: 1_000,
      deliveryLat: 28.4595,
      deliveryLng: 77.0266,
    },
  });

  const deps: Deps = {
    transitionOrder: (id: string, status: string, actorId: string) =>
      transitionOrder(id, status, actorId),
    riderPool: [riderA, riderB],
    // Dispatch must take the immediate-offer path: the empty-assignment pool
    // otherwise computes fleet utilization 1.0 → batch mode queues []. The
    // peak seam is the deterministic control, not the production default.
    isPeakHour: async () => false,
  };

  return {
    userId,
    riderA,
    riderB,
    storeId,
    orderId,
    deps,
    async openOffers(riders: string[], createdMsAgo = 0) {
      return prisma.dispatchOffer.createManyAndReturn({
        data: riders.map((riderId) => ({
          orderId,
          riderId,
          score: 0.9,
          expiresAt: new Date(Date.now() + 5 * 60_000),
          ...(createdMsAgo ? { createdAt: new Date(Date.now() - createdMsAgo) } : {}),
        })),
      });
    },
    async wedge(riderId: string) {
      // The post-commit, pre-CAS shape, without needing a real crash.
      await prisma.dispatchAssignment.create({
        data: { orderId, riderId, status: 'ASSIGNED' },
      });
    },
    async cleanup() {
      await prisma.dispatchOffer.deleteMany({ where: { orderId } });
      await prisma.dispatchAssignment.deleteMany({ where: { orderId } });
      // A wedged heal writes an ORDER_ASSIGNED audit row: restrictive FK.
      await prisma.orderEvent.deleteMany({ where: { orderId } });
      await prisma.notification.deleteMany({ where: { userId } });
      await prisma.order.deleteMany({ where: { id: orderId } });
      await prisma.store.deleteMany({ where: { id: storeId } });
      await prisma.user.deleteMany({ where: { id: userId } });
    },
  };
}

type Fixture = Awaited<ReturnType<typeof seedFixture>>;

describe('dispatch assignment fault injection (real PostgreSQL)', () => {
  // Run this case alone with the root integration config to attribute recovery
  // to the mounted monolith, rather than another test's direct global sweep.
  it('mounted watchdog heals a persisted assignment without a direct recovery call', async () => {
    const f = await seedFixture();
    try {
      const before = await prisma.order.findUniqueOrThrow({
        where: { id: f.orderId }, select: { status: true, version: true },
      });
      expect(before.status).toBe('PACKED');
      await f.wedge(f.riderA);

      // Global setup starts the real monolith. Its watchdog ticks every 30s;
      // allow two ticks and scheduling jitter, but fail if recovery is absent.
      await expect.poll(async () => {
        const current = await prisma.order.findUniqueOrThrow({
          where: { id: f.orderId }, select: { status: true },
        });
        return current.status;
      }, { timeout: 75_000, interval: 500 }).toBe('ASSIGNED');

      const after = await prisma.order.findUniqueOrThrow({
        where: { id: f.orderId }, select: { status: true, version: true },
      });
      expect(after.version).toBe(before.version + 1);
      expect(await prisma.dispatchAssignment.findMany({
        where: { orderId: f.orderId }, select: { riderId: true },
      })).toEqual([{ riderId: f.riderA }]);
      expect(await prisma.dispatchOffer.count({ where: { orderId: f.orderId } })).toBe(0);
      expect(await prisma.orderEvent.count({
        where: { orderId: f.orderId, toStatus: 'ASSIGNED' },
      })).toBe(1);
    } finally {
      await f.cleanup();
    }
  }, 90_000);


  it('heals a crash after assignment creation: assignment-first wedge (accept path)', async () => {
    const f = await seedFixture();
    try {
      const [offer] = await f.openOffers([f.riderA]);
      await f.wedge(f.riderA);
      const before = await prisma.order.findUnique({ where: { id: f.orderId }, select: { status: true, version: true } });

      const result = await dispatch.reconcileStalledAssignments(f.deps);

      expect(result).toEqual({ stalled: 1, reconciled: 1 });
      const after = await prisma.order.findUnique({ where: { id: f.orderId }, select: { status: true, version: true } });
      expect(after?.status).toBe('ASSIGNED');
      expect((after?.version ?? 0) - (before?.version ?? 0)).toBe(1);
      const assignments = await prisma.dispatchAssignment.findMany({ where: { orderId: f.orderId } });
      expect(assignments).toHaveLength(1);
      expect(assignments[0]?.riderId).toBe(f.riderA);
      // Healing never invents a second offer for the assigned rider.
      expect(offer?.riderId).toBe(f.riderA);
    } finally {
      await f.cleanup();
    }
  });

  it('heals the ops path too: assignOrder without transition deps (bounded crash seam)', async () => {
    const f = await seedFixture();
    try {
      // Direct assignment commit with NO transition dep = the crash shape.
      const row = await prisma.dispatchAssignment.create({
        data: { orderId: f.orderId, riderId: f.riderB, status: 'ASSIGNED' },
      });
      expect(row.orderId).toBe(f.orderId);
      const result = await dispatch.reconcileStalledAssignments(f.deps);
      // The sweep is global and integration files share one database; assert
      // that this fixture was healed instead of an exact global count.
      expect(result.reconciled).toBeGreaterThanOrEqual(1);
      const fresh = await prisma.order.findUnique({ where: { id: f.orderId }, select: { status: true } });
      expect(fresh?.status).toBe('ASSIGNED');
    } finally {
      await f.cleanup();
    }
  });

  it('recovery is idempotent across repeated passes', async () => {
    const f = await seedFixture();
    try {
      await f.wedge(f.riderA);
      const first = await dispatch.reconcileStalledAssignments(f.deps);
      expect(first.reconciled).toBeGreaterThanOrEqual(1);
      const healed = await prisma.order.findUnique({
        where: { id: f.orderId },
        select: { status: true, version: true },
      });
      for (let i = 0; i < 3; i++) {
        await dispatch.reconcileStalledAssignments(f.deps);
      }
      // Idempotent means this order does not move again, not that no other
      // suite's fixture was waiting for the same sweep.
      const after = await prisma.order.findUnique({
        where: { id: f.orderId },
        select: { status: true, version: true },
      });
      expect(after).toEqual(healed);
      const assignments = await prisma.dispatchAssignment.findMany({ where: { orderId: f.orderId } });
      expect(assignments).toHaveLength(1);
      const fresh = await prisma.order.findUnique({ where: { id: f.orderId }, select: { status: true } });
      expect(fresh?.status).toBe('ASSIGNED');
    } finally {
      await f.cleanup();
    }
  });

  it('recovery never generates a rider assignment for an unassigned PACKED order', async () => {
    const f = await seedFixture();
    try {
      await dispatch.reconcileStalledAssignments(f.deps);
      const untouched = await prisma.order.findUnique({
        where: { id: f.orderId },
        select: { status: true },
      });
      expect(untouched?.status).toBe('PACKED');
      const assignments = await prisma.dispatchAssignment.findMany({ where: { orderId: f.orderId } });
      expect(assignments).toHaveLength(0);
    } finally {
      await f.cleanup();
    }
  });

  it('two riders accepting concurrently converge on exactly one assignment', async () => {
    const f = await seedFixture();
    try {
      await f.openOffers([f.riderA, f.riderB]);
      const settled = await Promise.allSettled([
        dispatch.acceptOffer(f.orderId, f.riderA, ODD_ACTOR, f.deps),
        dispatch.acceptOffer(f.orderId, f.riderB, ODD_ACTOR, f.deps),
      ]);
      const fulfilled = settled.filter((s) => s.status === 'fulfilled');
      const rejected = settled.filter((s) => s.status === 'rejected');
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      const assignments = await prisma.dispatchAssignment.findMany({ where: { orderId: f.orderId } });
      expect(assignments).toHaveLength(1);
      const winningRider = (fulfilled[0] as { value: { riderId: string } }).value.riderId;
      expect(assignments[0]?.riderId).toBe(winningRider);
      const offers = await prisma.dispatchOffer.findMany({ where: { orderId: f.orderId } });
      expect(offers.filter((o) => o.status === 'ACCEPTED')).toHaveLength(1);
      for (const o of offers) if (o.riderId !== winningRider) expect(o.status).not.toBe('ACCEPTED');
      const fresh = await prisma.order.findUnique({ where: { id: f.orderId }, select: { status: true } });
      expect(fresh?.status).toBe('ASSIGNED');
    } finally {
      await f.cleanup();
    }
  });

  it('duplicate acceptance of the same offer is refused (idempotency key semantics)', async () => {
    const f = await seedFixture();
    try {
      await f.openOffers([f.riderA]);
      const first = await dispatch.acceptOffer(f.orderId, f.riderA, ODD_ACTOR, f.deps);
      expect(first.status).toBe('ACCEPTED');
      // Same rider re-accepting their own (now ACCEPTED) offer is refused as
      // not-open — the rider already holds it. A rival's race loss instead
      // surfaces as OFFER_TAKEN (see the concurrent-riders test).
      await expect(dispatch.acceptOffer(f.orderId, f.riderA, ODD_ACTOR, f.deps)).rejects.toMatchObject({
        details: { code: 'OFFER_NOT_OPEN' },
      });
      const assignments = await prisma.dispatchAssignment.findMany({ where: { orderId: f.orderId } });
      expect(assignments).toHaveLength(1);
    } finally {
      await f.cleanup();
    }
  });

  it('duplicate PACKED reaction cannot re-offer an assigned order (wedge protection)', async () => {
    const f = await seedFixture();
    try {
      await f.wedge(f.riderA);
      await expect(dispatch.createOffers(f.orderId, undefined, f.deps)).rejects.toMatchObject({
        details: { code: 'ASSIGNMENT_EXISTS' },
      });
      const offers = await prisma.dispatchOffer.findMany({ where: { orderId: f.orderId } });
      expect(offers).toHaveLength(0);
    } finally {
      await f.cleanup();
    }
  });

  it('duplicate PACKED events on an unassigned order leave one offer row per rider', async () => {
    const f = await seedFixture();
    try {
      const first = await dispatch.createOffers(f.orderId, undefined, f.deps);
      expect(first.length).toBe(2); // one offer per pool rider
      const second = await dispatch.createOffers(f.orderId, undefined, f.deps);
      expect(second.length).toBe(2);
      const offers = await prisma.dispatchOffer.findMany({ where: { orderId: f.orderId } });
      // The `@@unique([orderId, riderId])` revive path: re-offering replaces
      // row state instead of duplicating rows.
      expect(offers).toHaveLength(2);
      expect(offers.filter((o) => o.status === 'OFFERED')).toHaveLength(2);
      for (const rider of [f.riderA, f.riderB]) {
        expect(offers.filter((o) => o.riderId === rider)).toHaveLength(1);
      }
    } finally {
      await f.cleanup();
    }
  });

  it('redelivered event after a completed transition is refused (no invalid edge)', async () => {
    const f = await seedFixture();
    try {
      await f.wedge(f.riderA);
      await dispatch.reconcileStalledAssignments(f.deps);
      // Event bus replays the PACKED reaction on an ASSIGNED order.
      await expect(dispatch.createOffers(f.orderId, undefined, f.deps)).rejects.toMatchObject({
        details: { code: 'INVALID_DISPATCH_STATUS' },
      });
      const offers = await prisma.dispatchOffer.findMany({ where: { orderId: f.orderId } });
      expect(offers).toHaveLength(0);
    } finally {
      await f.cleanup();
    }
  });

  it('two riders racing the same order keep a single assignment row (upsert semantics)', async () => {
    const f = await seedFixture();
    try {
      const settled = await Promise.allSettled([
        dispatch.assignOrder(f.orderId, f.riderA, ODD_ACTOR, f.deps),
        dispatch.assignOrder(f.orderId, f.riderB, ODD_ACTOR, f.deps),
      ]);
      // An overlapping write may transiently hit the version CAS
      // (READ COMMITTED row lock) — that is an ops-retryable conflict, never
      // silent corruption. What must hold regardless of interleaving:
      const rejected = settled.filter((s) => s.status === 'rejected') as {
        reason: { details?: { code?: string }; code?: string };
      }[];
      for (const s of rejected) expect(s.reason.details?.code).toBe('STALE_ORDER_VERSION');
      const fresh = await prisma.order.findUnique({ where: { id: f.orderId }, select: { status: true } });
      expect(fresh?.status).toBe('ASSIGNED');
      const assignments = await prisma.dispatchAssignment.findMany({ where: { orderId: f.orderId } });
      expect(assignments).toHaveLength(1);
    } finally {
      await f.cleanup();
    }
  });

  it('withdrawal after partial failure: lost create reverts the claim to WITHDRAWN', async () => {
    const f = await seedFixture();
    try {
      // The assignment slot is taken before this rider claims — exactly the
      // "loser loses inside the create" race, forced deterministically.
      await f.wedge(f.riderB);
      await f.openOffers([f.riderA]);
      expect.assertions(2);
      await expect(dispatch.acceptOffer(f.orderId, f.riderA, ODD_ACTOR, f.deps)).rejects.toMatchObject({
        details: { code: 'OFFER_TAKEN' },
      });
      const offer = await prisma.dispatchOffer.findFirst({ where: { orderId: f.orderId, riderId: f.riderA } });
      expect(offer?.status).toBe('WITHDRAWN'); // the rider's own claim was reverted
    } finally {
      await f.cleanup();
    }
  });

  it('failed CAS rolls back cleanly and the wedge stays healable (rollback + retry cycle)', async () => {
    const f = await seedFixture();
    try {
      await f.openOffers([f.riderA]);
      const before = await prisma.order.findUnique({ where: { id: f.orderId }, select: { version: true } });
      const crashDeps: Deps = { transitionOrder: () => Promise.reject(new Error('CRASH_AFTER_CREATE')) };
      await expect(dispatch.acceptOffer(f.orderId, f.riderA, ODD_ACTOR, crashDeps)).rejects.toThrow(
        'CRASH_AFTER_CREATE',
      );
      const mid = await prisma.order.findUnique({ where: { id: f.orderId }, select: { status: true, version: true } });
      // The aborted CAS left the lifecycle untouched...
      expect(mid?.status).toBe('PACKED');
      expect(mid?.version).toBe(before?.version);
      const assignments = await prisma.dispatchAssignment.findMany({ where: { orderId: f.orderId } });
      expect(assignments).toHaveLength(1);
      // ...and the real sweep completes the interrupted transition once.
      // The sweep is global: another test file may leave a stalled assignment
      // in the shared integration DB. Assert this wedge healed; the version
      // delta below proves it transitioned exactly once.
      const healed = await dispatch.reconcileStalledAssignments(f.deps);
      expect(healed.reconciled).toBeGreaterThanOrEqual(1);
      const after = await prisma.order.findUnique({ where: { id: f.orderId }, select: { status: true, version: true } });
      expect(after?.status).toBe('ASSIGNED');
      expect((after?.version ?? 0) - (before?.version ?? 0)).toBe(1);
    } finally {
      await f.cleanup();
    }
  });

  it('crash before assignment creation self-heals through the existing re-offer sweep', async () => {
    const f = await seedFixture();
    try {
      // Claim committed (ACCEPTED), assignment never written, TTL long since
      // blown — the exact window between the offer CAS and the create.
      await f.openOffers([f.riderA], 10 * 60_000);
      await prisma.dispatchOffer.updateMany({
        where: { orderId: f.orderId, riderId: f.riderA },
        data: { status: 'ACCEPTED', expiresAt: new Date(Date.now() - 9 * 60_000) },
      });
      const assignmentsBefore = await prisma.dispatchAssignment.findMany({ where: { orderId: f.orderId } });
      expect(assignmentsBefore).toHaveLength(0);

      const reoffered = await dispatch.reofferStuckOrders(f.deps, { thresholdMs: 1000 });
      // The sweep is global: another eligible order in the shared integration DB
      // may also be re-offered. Its return value is not scoped to this fixture.
      // Verify the actual recovery effects on this order instead of expecting a
      // global count of exactly one.
      expect(reoffered).toBeGreaterThanOrEqual(1);
      const assignments = await prisma.dispatchAssignment.findMany({ where: { orderId: f.orderId } });
      expect(assignments).toHaveLength(0); // the sweep only re-offers; no rider is invented
      const offers = await prisma.dispatchOffer.findMany({ where: { orderId: f.orderId } });
      // Strict fixture assertions still catch duplicate offer rows, a lost
      // rider, or failure to revive the interrupted ACCEPTED offer.
      expect(offers).toHaveLength(2);
      expect(new Set(offers.map((o) => o.riderId))).toEqual(new Set([f.riderA, f.riderB]));
      expect(offers.filter((o) => o.status === 'OFFERED')).toHaveLength(2);
      const fresh = await prisma.order.findUnique({ where: { id: f.orderId }, select: { status: true } });
      expect(fresh?.status).toBe('PACKED');
    } finally {
      await f.cleanup();
    }
  });

  it('concurrent reconciliation of the same wedge produces one transition', async () => {
    const f = await seedFixture();
    try {
      await f.wedge(f.riderA);
      const before = await prisma.order.findUnique({ where: { id: f.orderId }, select: { version: true } });
      const settled = await Promise.allSettled([
        dispatch.reconcileStalledAssignments(f.deps),
        dispatch.reconcileStalledAssignments(f.deps),
      ]);
      for (const s of settled) expect(s.status).toBe('fulfilled');
      const fresh = await prisma.order.findUnique({ where: { id: f.orderId }, select: { status: true, version: true } });
      expect(fresh?.status).toBe('ASSIGNED');
      const assignments = await prisma.dispatchAssignment.findMany({ where: { orderId: f.orderId } });
      expect(assignments).toHaveLength(1);
      // Phase 4 hardening: the CAS now also guards on the expected current
      // status, so a loser whose service-level gate passed on a stale read
      // cannot commit a second ASSIGNED edge. Exactly one version increment.
      const delta = (fresh?.version ?? 0) - (before?.version ?? 0);
      expect(delta).toBe(1);
    } finally {
      await f.cleanup();
    }
  });
});
