import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@faltu/db', () => {
  const order = { findUnique: vi.fn(), findMany: vi.fn() };
  const dispatchAssignment = { create: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), groupBy: vi.fn(async () => []) as never };
  const dispatchOffer = {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    createManyAndReturn: vi.fn(),
  };
  const tx = { order, dispatchAssignment, dispatchOffer, $queryRaw: vi.fn() };
  return { prisma: { ...tx, $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)) } };
});

import { prisma } from '@faltu/db';
import { assignmentFixture } from './assignment.fixture.js';
import { conflict } from '@faltu/utils/error';
import { assignOrder, type DispatchServiceDeps, createOffers, acceptOffer, declineOffer, expireStaleOffers, listMyOffers, batchCollectorStatus, flushBatchAssignments, OFFER_TTL_MS, DEFAULT_STORE_ANCHOR, riderCandidateLookupAnchor } from './service.js';
import { saveRiderLocation, type LocationKv } from './location.js';

function memLocationKv(): LocationKv {
  const m = new Map<string, string>();
  return {
    get: async (k) => m.get(k) ?? null,
    set: async (k, v) => {
      m.set(k, v);
    },
  };
}

const ORDER_ID = '22222222-2222-4222-8222-222222222222';
const RIDER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const RIDER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-08-03T12:00:00Z'));
  vi.mocked(prisma.order.findUnique).mockResolvedValue({
    id: ORDER_ID,
    status: 'PACKED',
    dispatch: null,
  } as never);
  vi.mocked(prisma.dispatchOffer.updateMany).mockResolvedValue({ count: 1 } as never);
  vi.mocked(prisma.dispatchOffer.update).mockResolvedValue({} as never);
  vi.mocked(prisma.dispatchOffer.findMany).mockResolvedValue([] as never);
  vi.mocked(prisma.dispatchAssignment.create).mockResolvedValue({
    id: 'a', orderId: ORDER_ID, riderId: RIDER_A, status: 'ASSIGNED', createdAt: new Date(), updatedAt: new Date(),
  } as never);
  vi.mocked(prisma.dispatchAssignment.findMany).mockResolvedValue([] as never);
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

function openOffer(status = 'OFFERED', expiresInMs = 10_000, orderStatus = 'PACKED'): Record<string, unknown> {
  return {
    id: 'offer-1',
    orderId: ORDER_ID,
    riderId: RIDER_A,
    status,
    expiresAt: new Date(Date.now() + expiresInMs),
    createdAt: new Date(Date.now()),
    order: { id: ORDER_ID, status: orderStatus, dispatch: null },
  };
}

