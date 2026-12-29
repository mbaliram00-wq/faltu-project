import { describe, it, expect, vi, beforeEach } from 'vitest';
import { assignBodySchema } from './validators.js';

vi.mock('@faltu/db', () => {
  const order = { findUnique: vi.fn(), findMany: vi.fn() };
  const store = { findUnique: vi.fn() };
  const staff = { findFirst: vi.fn() };
  const dispatchAssignment = {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    create: vi.fn(),
    findMany: vi.fn(),
    groupBy: vi.fn(),
  };
  return { prisma: { order, store, staff, dispatchAssignment, dispatchOffer: { updateMany: vi.fn() } } };
});

import { prisma } from '@faltu/db';
import { assignmentFixture } from './assignment.fixture.js';
import {
  assignOrder,
  listQueue,
  getAssignment,
  canViewAssignment,
  riderAssignedToStore,
  riderAssignedToBuyer,
  listMyAssignments,
  listRiderLoads,
  autoAssignPacked,
  pickLeastLoaded,
  updateRiderLocation,
  getRiderLocation,
  precomputeZoneSurgeCache,
} from './service.js';
import { haversineKm } from '@faltu/utils/geo';
import {
  pickBestRider,
  scoreRider,
  clearMemoryLocations,
} from './location.js';

describe('assignBodySchema', () => {
  it('accepts orderId + optional riderId', () => {
    expect(
      assignBodySchema.safeParse({
        orderId: '22222222-2222-4222-8222-222222222222',
      }).success,
    ).toBe(true);
    expect(
      assignBodySchema.safeParse({
        orderId: '22222222-2222-4222-8222-222222222222',
        riderId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      }).success,
    ).toBe(true);
  });
});

describe('canViewAssignment', () => {
  beforeEach(() => vi.clearAllMocks());

  it('allows admin/support and denies access when the order does not exist', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValue(null as never);
    await expect(canViewAssignment('missing', { sub: 'admin-1', role: 'admin' })).resolves.toBe(false);
    vi.mocked(prisma.order.findUnique).mockResolvedValue({ buyerId: 'b1', storeId: 's1' } as never);
    await expect(canViewAssignment('o1', { sub: 'admin-1', role: 'admin' })).resolves.toBe(true);
    await expect(canViewAssignment('o1', { sub: 'support-1', role: 'support' })).resolves.toBe(true);
  });

  it('limits buyer and rider access to their own order or assignment', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValue({ buyerId: 'buyer-1', storeId: 's1' } as never);
    await expect(canViewAssignment('o1', { sub: 'buyer-1', role: 'buyer' })).resolves.toBe(true);
    await expect(canViewAssignment('o1', { sub: 'buyer-2', role: 'buyer' })).resolves.toBe(false);
    vi.mocked(prisma.dispatchAssignment.findUnique).mockResolvedValue({ riderId: 'rider-1' } as never);
    await expect(canViewAssignment('o1', { sub: 'rider-1', role: 'rider' })).resolves.toBe(true);
    await expect(canViewAssignment('o1', { sub: 'rider-2', role: 'rider' })).resolves.toBe(false);
  });

  it('checks persisted partner ownership and active manager store membership', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValue({ buyerId: 'buyer-1', storeId: 's1' } as never);
    vi.mocked(prisma.store.findUnique).mockResolvedValue({ partnerId: 'partner-1' } as never);
    await expect(canViewAssignment('o1', { sub: 'partner-1', role: 'partner', storeId: 's1' })).resolves.toBe(true);
    await expect(canViewAssignment('o1', { sub: 'partner-2', role: 'partner', storeId: 's1' })).resolves.toBe(false);
    vi.mocked(prisma.staff.findFirst).mockResolvedValue({ id: 'staff-1' } as never);
    await expect(canViewAssignment('o1', { sub: 'manager-1', role: 'manager', storeId: 's1' })).resolves.toBe(true);
    await expect(canViewAssignment('o1', { sub: 'manager-1', role: 'manager', storeId: 's2' })).resolves.toBe(false);
    vi.mocked(prisma.staff.findFirst).mockResolvedValue(null as never);
    await expect(canViewAssignment('o1', { sub: 'manager-2', role: 'manager', storeId: 's1' })).resolves.toBe(false);
  });
});

