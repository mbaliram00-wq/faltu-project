import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@faltu/db', () => {
  const order = {
    findUnique: vi.fn().mockResolvedValue({ id: 'order-1', status: 'PACKED', storeId: 'store-1', dispatch: null }),
    findMany: vi.fn(),
  };
  const dispatchOffer = { findMany: vi.fn(), updateMany: vi.fn(), createManyAndReturn: vi.fn() };
  const dispatchAssignment = {
    findMany: vi.fn(),
    groupBy: vi.fn(async () => []) as never,
    create: vi.fn().mockResolvedValue({
      id: 'asg-1',
      orderId: 'order-1',
      riderId: 'r9',
      status: 'ASSIGNED',
      createdAt: new Date(),
      updatedAt: new Date(),
    }),
  };
  const tx = { order, dispatchAssignment, dispatchOffer, $queryRaw: vi.fn() };
  return { prisma: { ...tx, $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)) } };
});

import { prisma } from '@faltu/db';
import { assignmentFixture } from './assignment.fixture.js';
import { createOffers, recordEscalation, listEscalations, resolveEscalation, reassignEscalation, ESCALATIONS_CAP } from './service.js';
import type { DispatchServiceDeps } from './service.js';

function memKv() {
  const store = new Map<string, string>();
  return {
    kv: {
      get: async (k: string) => store.get(k) ?? null,
      set: async (k: string, v: string) => {
        store.set(k, v);
      },
    },
    store,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  (prisma.order.findUnique as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
    id: 'order-1',
    status: 'PACKED',
    storeId: 'store-1',
  });
  (prisma.dispatchOffer.findMany as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([]);
  (prisma.dispatchOffer.updateMany as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ count: 0 });
  (prisma.dispatchAssignment.findMany as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([]);
  (prisma.dispatchOffer.createManyAndReturn as unknown as ReturnType<typeof vi.fn>).mockImplementation(
    async ({ data }: { data: { riderId: string; score: number }[] }) =>
      data.map((d) => ({
        id: `offer-${d.riderId}`,
        orderId: 'order-1',
        riderId: d.riderId,
        status: 'OFFERED',
        score: d.score,
        factors: null,
        expiresAt: new Date(),
        createdAt: new Date(),
      })),
  );
});

describe('escalation — no rider ≥ 0.5 after radius expansion', () => {
  const locKv = (locs: Record<string, { lat: number; lng: number }>) => ({
    get: async (k: string) => {
      const riderId = k.replace('faltu:rider:loc:', '');
      const l = locs[riderId];
      return l ? JSON.stringify({ ...l, updatedAt: new Date().toISOString() }) : null;
    },
    set: async () => {},
  });

  it('escalates when no rider has data (fallback neutral 0.5 is not a good match)', async () => {
    const escalateToOps = vi.fn().mockResolvedValue(undefined);
    const { kv } = memKv();
    await createOffers('order-1', [], { riderPool: [], escalateToOps, escalationKv: kv });
    expect(escalateToOps).toHaveBeenCalledWith('order-1', 'NO_GOOD_MATCH', 0.5);
  });

  it('escalates when the best rider stays under GOOD_MATCH_SCORE (penalties dock them below)', async () => {
    const escalateToOps = vi.fn().mockResolvedValue(undefined);
    const { kv } = memKv();
    // r1 would clear 0.5 on factors alone (~0.725) but 7 timed-out offers dock it below
    await createOffers('order-1', [], {
      riderPool: ['r1', 'r2'],
      locationKv: locKv({
        r1: { lat: 28.45, lng: 77.02 },
        r2: { lat: 30.0, lng: 79.0 },
      }),
      getRiderRating: async (riderId) => (riderId === 'r1' ? 5 : 1),
      getPenaltyCount: async (riderId) => (riderId === 'r1' ? 7 : 0),
      escalateToOps,
      escalationKv: kv,
    });
    expect(escalateToOps).toHaveBeenCalledTimes(1);
    const [orderId, reason, bestScore] = escalateToOps.mock.calls[0] as [string, string, number];
    expect(orderId).toBe('order-1');
    expect(reason).toBe('NO_GOOD_MATCH');
    expect(bestScore).toBeLessThan(0.5);
  });

  it('does not escalate when a rider clears 0.5', async () => {
    const escalateToOps = vi.fn().mockResolvedValue(undefined);
    await createOffers('order-1', [], {
      riderPool: ['r1', 'r2'],
      locationKv: locKv({
        r1: { lat: 28.45, lng: 77.02 },
        r2: { lat: 30.0, lng: 79.0 },
      }),
      getRiderRating: async (riderId) => (riderId === 'r1' ? 5 : 1),
      escalateToOps,
    });
    expect(escalateToOps).not.toHaveBeenCalled();
  });
});