describe('atomic assignment', () => {
  it('fails closed without the transaction hook, even with legacy reconciliation configured', async () => {
    const transitionOrder = vi.fn().mockResolvedValue({ id: ORDER_ID, status: 'ASSIGNED' });
    vi.mocked(prisma.dispatchOffer.findUnique).mockResolvedValue(openOffer() as never);
    const unavailable = { statusCode: 503, details: { code: 'ASSIGNMENT_UNAVAILABLE' } };
    await expect(acceptOffer(ORDER_ID, RIDER_A, RIDER_A, { transitionOrder })).rejects.toMatchObject(unavailable);
    await expect(assignOrder(ORDER_ID, RIDER_B, 'ops', { transitionOrder })).rejects.toMatchObject(unavailable);
    expect(transitionOrder).not.toHaveBeenCalled();
    expect(prisma.dispatchAssignment.create).not.toHaveBeenCalled();
    expect(prisma.dispatchOffer.updateMany).not.toHaveBeenCalled();
  });

  it.each(['manual', 'offer'])('uses only injected transaction delegates for a %s claim', async (path) => {
    const create = vi.fn().mockResolvedValue({
      id: 'a', orderId: ORDER_ID, riderId: RIDER_A, status: 'ASSIGNED', createdAt: new Date(), updatedAt: new Date(),
    });
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const commitAssignment = assignmentFixture({
      dispatchAssignment: { create }, dispatchOffer: { updateMany },
    } as never);
    if (path === 'offer') {
      vi.mocked(prisma.dispatchOffer.findUnique).mockResolvedValue(openOffer() as never);
      await acceptOffer(ORDER_ID, RIDER_A, RIDER_A, { commitAssignment });
    } else {
      await assignOrder(ORDER_ID, RIDER_A, 'ops', { commitAssignment });
    }
    expect(create).toHaveBeenCalledTimes(1);
    expect(updateMany).toHaveBeenCalledTimes(path === 'offer' ? 2 : 1);
    expect(prisma.dispatchAssignment.create).not.toHaveBeenCalled();
    expect(prisma.dispatchOffer.updateMany).not.toHaveBeenCalled();
  });

  it('a stale manual call cannot replace an accepted rider or use ASSIGNED as proof it won', async () => {
    const snapshot = Promise.withResolvers<{ id: string; status: string; dispatch: null }>();
    vi.mocked(prisma.order.findUnique).mockReturnValueOnce(snapshot.promise as never);
    vi.mocked(prisma.dispatchOffer.findUnique).mockResolvedValue(openOffer() as never);
    const notifyRiderOnAssign = vi.fn();
    let committed = false;
    const deps: DispatchServiceDeps = {
      notifyRiderOnAssign,
      commitAssignment: async (id, _actor, claim) => {
        if (committed) return null;
        await claim(prisma);
        expect(notifyRiderOnAssign).not.toHaveBeenCalled();
        committed = true;
        return { id, status: 'ASSIGNED' };
      },
    };
    const delayed = assignOrder(ORDER_ID, RIDER_B, 'ops', deps);
    await acceptOffer(ORDER_ID, RIDER_A, RIDER_A, deps);
    snapshot.resolve({ id: ORDER_ID, status: 'PACKED', dispatch: null });
    await expect(delayed).rejects.toMatchObject({ statusCode: 409, details: { code: 'ASSIGNMENT_EXISTS' } });
    expect(prisma.dispatchAssignment.create).toHaveBeenCalledTimes(1);
    expect(prisma.order.findUnique).toHaveBeenCalledTimes(1);
    expect(notifyRiderOnAssign).toHaveBeenCalledExactlyOnceWith(RIDER_A, ORDER_ID);
  });

  it('a stale acceptance cannot replace a committed manual winner', async () => {
    const ready = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const notifyRiderOnAssign = vi.fn();
    const deps: DispatchServiceDeps = {
      notifyRiderOnAssign,
      commitAssignment: async (id, actor, claim) => {
        if (actor === RIDER_A) {
          ready.resolve();
          await resume.promise;
          throw conflict('Order already advanced', { code: 'STALE_ORDER_VERSION' });
        }
        await claim(prisma);
        return { id, status: 'ASSIGNED' };
      },
    };
    vi.mocked(prisma.dispatchOffer.findUnique).mockResolvedValue(openOffer() as never);
    vi.mocked(prisma.dispatchAssignment.create).mockResolvedValueOnce({
      id: 'b', orderId: ORDER_ID, riderId: RIDER_B, status: 'ASSIGNED', createdAt: new Date(), updatedAt: new Date(),
    } as never);
    const delayed = acceptOffer(ORDER_ID, RIDER_A, RIDER_A, deps);
    await ready.promise;
    await assignOrder(ORDER_ID, RIDER_B, 'ops', deps);
    resume.resolve();
    await expect(delayed).rejects.toMatchObject({ statusCode: 409, details: { code: 'OFFER_TAKEN' } });
    expect(prisma.dispatchAssignment.create).toHaveBeenCalledTimes(1);
    expect(prisma.dispatchOffer.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { orderId: ORDER_ID, status: 'OFFERED' }, data: { status: 'WITHDRAWN' },
    });
    expect(notifyRiderOnAssign).toHaveBeenCalledExactlyOnceWith(RIDER_B, ORDER_ID);
  });

  it('requires the claim to have run, even if the hook returns ASSIGNED', async () => {
    const notifyRiderOnAssign = vi.fn();
    await expect(assignOrder(ORDER_ID, RIDER_A, 'ops', {
      commitAssignment: async (id) => ({ id, status: 'ASSIGNED' }), notifyRiderOnAssign,
    })).rejects.toMatchObject({ details: { code: 'ASSIGNMENT_EXISTS' } });
    expect(notifyRiderOnAssign).not.toHaveBeenCalled();
  });

  it('propagates unrelated unique violations without closing an offer', async () => {
    vi.mocked(prisma.dispatchOffer.findUnique).mockResolvedValue(openOffer() as never);
    const failure = Object.assign(new Error('Unrelated constraint'), { code: 'P2002' });
    await expect(acceptOffer(ORDER_ID, RIDER_A, RIDER_A, {
      commitAssignment: vi.fn().mockRejectedValue(failure),
    })).rejects.toBe(failure);
    expect(prisma.dispatchOffer.updateMany).not.toHaveBeenCalled();
  });

  it('a stale peak queue entry cannot displace a manual winner', async () => {
    const deps = { isPeakHour: async () => true, commitAssignment: vi.fn(), notifyRiderOnAssign: vi.fn() };
    await createOffers(ORDER_ID, [RIDER_A], deps);
    vi.mocked(prisma.order.findUnique).mockResolvedValueOnce({
      id: ORDER_ID, status: 'ASSIGNED', dispatch: { id: 'b', riderId: RIDER_B, status: 'ASSIGNED' },
    } as never);
    await flushBatchAssignments(deps);
    expect(deps.commitAssignment).not.toHaveBeenCalled();
    expect(deps.notifyRiderOnAssign).not.toHaveBeenCalled();
    expect(prisma.dispatchAssignment.create).not.toHaveBeenCalled();
  });

  it('never pushes or records surge acceptance after a failed order event insert', async () => {
    vi.mocked(prisma.dispatchOffer.findUnique).mockResolvedValue(openOffer() as never);
    const notifyRiderOnAssign = vi.fn();
    const surgeAcceptanceKv = { get: vi.fn(), set: vi.fn() };
    await expect(acceptOffer(ORDER_ID, RIDER_A, RIDER_A, {
      notifyRiderOnAssign,
      surgeAcceptanceKv,
      commitAssignment: async (_id, _actor, claim) => {
        await claim(prisma);
        throw new Error('event failed');
      },
    })).rejects.toThrow('event failed');
    expect(prisma.dispatchAssignment.create).toHaveBeenCalledTimes(1);
    expect(prisma.dispatchOffer.updateMany).toHaveBeenCalledTimes(2);
    expect(notifyRiderOnAssign).not.toHaveBeenCalled();
    expect(surgeAcceptanceKv.set).not.toHaveBeenCalled();
  });

  it('does not publish offers when the order was assigned while ranking candidates', async () => {
    vi.mocked(prisma.order.findUnique)
      .mockResolvedValueOnce({ id: ORDER_ID, status: 'PACKED', dispatch: null } as never)
      .mockResolvedValueOnce({ id: ORDER_ID, status: 'ASSIGNED', dispatch: { id: 'winner' } } as never);
    vi.mocked(prisma.dispatchOffer.createManyAndReturn).mockResolvedValue([]);
    await expect(createOffers(ORDER_ID, [RIDER_B])).rejects.toMatchObject({
      statusCode: 409, details: { code: 'INVALID_DISPATCH_STATUS' },
    });
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    expect(prisma.dispatchOffer.createManyAndReturn).not.toHaveBeenCalled();
    expect(prisma.dispatchOffer.updateMany).not.toHaveBeenCalled();
  });
});