describe('riderAssignedToStore', () => {
  beforeEach(() => vi.clearAllMocks());

  it('requires an active assignment for the same store', async () => {
    vi.mocked(prisma.dispatchAssignment.findFirst).mockResolvedValue({ id: 'd1' } as never);
    await expect(riderAssignedToStore('store-1', 'rider-1')).resolves.toBe(true);
    expect(prisma.dispatchAssignment.findFirst).toHaveBeenCalledWith({
      where: {
        riderId: 'rider-1',
        order: { storeId: 'store-1', status: { in: expect.any(Array) } },
      },
      select: { id: true },
    });
    vi.mocked(prisma.dispatchAssignment.findFirst).mockResolvedValue(null as never);
    await expect(riderAssignedToStore('store-2', 'rider-1')).resolves.toBe(false);
  });
});

describe('pickLeastLoaded', () => {
  it('picks lowest load; ties keep first in pool', () => {
    const pool = ['r1', 'r2', 'r3'];
    expect(pickLeastLoaded(pool, { r1: 2, r2: 0, r3: 1 })).toBe('r2');
    expect(pickLeastLoaded(pool, { r1: 1, r2: 1, r3: 1 })).toBe('r1');
    expect(pickLeastLoaded(pool, { r1: 5, r2: 5, r3: 2 })).toBe('r3');
  });
});

describe('location scoring', () => {
  it('haversine is ~0 for same point', () => {
    expect(haversineKm({ lat: 28.46, lng: 77.03 }, { lat: 28.46, lng: 77.03 })).toBeCloseTo(0, 5);
  });

  it('score prefers lower load then nearer', () => {
    expect(scoreRider({ load: 0, distanceKm: 5 })).toBeLessThan(
      scoreRider({ load: 1, distanceKm: 0 }),
    );
    expect(scoreRider({ load: 0, distanceKm: 1 })).toBeLessThan(
      scoreRider({ load: 0, distanceKm: 10 }),
    );
  });

  it('pickBestRider balances load and distance', () => {
    const pool = ['r1', 'r2'];
    // same load: nearer wins
    expect(
      pickBestRider(pool, { r1: 0, r2: 0 }, { r1: 5, r2: 1 }),
    ).toBe('r2');
    // load difference dominates small distance
    expect(
      pickBestRider(pool, { r1: 0, r2: 2 }, { r1: 10, r2: 0 }),
    ).toBe('r1');
  });

  it('update/get location in memory', async () => {
    clearMemoryLocations();
    const saved = await updateRiderLocation('r1', 28.46, 77.03);
    expect(saved.lat).toBe(28.46);
    const got = await getRiderLocation('r1');
    expect(got?.lng).toBe(77.03);
    clearMemoryLocations();
  });

  it('relays a stored fix to the customer-tracking seam', async () => {
    clearMemoryLocations();
    const onRiderLocation = vi.fn().mockResolvedValue(undefined);
    await updateRiderLocation('r1', 28.46, 77.03, { onRiderLocation });
    expect(onRiderLocation).toHaveBeenCalledWith(
      'r1',
      expect.objectContaining({ lat: 28.46, lng: 77.03 }),
    );
    clearMemoryLocations();
  });

  it('never lets a failing tracking relay break the ingest', async () => {
    clearMemoryLocations();
    const onRiderLocation = vi.fn().mockRejectedValue(new Error('relay down'));
    const saved = await updateRiderLocation('r1', 28.46, 77.03, {
      onRiderLocation,
    });
    // The fix is stored even though the relay failed.
    expect(saved.lat).toBe(28.46);
    clearMemoryLocations();
  });

  it('stores and returns vehicleType (Phase 2)', async () => {
    clearMemoryLocations();
    await updateRiderLocation('r1', 28.46, 77.03, {}, 'ev-scooter');
    const got = await getRiderLocation('r1');
    expect(got?.vehicleType).toBe('ev-scooter');
    clearMemoryLocations();
  });

  it('round-trips optional telemetry fields (speed/heading/accuracy/battery)', async () => {
    clearMemoryLocations();
    await updateRiderLocation('r1', 28.46, 77.03, {}, undefined, {
      speed: 32,
      heading: 180,
      accuracy: 8,
      batteryLevel: 85,
    });
    const got = await getRiderLocation('r1');
    expect(got?.speed).toBe(32);
    expect(got?.heading).toBe(180);
    expect(got?.accuracy).toBe(8);
    expect(got?.batteryLevel).toBe(85);
    clearMemoryLocations();
  });

  it('rejects reported speed > 250 km/h as SPEED_ANOMALY and never stores the point', async () => {
    clearMemoryLocations();
    await expect(
      updateRiderLocation('r1', 28.46, 77.03, {}, undefined, { speed: 300 }),
    ).rejects.toMatchObject({ statusCode: 422, code: 'SPEED_ANOMALY' });
    expect(await getRiderLocation('r1')).toBeNull();
    clearMemoryLocations();
  });

  it('rejects teleporting pings as HEX_JUMP_ANOMALY and keeps the last good fix', async () => {
    clearMemoryLocations();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-03T00:00:00Z'));
    await updateRiderLocation('r1', 28.4595, 77.0266);
    vi.setSystemTime(new Date('2026-08-03T00:00:02Z')); // 2s later
    // ~111km north in 2s ≈ 200,000 km/h — GPS spoof/teleport
    await expect(updateRiderLocation('r1', 29.4595, 77.0266)).rejects.toMatchObject({
      statusCode: 422,
      code: 'HEX_JUMP_ANOMALY',
    });
    const got = await getRiderLocation('r1');
    expect(got?.lat).toBe(28.4595);
    vi.useRealTimers();
    clearMemoryLocations();
  });

  it('accepts a legal move between pings', async () => {
    clearMemoryLocations();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-03T00:00:00Z'));
    await updateRiderLocation('r1', 28.4595, 77.0266);
    vi.setSystemTime(new Date('2026-08-03T00:01:00Z')); // 60s later
    // ~1.1km in 60s ≈ 67 km/h — city rider, fine
    const saved = await updateRiderLocation('r1', 28.4695, 77.0266);
    expect(saved.lat).toBe(28.4695);
    vi.useRealTimers();
    clearMemoryLocations();
  });
});