describe('escalation log (Ops visibility)', () => {
  it('stores escalations and lists newest-first', async () => {
    const { kv, store } = memKv();
    await recordEscalation({ escalationKv: kv } as DispatchServiceDeps, {
      orderId: 'o1',
      reason: 'NO_GOOD_MATCH',
      bestScore: 0.3,
    });
    await recordEscalation({ escalationKv: kv } as DispatchServiceDeps, {
      orderId: 'o2',
      reason: 'NO_GOOD_MATCH',
      bestScore: 0,
    });
    const list = await listEscalations({ escalationKv: kv } as DispatchServiceDeps);
    expect(list.map((e) => e.orderId)).toEqual(['o2', 'o1']);
    expect(list[0]!.bestScore).toBe(0);
    expect(store.has('dispatch:escalations')).toBe(true);
  });

  it('caps the log at ESCALATIONS_CAP entries', async () => {
    const { kv } = memKv();
    for (let i = 0; i < ESCALATIONS_CAP + 20; i++) {
      await recordEscalation({ escalationKv: kv } as DispatchServiceDeps, {
        orderId: `o${i}`,
        reason: 'NO_GOOD_MATCH',
        bestScore: 0.1,
      });
    }
    const list = await listEscalations({ escalationKv: kv } as DispatchServiceDeps);
    expect(list).toHaveLength(ESCALATIONS_CAP);
    expect(list[0]!.orderId).toBe(`o${ESCALATIONS_CAP + 19}`);
  });

  it('createOffers writes the escalation into the log', async () => {
    const { kv } = memKv();
    await createOffers('order-1', [], {
      riderPool: [],
      escalateToOps: vi.fn().mockResolvedValue(undefined),
      escalationKv: kv,
    });
    const list = await listEscalations({ escalationKv: kv } as DispatchServiceDeps);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ orderId: 'order-1', reason: 'NO_GOOD_MATCH' });
  });
});

describe('timeout penalty wiring (offer path)', () => {
  it('passes per-rider penalty counts into scoring — docked score lands on the offer', async () => {
    const { kv } = memKv();
    const createManyAndReturn = prisma.dispatchOffer.createManyAndReturn as unknown as ReturnType<typeof vi.fn>;
    await createOffers('order-1', [], {
      riderPool: ['r1', 'r2'],
      getPenaltyCount: async (riderId) => (riderId === 'r1' ? 2 : 0),
      escalationKv: kv,
    });
    const { data } = createManyAndReturn.mock.calls[0]![0] as {
      data: { riderId: string; score: number }[];
    };
    const byRider = new Map(data.map((d) => [d.riderId, d.score]));
    expect(byRider.get('r1')).toBeCloseTo(0.5 - 2 * 0.05, 10);
    expect(byRider.get('r2')).toBeCloseTo(0.5, 10);
  });
});

describe('resolveEscalation (ops handling)', () => {
  it('marks an escalation resolved with actor + note, persisted across reads', async () => {
    const { kv, store } = memKv();
    await recordEscalation({ escalationKv: kv }, { orderId: 'order-1', reason: 'NO_GOOD_MATCH', bestScore: 0.4 });
    const [ev] = await listEscalations({ escalationKv: kv });
    const resolved = await resolveEscalation({ escalationKv: kv }, ev!.id, 'ops-1', 'rider will be contacted by phone');
    expect(resolved.resolvedAt).toBeDefined();
    expect(resolved.resolvedBy).toBe('ops-1');
    expect(resolved.note).toBe('rider will be contacted by phone');
    const [again] = await listEscalations({ escalationKv: kv });
    expect(again!.resolvedBy).toBe('ops-1');
  });

  it('is idempotent — resolving twice keeps the original resolution', async () => {
    const { kv } = memKv();
    await recordEscalation({ escalationKv: kv }, { orderId: 'order-1', reason: 'NO_GOOD_MATCH', bestScore: 0.3 });
    const [ev] = await listEscalations({ escalationKv: kv });
    await resolveEscalation({ escalationKv: kv }, ev!.id, 'ops-1', 'note one');
    const again = await resolveEscalation({ escalationKv: kv }, ev!.id, 'ops-2', 'note two');
    expect(again.resolvedBy).toBe('ops-1');
    expect(again.note).toBe('note one');
  });

  it('throws notFound for unknown id', async () => {
    const { kv } = memKv();
    await expect(resolveEscalation({ escalationKv: kv }, 'nope', 'ops-1')).rejects.toThrow('Escalation not found');
  });
});

