/**
 * Exercise the monolith's injected dispatch transaction on guarded PostgreSQL.
 * New claims must roll back together. The watchdog still repairs assignments
 * left by older binaries that wrote the rider before transitioning the order.
 */
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '@faltu/db';
import * as dispatch from '@faltu/modules/dispatch';
import { transitionOrder } from '@faltu/modules/order';
import { assertIsolatedTestDatabase } from '../../../../scripts/test-db-guard.js';
import { dispatchOrderTransitions } from './dispatch-order.js';

type Deps = import('@faltu/modules/dispatch').DispatchServiceDeps;

const ODD_ACTOR = 'integration:dispatch-recovery';

beforeAll(() => {
  assertIsolatedTestDatabase({
    testUrl: process.env.TEST_DATABASE_URL, devUrl: process.env.DEV_DATABASE_URL, nodeEnv: process.env.NODE_ENV,
  });
  if (process.env.DATABASE_URL !== process.env.TEST_DATABASE_URL) {
    throw new Error('Dispatch integration requires the isolated test worker');
  }
});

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

  const notifyRiderOnAssign = vi.fn(async (_rider: string, _order: string) => undefined);
  const record = vi.fn();
  const deps: Deps = {
    ...dispatchOrderTransitions({}, record),
    notifyRiderOnAssign,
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
    deps, notifyRiderOnAssign, record,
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

async function expectWinner(f: Fixture, rider: string, actor: string) {
  const order = await prisma.order.findUniqueOrThrow({
    where: { id: f.orderId }, select: { status: true, version: true },
  });
  expect(order).toEqual({ status: 'ASSIGNED', version: 1 });
  expect(await prisma.dispatchAssignment.findMany({
    where: { orderId: f.orderId }, select: { riderId: true, status: true },
  })).toEqual([{ riderId: rider, status: 'ASSIGNED' }]);
  expect(await prisma.orderEvent.findMany({
    where: { orderId: f.orderId }, select: { fromStatus: true, toStatus: true, actorId: true },
  })).toEqual([{ fromStatus: 'PACKED', toStatus: 'ASSIGNED', actorId: actor }]);
  expect(await prisma.dispatchOffer.count({ where: { orderId: f.orderId, status: 'OFFERED' } })).toBe(0);
  expect(f.notifyRiderOnAssign).toHaveBeenCalledExactlyOnceWith(rider, f.orderId);
  expect(f.record).toHaveBeenCalledOnce();
}

async function expectRecoveryEvent(f: Fixture) {
  expect(await prisma.orderEvent.findMany({
    where: { orderId: f.orderId }, select: { fromStatus: true, toStatus: true, actorId: true },
  })).toEqual([{ fromStatus: 'PACKED', toStatus: 'ASSIGNED', actorId: 'system:dispatch-reconcile' }]);
  expect(f.notifyRiderOnAssign).not.toHaveBeenCalled();
}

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

      expect(result.stalled).toBeGreaterThanOrEqual(1);
      expect(result.reconciled).toBeGreaterThanOrEqual(1);
      await expectRecoveryEvent(f);
      const after = await prisma.order.findUnique({ where: { id: f.orderId }, select: { status: true, version: true } });
      expect(after?.status).toBe('ASSIGNED');
      expect((after?.version ?? 0) - (before?.version ?? 0)).toBe(1);
      const assignments = await prisma.dispatchAssignment.findMany({ where: { orderId: f.orderId } });
      expect(assignments).toHaveLength(1);
      expect(assignments[0]?.riderId).toBe(f.riderA);
      expect(await prisma.dispatchOffer.findMany({
        where: { orderId: f.orderId }, select: { id: true, riderId: true },
      })).toEqual([{ id: offer!.id, riderId: f.riderA }]);
    } finally {
      await f.cleanup();
    }
  });

  it('heals a legacy manual assignment left before its order transition', async () => {
    const f = await seedFixture();
    try {
      // Recreate a legacy partial commit without invoking a fresh claim.
      const row = await prisma.dispatchAssignment.create({
        data: { orderId: f.orderId, riderId: f.riderB, status: 'ASSIGNED' },
      });
      expect(row.orderId).toBe(f.orderId);
      const result = await dispatch.reconcileStalledAssignments(f.deps);
      // The sweep is global and integration files share one database; assert
      // that this fixture was healed instead of an exact global count.
      expect(result.stalled).toBeGreaterThanOrEqual(1);
      expect(result.reconciled).toBeGreaterThanOrEqual(1);
      await expectRecoveryEvent(f);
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
      await expectRecoveryEvent(f);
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
      await expectWinner(f, winningRider, ODD_ACTOR);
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

  it('allows only one manual winner, including a retry without another push', async () => {
    const f = await seedFixture();
    try {
      await f.openOffers([f.riderA, f.riderB]);
      const results = await Promise.allSettled([f.riderA, f.riderB].map(rider =>
        dispatch.assignOrder(f.orderId, rider, ODD_ACTOR, f.deps)));
      const wins = results.filter(r => r.status === 'fulfilled');
      expect(wins).toHaveLength(1);
      expect(results.find(r => r.status === 'rejected')).toMatchObject({
        reason: { statusCode: 409, details: { code: 'ASSIGNMENT_EXISTS' } },
      });
      const winner = wins[0]!.value.riderId!;
      expect([f.riderA, f.riderB]).toContain(winner);
      const replay = await dispatch.assignOrder(f.orderId, winner, ODD_ACTOR, f.deps);
      expect(replay.id).toBe(wins[0]!.value.id);
      await expectWinner(f, winner, ODD_ACTOR);
    } finally {
      await f.cleanup();
    }
  });

  it.each(['manual', 'offer'])('rejects the stale %s claim after the other path commits', async (slow) => {
    const f = await seedFixture();
    try {
      await f.openOffers([f.riderA, f.riderB]);
      const manual = (deps: Deps) => dispatch.assignOrder(f.orderId, f.riderB, ODD_ACTOR, deps);
      const offer = (deps: Deps) => dispatch.acceptOffer(f.orderId, f.riderA, f.riderA, deps);
      // Force the losing request to finish its pre-checks before its rival wins.
      // Neither winner depends on sleeps or a particular DB scheduling order.
      const stale: Deps = {
        ...f.deps,
        commitAssignment: async (id, actor, claim) => {
          if (slow === 'manual') await offer(f.deps);
          else await manual(f.deps);
          return f.deps.commitAssignment!(id, actor, claim);
        },
      };
      await expect(slow === 'manual' ? manual(stale) : offer(stale)).rejects.toMatchObject({ statusCode: 409 });
      const wonOffer = slow === 'manual';
      await expectWinner(f, wonOffer ? f.riderA : f.riderB, wonOffer ? f.riderA : ODD_ACTOR);
      const accepted = await prisma.dispatchOffer.findMany({
        where: { orderId: f.orderId, status: 'ACCEPTED' }, select: { riderId: true },
      });
      expect(accepted).toEqual(wonOffer ? [{ riderId: f.riderA }] : []);
    } finally {
      await f.cleanup();
    }
  });

  it('leaves a reissued offer open when an earlier acceptance reaches the lock late', async () => {
    const f = await seedFixture();
    try {
      const [old] = await f.openOffers([f.riderA]);
      const stale: Deps = {
        ...f.deps,
        commitAssignment: async (id, actor, claim) => {
          const refreshed = await dispatch.createOffers(id, [f.riderA], f.deps);
          expect(refreshed).toHaveLength(1);
          expect(refreshed[0]!.id).not.toBe(old!.id);
          return f.deps.commitAssignment!(id, actor, claim);
        },
      };
      await expect(dispatch.acceptOffer(f.orderId, f.riderA, f.riderA, stale))
        .rejects.toMatchObject({ statusCode: 409, details: { code: 'OFFER_TAKEN' } });
      expect(await prisma.dispatchAssignment.count({ where: { orderId: f.orderId } })).toBe(0);
      expect(await prisma.dispatchOffer.count({ where: { orderId: f.orderId, status: 'OFFERED' } })).toBe(1);
      expect(f.notifyRiderOnAssign).not.toHaveBeenCalled();
      await dispatch.acceptOffer(f.orderId, f.riderA, f.riderA, f.deps);
      await expectWinner(f, f.riderA, f.riderA);
    } finally {
      await f.cleanup();
    }
  });

  it('an intervening cancellation prevents both assignment and notification', async () => {
    const f = await seedFixture();
    try {
      await f.openOffers([f.riderA]);
      const deps: Deps = {
        ...f.deps,
        commitAssignment: async (id, actor, claim) => {
          expect((await transitionOrder(id, 'CANCELLED', 'cancel'))?.status).toBe('CANCELLED');
          return f.deps.commitAssignment!(id, actor, claim);
        },
      };
      await expect(dispatch.acceptOffer(f.orderId, f.riderA, f.riderA, deps))
        .rejects.toMatchObject({ statusCode: 409 });
      expect(await prisma.dispatchAssignment.count({ where: { orderId: f.orderId } })).toBe(0);
      expect(await prisma.dispatchOffer.count({ where: { orderId: f.orderId, status: 'ACCEPTED' } })).toBe(0);
      expect(await prisma.orderEvent.findMany({
        where: { orderId: f.orderId }, select: { toStatus: true },
      })).toEqual([{ toStatus: 'CANCELLED' }]);
      expect(f.notifyRiderOnAssign).not.toHaveBeenCalled();
      expect(f.record).not.toHaveBeenCalled();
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

  it('rolls back every write on a crash inside the claim and allows one clean retry', async () => {
    const f = await seedFixture();
    try {
      await f.openOffers([f.riderA, f.riderB]);
      const crash: Deps = {
        ...f.deps,
        commitAssignment: (id, actor, claim) => f.deps.commitAssignment!(id, actor, async tx => {
          await claim(tx);
          throw new Error('CRASH_AFTER_CREATE');
        }),
      };
      await expect(dispatch.acceptOffer(f.orderId, f.riderA, ODD_ACTOR, crash)).rejects.toThrow('CRASH_AFTER_CREATE');
      expect(await prisma.order.findUnique({ where: { id: f.orderId }, select: { status: true, version: true } }))
        .toEqual({ status: 'PACKED', version: 0 });
      expect(await prisma.dispatchAssignment.count({ where: { orderId: f.orderId } })).toBe(0);
      expect(await prisma.orderEvent.count({ where: { orderId: f.orderId } })).toBe(0);
      expect(await prisma.dispatchOffer.count({ where: { orderId: f.orderId, status: 'OFFERED' } })).toBe(2);
      expect(f.notifyRiderOnAssign).not.toHaveBeenCalled();
      expect(f.record).not.toHaveBeenCalled();
      await dispatch.acceptOffer(f.orderId, f.riderA, ODD_ACTOR, f.deps);
      await expectWinner(f, f.riderA, ODD_ACTOR);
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
      await expectRecoveryEvent(f);
    } finally {
      await f.cleanup();
    }
  });
});