describe('expireStaleOffers', () => {
  it('sweeps OFFERED rows past their deadline', async () => {
    vi.mocked(prisma.dispatchOffer.findMany).mockResolvedValue([
      { riderId: 'r1', orderId: 'o1' },
      { riderId: 'r2', orderId: 'o2' },
      { riderId: 'r3', orderId: 'o3' },
    ] as never);
    vi.mocked(prisma.dispatchOffer.updateMany).mockResolvedValue({ count: 3 } as never);
    const n = await expireStaleOffers();
    expect(n).toBe(3);
    expect(prisma.dispatchOffer.updateMany).toHaveBeenCalledWith({
      where: { status: 'OFFERED', expiresAt: { lt: new Date() } },
      data: { status: 'EXPIRED' },
    });
  });
});

describe('riderCandidateLookupAnchor', () => {
  it('uses the actual outlet when it is known and keeps the legacy fallback otherwise', () => {
    const patnaOutlet = { lat: 25.5941, lng: 85.1376 };
    expect(riderCandidateLookupAnchor(patnaOutlet, DEFAULT_STORE_ANCHOR)).toEqual(patnaOutlet);
    expect(riderCandidateLookupAnchor(null, DEFAULT_STORE_ANCHOR)).toEqual(DEFAULT_STORE_ANCHOR);
  });
});