describe('assignOrder', () => {
  const orderId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const riderId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const actorId = '88888888-8888-4888-8888-888888888888';

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('inserts the assignment and withdraws all offers on PACKED → ASSIGNED', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      status: 'PACKED',
      storeId: 's1',
      buyerId: 'b1',
      totalPaisa: 100,
      dispatch: null,
    } as never);
    vi.mocked(prisma.dispatchAssignment.create).mockResolvedValue({
      id: 'd1',
      orderId,
      riderId,
      status: 'ASSIGNED',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);
    const commitAssignment = vi.fn(assignmentFixture(prisma));

    const a = await assignOrder(orderId, riderId, actorId, { commitAssignment });
    expect(a.riderId).toBe(riderId);
    expect(commitAssignment).toHaveBeenCalledWith(orderId, actorId, expect.any(Function));
    expect(prisma.dispatchOffer.updateMany).toHaveBeenCalledWith({
      where: { orderId, status: 'OFFERED' }, data: { status: 'WITHDRAWN' },
    });
  });

  it('notifies the rider on fresh PACKED → ASSIGNED (A4.4 push seam)', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      status: 'PACKED',
      storeId: 's1',
      buyerId: 'b1',
      totalPaisa: 100,
      dispatch: null,
    } as never);
    vi.mocked(prisma.dispatchAssignment.create).mockResolvedValue({
      id: 'd1',
      orderId,
      riderId,
      status: 'ASSIGNED',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);
    const notifyRiderOnAssign = vi.fn().mockResolvedValue(undefined);

    await assignOrder(orderId, riderId, actorId, {
      commitAssignment: assignmentFixture(prisma),
      notifyRiderOnAssign,
    });

    expect(notifyRiderOnAssign).toHaveBeenCalledTimes(1);
    expect(notifyRiderOnAssign).toHaveBeenCalledWith(riderId, orderId);
  });

  it('allows only same-rider direct retries without any write or duplicate push', async () => {
    const dispatch = { id: 'd1', orderId, riderId, status: 'ASSIGNED', createdAt: new Date(), updatedAt: new Date() };
    vi.mocked(prisma.order.findUnique).mockResolvedValue({ id: orderId, status: 'ASSIGNED', dispatch } as never);
    const deps = { commitAssignment: vi.fn(), notifyRiderOnAssign: vi.fn() };
    await expect(assignOrder(orderId, riderId, actorId, deps)).resolves.toMatchObject({ id: 'd1', riderId });
    await expect(assignOrder(orderId, 'other', actorId, deps)).rejects.toMatchObject({
      statusCode: 409, details: { code: 'ASSIGNMENT_EXISTS' },
    });
    expect(deps.commitAssignment).not.toHaveBeenCalled();
    expect(deps.notifyRiderOnAssign).not.toHaveBeenCalled();
    expect(prisma.dispatchAssignment.create).not.toHaveBeenCalled();
  });

  it('rejects wrong status', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: orderId,
      status: 'CREATED',
      dispatch: null,
    } as never);
    await expect(assignOrder(orderId, riderId, actorId)).rejects.toMatchObject({
      statusCode: 409,
    });
  });
});