describe('reassignEscalation (ops force-assign)', () => {
  it('assigns the escalated order to the chosen rider and resolves the escalation', async () => {
    const { kv, store } = memKv();
    await recordEscalation({ escalationKv: kv }, { orderId: 'order-1', reason: 'NO_GOOD_MATCH', bestScore: 0.3 });
    const [ev] = await listEscalations({ escalationKv: kv });
    const onDispatchSignal = vi.fn();
    const notifyRiderOnAssign = vi.fn();
    const { assignment, escalation } = await reassignEscalation(
      { escalationKv: kv, commitAssignment: assignmentFixture(prisma), onDispatchSignal, notifyRiderOnAssign },
      ev!.id,
      'r9',
      'ops-1',
    );
    expect(notifyRiderOnAssign).toHaveBeenCalledExactlyOnceWith('r9', 'order-1');
    expect(onDispatchSignal).toHaveBeenCalledExactlyOnceWith({
      kind: 'REASSIGNED', orderId: 'order-1', previousRiderId: null, riderId: 'r9',
    });
    expect(assignment.riderId).toBe('r9');
    expect(assignment.status).toBe('ASSIGNED');
    expect(escalation.resolvedBy).toBe('ops-1');
    expect(escalation.note).toBe('reassigned to r9');
    const [persisted] = await listEscalations({ escalationKv: kv });
    expect(persisted!.resolvedAt).toBeDefined();
    expect(store.get('dispatch:escalations')).toContain('ops-1');
  });

  const prior = {
    id: 'asg-1', orderId: 'order-1', riderId: 'r-old', status: 'ASSIGNED',
    createdAt: new Date(0), updatedAt: new Date(1),
  };
  const assigned = { id: 'order-1', status: 'ASSIGNED', dispatch: prior };

  it.each(['NO_AVAILABLE_RIDER', 'NO_GOOD_MATCH', 'DELIVERY_COORDINATES_MISSING'])(
    'a late %s escalation cannot overwrite an already committed winner',
    async (reason) => {
      const { kv } = memKv();
      const deps = { escalationKv: kv, notifyRiderOnAssign: vi.fn() };
      vi.mocked(prisma.order.findUnique).mockResolvedValue(assigned as never);
      // Scoring began while PACKED but logged the escalation after another rider won.
      await recordEscalation(deps, { orderId: 'order-1', reason, bestScore: 0.3 });
      const [ev] = await listEscalations(deps);
      await expect(reassignEscalation(deps, ev!.id, 'r9', 'ops-1')).rejects.toMatchObject({
        statusCode: 409, details: { code: 'ASSIGNMENT_EXISTS' },
      });
      expect(prisma.dispatchAssignment.create).not.toHaveBeenCalled();
      expect(deps.notifyRiderOnAssign).not.toHaveBeenCalled();
    },
  );

  it('allows same-rider readback without repeating assignment, push or telemetry', async () => {
    const { kv } = memKv();
    const deps = { escalationKv: kv, onDispatchSignal: vi.fn(), notifyRiderOnAssign: vi.fn() };
    await recordEscalation(deps, { orderId: 'order-1', reason: 'NO_GOOD_MATCH', bestScore: 0.3 });
    const [ev] = await listEscalations(deps);
    vi.mocked(prisma.order.findUnique).mockResolvedValue(assigned as never);
    const result = await reassignEscalation(deps, ev!.id, prior.riderId, 'ops-1');
    expect(result.assignment.id).toBe(prior.id);
    expect(prisma.dispatchAssignment.create).not.toHaveBeenCalled();
    expect(deps.onDispatchSignal).not.toHaveBeenCalled();
    expect(deps.notifyRiderOnAssign).not.toHaveBeenCalled();
  });

  it.each(['PICKED_UP', 'IN_TRANSIT'])('keeps %s escalations open without rider changes', async (status) => {
    const { kv } = memKv();
    const deps = { escalationKv: kv, onDispatchSignal: vi.fn(), notifyRiderOnAssign: vi.fn() };
    await recordEscalation(deps, { orderId: 'order-1', reason: 'RIDER_OFFLINE_MID_DELIVERY', bestScore: 0 });
    const [ev] = await listEscalations(deps);
    vi.mocked(prisma.order.findUnique).mockResolvedValue({ ...assigned, status } as never);
    await expect(reassignEscalation(deps, ev!.id, 'r9', 'ops-1')).rejects.toMatchObject({
      statusCode: 409, details: { code: 'INVALID_DISPATCH_STATUS' },
    });
    expect(prisma.dispatchAssignment.create).not.toHaveBeenCalled();
    expect(deps.onDispatchSignal).not.toHaveBeenCalled();
    expect(deps.notifyRiderOnAssign).not.toHaveBeenCalled();
    expect((await listEscalations(deps))[0]?.resolvedAt).toBeUndefined();
  });

  it('rejects reassign of an already-resolved escalation', async () => {
    const { kv } = memKv();
    await recordEscalation({ escalationKv: kv }, { orderId: 'order-1', reason: 'NO_GOOD_MATCH', bestScore: 0.3 });
    const [ev] = await listEscalations({ escalationKv: kv });
    await resolveEscalation({ escalationKv: kv }, ev!.id, 'ops-1');
    await expect(
      reassignEscalation({ escalationKv: kv }, ev!.id, 'r9', 'ops-2'),
    ).rejects.toThrow('Escalation already resolved');
  });

  it('throws notFound for unknown id', async () => {
    const { kv } = memKv();
    await expect(reassignEscalation({ escalationKv: kv }, 'nope', 'r9', 'ops-1')).rejects.toThrow(
      'Escalation not found',
    );
  });
});