describe('createOffers', () => {
  it('creates one offer per pool rider, ranked, with TTL', async () => {
    vi.mocked(prisma.dispatchOffer.createManyAndReturn).mockResolvedValue([
      { id: 'o1', orderId: ORDER_ID, riderId: RIDER_A, status: 'OFFERED', expiresAt: new Date(Date.now() + OFFER_TTL_MS), createdAt: new Date() },
      { id: 'o2', orderId: ORDER_ID, riderId: RIDER_B, status: 'OFFERED', expiresAt: new Date(Date.now() + OFFER_TTL_MS), createdAt: new Date() },
    ] as never);
    const offers = await createOffers(ORDER_ID, [RIDER_A, RIDER_B]);
    expect(offers).toHaveLength(2);
    const neutralFactors = {
      etaToStoreMin: null,
      etaToBuyerMin: null,
      surgeMultiplier: 1,
      rating: null,
      minsSinceLastAssignment: null,
      storeFamiliarity: 0,
      surgeAcceptanceRate: null,
    };
    expect(prisma.dispatchOffer.createManyAndReturn).toHaveBeenCalledWith({
      skipDuplicates: true,
      data: [
        {
          orderId: ORDER_ID,
          riderId: RIDER_A,
          expiresAt: new Date(Date.now() + OFFER_TTL_MS),
          score: 0.5,
          factors: neutralFactors,
        },
        {
          orderId: ORDER_ID,
          riderId: RIDER_B,
          expiresAt: new Date(Date.now() + OFFER_TTL_MS),
          score: 0.5,
          factors: neutralFactors,
        },
      ],
    });
  });

  it('ranks the nearer rider first and persists score + factors', async () => {
    const locationKv = memLocationKv();
    // B at the store anchor (ETA 0), A ~11km north (ETA ~27min).
    await saveRiderLocation(RIDER_B, DEFAULT_STORE_ANCHOR.lat, DEFAULT_STORE_ANCHOR.lng, locationKv);
    await saveRiderLocation(RIDER_A, DEFAULT_STORE_ANCHOR.lat + 0.1, DEFAULT_STORE_ANCHOR.lng, locationKv);
    vi.mocked(prisma.dispatchOffer.createManyAndReturn).mockImplementation(
      (async ({ data }: { data: Record<string, unknown>[] }) =>
        (data as Record<string, unknown>[]).map((d, i) => ({
          id: `o${i}`,
          status: 'OFFERED',
          createdAt: new Date(),
          ...d,
        }))) as never,
    );
    const offers = await createOffers(ORDER_ID, [RIDER_A, RIDER_B], { locationKv });
    expect(offers.map((o) => o.riderId)).toEqual([RIDER_B, RIDER_A]);
    // near rider score with dynamic weights (base weights at hour=12, fleetUtil=0, surge=1.0)
    expect(offers[0]!.score).toBeCloseTo(0.705, 2);
    expect(offers[1]!.score).toBeCloseTo(0.295, 2);
    expect((offers[0]!.factors as { etaToStoreMin: number }).etaToStoreMin).toBeCloseTo(0, 1);
  });

  it('rejects orders that are not PACKED', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValue({ id: ORDER_ID, status: 'IN_TRANSIT' } as never);
    await expect(createOffers(ORDER_ID, [RIDER_A])).rejects.toThrow('Order must be PACKED to offer');
  });

  it('refuses to re-enter the offer pool when an assignment already exists', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: ORDER_ID,
      status: 'PACKED',
      dispatch: { id: 'assignment-1', status: 'ASSIGNED' },
    } as never);
    await expect(createOffers(ORDER_ID, [RIDER_A])).rejects.toMatchObject({
      details: { code: 'ASSIGNMENT_EXISTS' },
    });
    expect(prisma.dispatchOffer.createManyAndReturn).not.toHaveBeenCalled();
  });

  it('allows an unassigned PACKED order to enter the offer flow', async () => {
    vi.mocked(prisma.dispatchOffer.createManyAndReturn).mockResolvedValue([
      { id: 'o1', orderId: ORDER_ID, riderId: RIDER_A, status: 'OFFERED', expiresAt: new Date(Date.now() + OFFER_TTL_MS), createdAt: new Date() },
    ] as never);
    const offers = await createOffers(ORDER_ID, [RIDER_A]);
    expect(offers).toHaveLength(1);
    expect(prisma.dispatchOffer.createManyAndReturn).toHaveBeenCalled();
  });


  it('re-offer revives the spent (orderId, riderId) row instead of 500ing on the unique pair', async () => {
    vi.mocked(prisma.dispatchOffer.createManyAndReturn).mockResolvedValue([]);
    vi.mocked(prisma.dispatchOffer.update).mockResolvedValue({
      id: 'o9', orderId: ORDER_ID, riderId: RIDER_A, status: 'OFFERED',
      expiresAt: new Date(Date.now() + OFFER_TTL_MS), createdAt: new Date(),
    } as never);
    const offers = await createOffers(ORDER_ID, [RIDER_A]);
    expect(offers).toHaveLength(1);
    expect(prisma.dispatchOffer.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { orderId_riderId: { orderId: ORDER_ID, riderId: RIDER_A } },
        data: expect.objectContaining({ id: expect.any(String), status: 'OFFERED' }),
      }),
    );
  });

  it('uses injected etaProvider for ETA factors (Valhalla seam)', async () => {
    const locationKv = memLocationKv();
    await saveRiderLocation(RIDER_A, DEFAULT_STORE_ANCHOR.lat, DEFAULT_STORE_ANCHOR.lng, locationKv);
    // The order's drop-off — the buyer ETA is the rider's travel time to it.
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: ORDER_ID,
      status: 'PACKED',
      deliveryLat: 28.5,
      deliveryLng: 77.1,
    } as never);
    vi.mocked(prisma.dispatchOffer.createManyAndReturn).mockImplementation(
      (async ({ data }: { data: Record<string, unknown>[] }) =>
        (data as Record<string, unknown>[]).map((d, i) => ({
          id: `o${i}`,
          status: 'OFFERED',
          createdAt: new Date(),
          ...d,
        }))) as never,
    );
    const etaProvider = vi.fn().mockResolvedValue(4.2);
    const offers = await createOffers(ORDER_ID, [RIDER_A], {
      locationKv,
      etaProvider,
    });
    expect(etaProvider).toHaveBeenCalled();
    expect((offers[0]!.factors as { etaToStoreMin: number }).etaToStoreMin).toBe(4.2);
    expect((offers[0]!.factors as { etaToBuyerMin: number }).etaToBuyerMin).toBe(4.2);
  });

  it('leaves the buyer ETA null when the order has no drop-off (address-only)', async () => {
    const locationKv = memLocationKv();
    await saveRiderLocation(RIDER_A, DEFAULT_STORE_ANCHOR.lat, DEFAULT_STORE_ANCHOR.lng, locationKv);
    vi.mocked(prisma.dispatchOffer.createManyAndReturn).mockImplementation(
      (async ({ data }: { data: Record<string, unknown>[] }) =>
        (data as Record<string, unknown>[]).map((d, i) => ({
          id: `o${i}`,
          status: 'OFFERED',
          createdAt: new Date(),
          ...d,
        }))) as never,
    );
    const offers = await createOffers(ORDER_ID, [RIDER_A], { locationKv });
    const factors = offers[0]!.factors as { etaToStoreMin: number | null; etaToBuyerMin: number | null };
    expect(factors.etaToStoreMin).not.toBeNull();
    // No destination ⇒ no signal. Never a fake number.
    expect(factors.etaToBuyerMin).toBeNull();
  });

  it('uses zone surge multiplier for the store cell when seam is injected', async () => {
    const locationKv = memLocationKv();
    await saveRiderLocation(RIDER_A, DEFAULT_STORE_ANCHOR.lat, DEFAULT_STORE_ANCHOR.lng, locationKv);
    vi.mocked(prisma.dispatchOffer.createManyAndReturn).mockImplementation(
      (async ({ data }: { data: Record<string, unknown>[] }) =>
        (data as Record<string, unknown>[]).map((d, i) => ({
          id: `o${i}`,
          status: 'OFFERED',
          createdAt: new Date(),
          ...d,
        }))) as never,
    );
    const getZoneSurgeMultiplier = vi.fn().mockResolvedValue(2.5);
    const getStoreLocation = vi.fn().mockResolvedValue(DEFAULT_STORE_ANCHOR);
    const offers = await createOffers(ORDER_ID, [RIDER_A], {
      locationKv,
      getStoreLocation,
      getZoneSurgeMultiplier,
      getSurgeMultiplier: vi.fn().mockResolvedValue(1.0),
    });
    expect(getZoneSurgeMultiplier).toHaveBeenCalledTimes(1);
    expect(
      (offers[0]!.factors as { surgeMultiplier: number }).surgeMultiplier,
    ).toBe(2.5);
  });

  it('withdraws prior open offers for the same order', async () => {
    vi.mocked(prisma.dispatchOffer.createManyAndReturn).mockResolvedValue([openOffer()] as never);
    await createOffers(ORDER_ID, [RIDER_A]);
    expect(prisma.dispatchOffer.updateMany).toHaveBeenCalledWith({
      where: { orderId: ORDER_ID, status: 'OFFERED' },
      data: { status: 'WITHDRAWN' },
    });
  });

  it('peak: withholds offers and queues the job for batch flush', async () => {
    const deps = { isPeakHour: async () => true, commitAssignment: assignmentFixture(prisma) };
    vi.mocked(prisma.dispatchAssignment.create).mockResolvedValue({
      id: 'a1',
      orderId: ORDER_ID,
      riderId: RIDER_A,
      status: 'ASSIGNED',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);
    const offers = await createOffers(ORDER_ID, [RIDER_A, RIDER_B], deps);
    expect(offers).toEqual([]);
    expect(prisma.dispatchOffer.createManyAndReturn).not.toHaveBeenCalled();
    const status = await batchCollectorStatus(deps);
    expect(status.peak).toBe(true);
    expect(status.pending).toBe(1);
    await flushBatchAssignments(deps);
    const after = await batchCollectorStatus(deps);
    expect(after.pending).toBe(0);
    expect(after.lastFlushCount).toBe(1);
  });
});