describe('listQueue / getAssignment', () => {
  beforeEach(() => vi.clearAllMocks());

  it('maps queue rows', async () => {
    vi.mocked(prisma.order.findMany).mockResolvedValue([
      {
        id: 'o1',
        storeId: 's1',
        status: 'PACKED',
        totalPaisa: 100,
        buyerId: 'b1',
        dispatch: null,
      },
    ] as never);
    const q = await listQueue('s1');
    expect(q).toHaveLength(1);
    expect(q[0]?.assignment).toBeNull();
  });

  it('W6: a rider-scoped queue filters on the assignment rider (no cross-store leak)', async () => {
    vi.mocked(prisma.order.findMany).mockResolvedValue([
      {
        id: 'o1',
        storeId: 's1',
        status: 'ASSIGNED',
        totalPaisa: 100,
        buyerId: 'b1',
        dispatch: {
          id: 'a1',
          orderId: 'o1',
          riderId: 'r9',
          status: 'ASSIGNED',
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      },
    ] as never);
    await listQueue(null, { assignedRiderId: 'r9' });
    // The rider filter must reach the query, not just the response mapper.
    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ dispatch: { riderId: 'r9' } }),
      }),
    );
  });

  it('W6: an unscoped queue (admin/support) keeps every store', async () => {
    vi.mocked(prisma.order.findMany).mockResolvedValue([] as never);
    await listQueue(null);
    const call = vi.mocked(prisma.order.findMany).mock.calls[0]![0] as {
      where: Record<string, unknown>;
    };
    expect(call.where.dispatch).toBeUndefined();
  });

  it('getAssignment null when missing', async () => {
    vi.mocked(prisma.dispatchAssignment.findUnique).mockResolvedValue(null);
    expect(await getAssignment('x')).toBeNull();
  });

  it('riderAssignedToBuyer true only when assignment exists', async () => {
    vi.mocked(prisma.dispatchAssignment.findFirst).mockResolvedValue({ id: 'd1' } as never);
    expect(await riderAssignedToBuyer('b1', 'r1')).toBe(true);
    vi.mocked(prisma.dispatchAssignment.findFirst).mockResolvedValue(null);
    expect(await riderAssignedToBuyer('b1', 'r1')).toBe(false);
  });

  it('listMyAssignments maps active jobs for rider', async () => {
    vi.mocked(prisma.dispatchAssignment.findMany).mockResolvedValue([
      {
        id: 'd1',
        orderId: 'o1',
        riderId: 'r1',
        status: 'ASSIGNED',
        createdAt: new Date(),
        updatedAt: new Date(),
        order: {
          id: 'o1',
          storeId: 's1',
          status: 'PICKED_UP',
          totalPaisa: 100,
          buyerId: 'b1',
        },
      },
    ] as never);
    const jobs = await listMyAssignments('r1');
    expect(jobs).toHaveLength(1);
    expect(jobs[0]?.status).toBe('PICKED_UP');
    expect(jobs[0]?.assignment?.riderId).toBe('r1');
  });

  it('listRiderLoads returns pool with counts', async () => {
    vi.mocked(prisma.dispatchAssignment.findMany).mockResolvedValue([
      { riderId: 'r1' },
      { riderId: 'r1' },
    ] as never);
    clearMemoryLocations();
    const loads = await listRiderLoads({ riderPool: ['r1', 'r2'], defaultRiderId: 'r1' });
    expect(loads).toEqual([
      { riderId: 'r1', active: 2 },
      { riderId: 'r2', active: 0 },
    ]);
  });

  it('listRiderLoads scopes rider IDs and counts to the requested store', async () => {
    vi.mocked(prisma.dispatchAssignment.findMany).mockImplementation(((args: {
      where: { riderId?: { not?: null; in?: string[] }; order?: { storeId?: string } };
    }) => {
      expect(args.where.order?.storeId).toBe('store-1');
      if (args.where.riderId?.in) {
        return Promise.resolve([{ riderId: 'r1' }, { riderId: 'r1' }] as never);
      }
      if (args.where.riderId?.not === null) {
        return Promise.resolve([{ riderId: 'r1' }, { riderId: 'r1' }] as never);
      }
      return Promise.resolve([{ riderId: 'r1' }, { riderId: 'r1' }] as never);
    }) as never);
    clearMemoryLocations();

    const loads = await listRiderLoads({ riderPool: ['global-rider'] }, { storeId: 'store-1' });

    expect(loads).toEqual([{ riderId: 'r1', active: 2 }]);
    expect(prisma.dispatchAssignment.findMany).toHaveBeenCalledTimes(2);
  });

  it('listRiderLoads includes distance when location known', async () => {
    vi.mocked(prisma.dispatchAssignment.findMany).mockResolvedValue([] as never);
    clearMemoryLocations();
    await updateRiderLocation('r1', 28.4595, 77.0266);
    const loads = await listRiderLoads({
      riderPool: ['r1', 'r2'],
      storeAnchor: { lat: 28.4595, lng: 77.0266 },
    });
    expect(loads[0]?.distanceKm).toBe(0);
    expect(loads[0]?.lat).toBe(28.4595);
    expect(loads[1]?.distanceKm).toBeUndefined();
    clearMemoryLocations();
  });

  it('listRiderLoads includes vehicleType when set', async () => {
    vi.mocked(prisma.dispatchAssignment.findMany).mockResolvedValue([] as never);
    clearMemoryLocations();
    await updateRiderLocation('r1', 28.4595, 77.0266, {}, 'ev-bike');
    const loads = await listRiderLoads({ riderPool: ['r1', 'r2'] });
    expect(loads[0]?.vehicleType).toBe('ev-bike');
    expect(loads[1]?.vehicleType).toBeUndefined();
    clearMemoryLocations();
  });
});