describe('acceptOffer', () => {
  it('accepts, withdraws rivals, persists assignment, transitions order', async () => {
    vi.mocked(prisma.dispatchOffer.findUnique).mockResolvedValue(openOffer() as never);
    const offer = await acceptOffer(ORDER_ID, RIDER_A, RIDER_A, {
      commitAssignment: assignmentFixture(prisma),
    });
    expect(offer.status).toBe('ACCEPTED');
    expect(prisma.dispatchOffer.updateMany).toHaveBeenCalledWith({
      where: { orderId: ORDER_ID, status: 'OFFERED', riderId: { not: RIDER_A } },
      data: { status: 'WITHDRAWN' },
    });
    expect(prisma.dispatchAssignment.create).toHaveBeenCalledWith({
      data: { orderId: ORDER_ID, riderId: RIDER_A, status: 'ASSIGNED' },
    });
  });

  it('notifies the rider on accept (A4.4 push seam)', async () => {
    vi.mocked(prisma.dispatchOffer.findUnique).mockResolvedValue(openOffer() as never);
    const notifyRiderOnAssign = vi.fn().mockResolvedValue(undefined);
    await acceptOffer(ORDER_ID, RIDER_A, RIDER_A, {
      commitAssignment: assignmentFixture(prisma),
      notifyRiderOnAssign,
    });
    expect(notifyRiderOnAssign).toHaveBeenCalledTimes(1);
    expect(notifyRiderOnAssign).toHaveBeenCalledWith(RIDER_A, ORDER_ID);
  });

  it('accept without notify seam does not throw', async () => {
    vi.mocked(prisma.dispatchOffer.findUnique).mockResolvedValue(openOffer() as never);
    await expect(
      acceptOffer(ORDER_ID, RIDER_A, RIDER_A, {
        commitAssignment: assignmentFixture(prisma),
      }),
    ).resolves.toMatchObject({ status: 'ACCEPTED' });
  });

  it('does not re-notify when the order is already ASSIGNED (no double-push)', async () => {
    vi.mocked(prisma.dispatchOffer.findUnique).mockResolvedValue(
      openOffer('OFFERED', 10_000, 'ASSIGNED') as never,
    );
    const notifyRiderOnAssign = vi.fn().mockResolvedValue(undefined);
    await expect(acceptOffer(ORDER_ID, RIDER_A, RIDER_A, {
      commitAssignment: assignmentFixture(prisma),
      notifyRiderOnAssign,
    })).rejects.toMatchObject({ details: { code: 'OFFER_TAKEN' } });
    expect(prisma.dispatchAssignment.create).not.toHaveBeenCalled();
    expect(notifyRiderOnAssign).not.toHaveBeenCalled();
  });

  it('a rejecting notify seam propagates but the assignment is already written', async () => {
    vi.mocked(prisma.dispatchOffer.findUnique).mockResolvedValue(openOffer() as never);
    await expect(
      acceptOffer(ORDER_ID, RIDER_A, RIDER_A, {
        commitAssignment: assignmentFixture(prisma),
        notifyRiderOnAssign: vi.fn().mockRejectedValue(new Error('push down')),
      }),
    ).rejects.toThrow('push down');
    expect(prisma.dispatchAssignment.create).toHaveBeenCalled();
  });

  it('loses the race when another rider already holds the order (OFFER_TAKEN)', async () => {
    vi.mocked(prisma.dispatchOffer.findUnique).mockResolvedValue(openOffer() as never);
    // Unique(orderId) violation — the other rider won the assignment.
    vi.mocked(prisma.dispatchAssignment.create).mockRejectedValue(
      Object.assign(new Error('Unique constraint'), { code: 'P2002' }) as never,
    );
    await expect(
      acceptOffer(ORDER_ID, RIDER_A, RIDER_A, {
        commitAssignment: assignmentFixture(prisma),
      }),
    ).rejects.toMatchObject({ details: { code: 'OFFER_TAKEN' } });
  });

  it('rejects a duplicate accept whose offer is no longer OFFERED (CAS)', async () => {
    vi.mocked(prisma.dispatchOffer.findUnique).mockResolvedValue(openOffer() as never);
    vi.mocked(prisma.dispatchOffer.updateMany).mockResolvedValue({ count: 0 } as never);
    await expect(
      acceptOffer(ORDER_ID, RIDER_A, RIDER_A, {
        commitAssignment: assignmentFixture(prisma),
      }),
    ).rejects.toMatchObject({ details: { code: 'OFFER_TAKEN' } });
  });

  it('fences acceptance against expiry or a reissued offer inside the transaction', async () => {
    vi.mocked(prisma.dispatchOffer.findUnique).mockResolvedValue(openOffer() as never);
    const commitAssignment = vi.fn(assignmentFixture(prisma));
    vi.mocked(prisma.dispatchOffer.updateMany).mockResolvedValue({ count: 0 } as never);
    await expect(acceptOffer(ORDER_ID, RIDER_A, RIDER_A, { commitAssignment }))
      .rejects.toMatchObject({ details: { code: 'OFFER_TAKEN' } });
    expect(commitAssignment).toHaveBeenCalledWith(ORDER_ID, RIDER_A, expect.any(Function));
    expect(prisma.dispatchOffer.updateMany).toHaveBeenCalledWith({
      where: { id: 'offer-1', status: 'OFFERED', createdAt: new Date(),
        expiresAt: { equals: new Date(Date.now() + 10_000), gt: new Date() } },
      data: { status: 'ACCEPTED' },
    });
    expect(prisma.dispatchOffer.updateMany).toHaveBeenCalledTimes(1);
  });

  it('rejects an expired offer with OFFER_EXPIRED', async () => {
    vi.mocked(prisma.dispatchOffer.findUnique).mockResolvedValue(openOffer('OFFERED', -1_000) as never);
    await expect(acceptOffer(ORDER_ID, RIDER_A, RIDER_A)).rejects.toThrow('Offer expired');
  });

  it('rejects offers that are not open', async () => {
    vi.mocked(prisma.dispatchOffer.findUnique).mockResolvedValue(openOffer('EXPIRED') as never);
    await expect(acceptOffer(ORDER_ID, RIDER_A, RIDER_A)).rejects.toThrow('Offer not found or not open');
  });
});

describe('declineOffer', () => {
  it('does not overwrite a concurrently accepted or reissued offer', async () => {
    vi.mocked(prisma.dispatchOffer.findUnique).mockResolvedValue(openOffer() as never);
    vi.mocked(prisma.dispatchOffer.updateMany).mockResolvedValue({ count: 0 } as never);
    await expect(declineOffer(ORDER_ID, RIDER_A, RIDER_A)).rejects.toMatchObject({ details: { code: 'OFFER_NOT_OPEN' } });
    expect(prisma.dispatchOffer.update).not.toHaveBeenCalled();
  });

  it('closes only the declining rider offer as DECLINED, no assignment', async () => {
    vi.mocked(prisma.dispatchOffer.findUnique).mockResolvedValue(openOffer() as never);
    const offer = await declineOffer(ORDER_ID, RIDER_A, RIDER_A);
    expect(offer.status).toBe('DECLINED');
    expect(prisma.dispatchOffer.updateMany).toHaveBeenCalledWith({
      where: { id: 'offer-1', status: 'OFFERED', createdAt: new Date(),
        expiresAt: { equals: new Date(Date.now() + 10_000), gte: new Date() } },
      data: { status: 'DECLINED' },
    });
    expect(prisma.dispatchOffer.updateMany).not.toHaveBeenCalledWith({
      where: { orderId: ORDER_ID, status: 'OFFERED' },
      data: { status: 'WITHDRAWN' },
    });
    expect(prisma.dispatchAssignment.create).not.toHaveBeenCalled();
  });

  it('rejects an expired offer with OFFER_EXPIRED', async () => {
    vi.mocked(prisma.dispatchOffer.findUnique).mockResolvedValue(openOffer('OFFERED', -1_000) as never);
    await expect(declineOffer(ORDER_ID, RIDER_A, RIDER_A)).rejects.toThrow('Offer expired');
    expect(prisma.dispatchOffer.updateMany).toHaveBeenCalledWith({
      where: { id: 'offer-1', status: 'OFFERED', createdAt: new Date(), expiresAt: new Date(Date.now() - 1_000) },
      data: { status: 'EXPIRED' },
    });
  });

  it('rejects offers that are not open', async () => {
    vi.mocked(prisma.dispatchOffer.findUnique).mockResolvedValue(openOffer('WITHDRAWN') as never);
    await expect(declineOffer(ORDER_ID, RIDER_A, RIDER_A)).rejects.toThrow('Offer not found or not open');
    expect(prisma.dispatchOffer.update).not.toHaveBeenCalled();
  });
});

describe('listMyOffers', () => {
  it('returns only open offers for the rider', async () => {
    vi.mocked(prisma.dispatchOffer.findMany).mockResolvedValue([
      { id: 'o1', orderId: ORDER_ID, riderId: RIDER_A, status: 'OFFERED', expiresAt: new Date(Date.now() + 5_000), createdAt: new Date() },
    ] as never);
    const offers = await listMyOffers(RIDER_A);
    expect(offers).toHaveLength(1);
    expect(prisma.dispatchOffer.findMany).toHaveBeenCalledWith({
      where: { riderId: RIDER_A, status: 'OFFERED' },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
  });
});