describe('autoAssignPacked', () => {
  beforeEach(() => vi.clearAllMocks());

  it('rejects when auto_dispatch flag off', async () => {
    await expect(
      autoAssignPacked('s1', 'actor', {
        isFeatureEnabled: async (k) => k !== 'auto_dispatch',
        defaultRiderId: 'r1',
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'FEATURE_DISABLED', flag: 'auto_dispatch' },
    });
  });

  it('assigns each PACKED order', async () => {
    vi.mocked(prisma.order.findMany).mockResolvedValue([
      {
        id: 'o1',
        storeId: 's1',
        status: 'PACKED',
        totalPaisa: 100,
        buyerId: 'b1',
        dispatch: null,
      },
      {
        id: 'o2',
        storeId: 's1',
        status: 'ASSIGNED',
        totalPaisa: 50,
        buyerId: 'b2',
        dispatch: null,
      },
    ] as never);
    vi.mocked(prisma.dispatchAssignment.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: 'o1',
      status: 'PACKED',
      storeId: 's1',
      buyerId: 'b1',
      totalPaisa: 100,
      dispatch: null,
    } as never);
    vi.mocked(prisma.dispatchAssignment.create).mockResolvedValue({
      id: 'd1',
      orderId: 'o1',
      riderId: 'r1',
      status: 'ASSIGNED',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);
    const commitAssignment = vi.fn(assignmentFixture(prisma));
    const out = await autoAssignPacked('s1', 'actor', {
      commitAssignment,
      defaultRiderId: 'r1',
    });
    expect(out).toHaveLength(1);
    expect(commitAssignment).toHaveBeenCalledTimes(1);
  });

  it('round-robins least-load across riderPool', async () => {
    const r1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const r2 = 'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2';
    vi.mocked(prisma.order.findMany).mockResolvedValue([
      {
        id: 'o1',
        storeId: 's1',
        status: 'PACKED',
        totalPaisa: 100,
        buyerId: 'b1',
        dispatch: null,
      },
      {
        id: 'o2',
        storeId: 's1',
        status: 'PACKED',
        totalPaisa: 50,
        buyerId: 'b2',
        dispatch: null,
      },
    ] as never);
    // r1 already has one active job
    vi.mocked(prisma.dispatchAssignment.findMany).mockResolvedValue([
      { riderId: r1 },
    ] as never);

    let call = 0;
    vi.mocked(prisma.order.findUnique).mockImplementation(((args: { where: { id: string } }) =>
      Promise.resolve({
        id: args.where.id,
        status: 'PACKED',
        storeId: 's1',
        buyerId: 'b',
        totalPaisa: 10,
        dispatch: null,
      })) as never);
    vi.mocked(prisma.dispatchAssignment.create).mockImplementation(((args: {
      data: { riderId: string; orderId: string };
    }) => {
      call += 1;
      return Promise.resolve({
        id: `d${call}`,
        orderId: args.data.orderId,
        riderId: args.data.riderId,
        status: 'ASSIGNED',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    }) as never);
    const commitAssignment = vi.fn(assignmentFixture(prisma));

    const out = await autoAssignPacked('s1', 'actor', {
      commitAssignment,
      riderPool: [r1, r2],
      defaultRiderId: r1,
    });
    expect(out).toHaveLength(2);
    // Start: r1=1, r2=0 → o1 → r2; then r1=1,r2=1 → o2 → r1 (tie, first in pool)
    expect(out[0]?.riderId).toBe(r2);
    expect(out[1]?.riderId).toBe(r1);
  });

  it('prefers nearer rider when loads equal', async () => {
    const r1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const r2 = 'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2';
    const anchor = { lat: 28.4595, lng: 77.0266 };
    clearMemoryLocations();
    // r1 far, r2 near store
    await updateRiderLocation(r1, 28.5, 77.1);
    await updateRiderLocation(r2, 28.46, 77.027);

    vi.mocked(prisma.order.findMany).mockResolvedValue([
      {
        id: 'o1',
        storeId: 's1',
        status: 'PACKED',
        totalPaisa: 100,
        buyerId: 'b1',
        dispatch: null,
      },
    ] as never);
    vi.mocked(prisma.dispatchAssignment.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: 'o1',
      status: 'PACKED',
      storeId: 's1',
      buyerId: 'b1',
      totalPaisa: 100,
      dispatch: null,
    } as never);
    vi.mocked(prisma.dispatchAssignment.create).mockImplementation(((args: {
      data: { riderId: string; orderId: string };
    }) =>
      Promise.resolve({
        id: 'd1',
        orderId: args.data.orderId,
        riderId: args.data.riderId,
        status: 'ASSIGNED',
        createdAt: new Date(),
        updatedAt: new Date(),
      })) as never);

    const out = await autoAssignPacked('s1', 'actor', {
      commitAssignment: assignmentFixture(prisma),
      riderPool: [r1, r2],
      storeAnchor: anchor,
    });
    expect(out).toHaveLength(1);
    expect(out[0]?.riderId).toBe(r2);
    clearMemoryLocations();
  });
});

describe('precomputeZoneSurgeCache', () => {
  beforeEach(() => vi.clearAllMocks());

  it('writes per-zone multiplier to KV with 5-min TTL', async () => {
    vi.mocked(prisma.order.findMany).mockResolvedValue([
      { id: 'o1', storeId: 's1' },
    ] as never);
    vi.mocked(prisma.dispatchAssignment.findMany).mockResolvedValue([] as never);
    const sets: Array<[string, string, number]> = [];
    const cached = await precomputeZoneSurgeCache(
      {
        riderPool: ['r1'],
        locationKv: { get: async () => null, set: async () => {} },
        getStoreLocation: async (storeId: string) =>
          storeId === 's1' ? { lat: 28.4595, lng: 77.0266 } : null,
        surgeCacheKv: {
          get: async () => null,
          set: async (k: string, v: string, ttl: number) => {
            sets.push([k, v, ttl]);
          },
        },
      },
      new Date('2026-08-08T10:00:00Z'),
    );
    expect(cached).toBe(1);
    expect(sets).toHaveLength(1);
    const [key, value, ttl] = sets[0]!;
    expect(key).toMatch(/^surge:zone:/);
    const parsed = JSON.parse(value!);
    expect(parsed.multiplier).toBeGreaterThanOrEqual(1);
    expect(parsed.demand).toBe(1);
    expect(parsed.supply).toBe(0);
    expect(parsed.validUntil).toBe('2026-08-08T10:05:00.000Z');
    expect(ttl).toBe(300);
  });

  it('no-op when surgeCacheKv absent', async () => {
    vi.mocked(prisma.order.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.dispatchAssignment.findMany).mockResolvedValue([] as never);
    await expect(precomputeZoneSurgeCache({}, new Date())).resolves.toBe(0);
  });
});
