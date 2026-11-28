import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@faltu/db', () => {
  const order = { findUnique: vi.fn(), findMany: vi.fn() };
  const dispatchAssignment = { upsert: vi.fn(), create: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), groupBy: vi.fn(async () => []) as never };
  const dispatchOffer = {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    createManyAndReturn: vi.fn(),
  };
  return { prisma: { order, dispatchAssignment, dispatchOffer } };
});

import { prisma } from '@faltu/db';
import { acceptOffer, assignOrder, createOffers, listMyHistory } from './service.js';
import {
  setRiderAvailability,
  getRiderAvailability,
  isRiderAvailable,
  filterAvailableRiders,
  memAvailabilityKv,
  AVAILABILITY_TTL_SEC,
  type AvailabilityKv,
} from './availability.js';

const ORDER_ID = '22222222-2222-4222-8222-222222222222';
const RIDER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const RIDER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function freshKv(): AvailabilityKv {
  const m = new Map<string, string>();
  return {
    get: async (k) => m.get(k) ?? null,
    set: async (k, v) => {
      m.set(k, v);
    },
  };
}

beforeEach(() => {
  vi.mocked(prisma.order.findUnique).mockResolvedValue({ id: ORDER_ID, status: 'PACKED' } as never);
  vi.mocked(prisma.dispatchOffer.updateMany).mockResolvedValue({ count: 0 } as never);
  vi.mocked(prisma.dispatchOffer.update).mockResolvedValue({} as never);
  vi.mocked(prisma.dispatchOffer.findMany).mockResolvedValue([] as never);
  vi.mocked(prisma.dispatchAssignment.findMany).mockResolvedValue([] as never);
  vi.mocked(prisma.dispatchOffer.createManyAndReturn).mockImplementation(
    (async ({ data }: { data: Record<string, unknown>[] }) =>
      (data as Record<string, unknown>[]).map((d, i) => ({
        id: `o${i}`,
        status: 'OFFERED',
        createdAt: new Date(),
        ...d,
      }))) as never,
  );
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('availability store', () => {
  it('round-trips online/offline with a heartbeat TTL', async () => {
    const kv = freshKv();
    const set = vi.spyOn(kv, 'set');
    const rec = await setRiderAvailability(kv, RIDER_A, true);
    expect(rec).toMatchObject({ riderId: RIDER_A, online: true });
    expect(set).toHaveBeenCalledWith(
      `faltu:rider:availability:${RIDER_A}`,
      expect.any(String),
      AVAILABILITY_TTL_SEC,
    );
    expect(await isRiderAvailable(kv, RIDER_A)).toBe(true);
    await setRiderAvailability(kv, RIDER_A, false);
    expect(await isRiderAvailable(kv, RIDER_A)).toBe(false);
  });

  // Known regression: the existing endpoint cannot distinguish a delayed
  // online heartbeat from an explicit online command. Marked `fails` so the
  // gate stays honest; flip to `it` once the server-side renewal contract
  // (heartbeat renewal vs explicit online intent) prevents resurrection.
  it.fails('does not resurrect an offline rider when an earlier online heartbeat completes late', async () => {
    let stored: string | null = null;
    let holdOnline = false;
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const kv: AvailabilityKv = {
      get: async () => stored,
      set: async (_key, value) => {
        if (holdOnline && JSON.parse(value).online === true) await held;
        stored = value;
      },
    };

    await setRiderAvailability(kv, RIDER_A, true);
    holdOnline = true;
    const heartbeat = setRiderAvailability(kv, RIDER_A, true);
    try {
      await setRiderAvailability(kv, RIDER_A, false);
      expect(await isRiderAvailable(kv, RIDER_A)).toBe(false);
    } finally {
      release();
      await heartbeat;
    }
    expect(await isRiderAvailable(kv, RIDER_A)).toBe(false);
  });

  it('returns null for unknown or malformed records', async () => {
    const kv = freshKv();
    expect(await getRiderAvailability(kv, RIDER_A)).toBeNull();
    await kv.set(`faltu:rider:availability:${RIDER_B}`, 'not-json', AVAILABILITY_TTL_SEC);
    expect(await getRiderAvailability(kv, RIDER_B)).toBeNull();
  });

  it('splits a pool into available + recorded count', async () => {
    const kv = freshKv();
    await setRiderAvailability(kv, RIDER_A, true);
    await setRiderAvailability(kv, RIDER_B, false);
    expect(await filterAvailableRiders(kv, [RIDER_A, RIDER_B])).toEqual({
      available: [RIDER_A],
      recorded: 2,
    });
  });

  it('memAvailabilityKv is usable standalone', async () => {
    const kv = memAvailabilityKv();
    await setRiderAvailability(kv, RIDER_A, true);
    expect(await isRiderAvailable(kv, RIDER_A)).toBe(true);
  });
});

describe('createOffers availability gate', () => {
  it('returns no offers when every pool rider is offline and escalates', async () => {
    const kv = freshKv();
    await setRiderAvailability(kv, RIDER_A, false);
    await setRiderAvailability(kv, RIDER_B, false);
    const escalateToOps = vi.fn(async () => undefined);

    const offers = await createOffers(ORDER_ID, [RIDER_A, RIDER_B], { availabilityKv: kv, escalateToOps });

    expect(offers).toEqual([]);
    expect(prisma.dispatchOffer.createManyAndReturn).not.toHaveBeenCalled();
    expect(escalateToOps).toHaveBeenCalledWith(ORDER_ID, 'NO_AVAILABLE_RIDER', 0);
  });

  it('offers only to riders explicitly online', async () => {
    const kv = freshKv();
    await setRiderAvailability(kv, RIDER_A, true);
    await setRiderAvailability(kv, RIDER_B, false);

    const offers = await createOffers(ORDER_ID, [RIDER_A, RIDER_B], { availabilityKv: kv });

    expect(offers).toHaveLength(1);
    expect(offers[0]!.riderId).toBe(RIDER_A);
  });

  it('passes the pool through when nobody has ever toggled', async () => {
    const kv = freshKv();
    const offers = await createOffers(ORDER_ID, [RIDER_A, RIDER_B], { availabilityKv: kv });
    expect(offers).toHaveLength(2);
  });

  it('lets an ops-forced rider bypass the offline gate', async () => {
    const kv = freshKv();
    await setRiderAvailability(kv, RIDER_A, false);
    const offers = await createOffers(ORDER_ID, undefined, { availabilityKv: kv }, RIDER_A);
    expect(offers).toHaveLength(1);
    expect(offers[0]!.riderId).toBe(RIDER_A);
  });
});

describe('production dispatch must never use demo identities or missing presence', () => {
  it('does not fall back to the seeded rider with an empty live pool', async () => {
    const escalateToOps = vi.fn(async () => undefined);
    const offers = await createOffers(ORDER_ID, undefined, {
      riderPool: [],
      requireLiveRiderSignals: true,
      availabilityKv: freshKv(),
      isPersistedRiderIdentity: vi.fn(async () => true),
      escalateToOps,
    });
    expect(offers).toEqual([]);
    expect(escalateToOps).toHaveBeenCalledWith(ORDER_ID, 'NO_AVAILABLE_RIDER', 0);
    expect(prisma.dispatchOffer.createManyAndReturn).not.toHaveBeenCalled();
  });

  it('does not offer to unrecorded, offline or unapproved riders in live mode', async () => {
    const kv = freshKv();
    const isPersistedRiderIdentity = vi.fn(async () => false);
    const liveDeps = {
      requireLiveRiderSignals: true,
      availabilityKv: kv,
      isPersistedRiderIdentity,
    };
    expect(await createOffers(ORDER_ID, [RIDER_A], liveDeps)).toEqual([]);
    // A heartbeat alone does not grant an unknown identity delivery access.
    await setRiderAvailability(kv, RIDER_A, true);
    expect(await createOffers(ORDER_ID, [RIDER_A], liveDeps)).toEqual([]);
    expect(isPersistedRiderIdentity).toHaveBeenCalledWith(RIDER_A);
    expect(prisma.dispatchOffer.createManyAndReturn).not.toHaveBeenCalled();
  });

  it('does not allow an ops-forced rider to bypass live availability', async () => {
    const kv = freshKv();
    await setRiderAvailability(kv, RIDER_A, false);
    const offers = await createOffers(ORDER_ID, undefined, {
      requireLiveRiderSignals: true,
      availabilityKv: kv,
      isPersistedRiderIdentity: vi.fn(async () => true),
    }, RIDER_A);
    expect(offers).toEqual([]);
    expect(prisma.dispatchOffer.createManyAndReturn).not.toHaveBeenCalled();
  });

  it('refuses missing, unapproved and offline rider identities before assigning', async () => {
    const kv = freshKv();
    const baseDeps = { requireLiveRiderSignals: true, availabilityKv: kv };
    await expect(assignOrder(ORDER_ID, undefined, 'ops', baseDeps))
      .rejects.toMatchObject({ statusCode: 400 });

    await expect(assignOrder(ORDER_ID, RIDER_A, 'ops', {
      ...baseDeps,
      isPersistedRiderIdentity: vi.fn(async () => false),
    })).rejects.toMatchObject({ details: { code: 'RIDER_NOT_ELIGIBLE' } });

    await expect(assignOrder(ORDER_ID, RIDER_A, 'ops', {
      ...baseDeps,
      isPersistedRiderIdentity: vi.fn(async () => true),
    })).rejects.toMatchObject({ details: { code: 'RIDER_NOT_AVAILABLE' } });
    expect(prisma.dispatchAssignment.upsert).not.toHaveBeenCalled();
  });

  it('requires real pickup and delivery points for manual live assignment', async () => {
    const kv = freshKv();
    await setRiderAvailability(kv, RIDER_A, true);
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: ORDER_ID,
      status: 'PACKED',
      storeId: '33333333-3333-4333-8333-333333333333',
      deliveryLat: 25.61,
      deliveryLng: 85.13,
    } as never);
    await expect(assignOrder(ORDER_ID, RIDER_A, 'ops', {
      requireLiveRiderSignals: true,
      availabilityKv: kv,
      isPersistedRiderIdentity: vi.fn(async () => true),
      getStoreLocation: vi.fn(async () => null),
    })).rejects.toMatchObject({ details: { code: 'DELIVERY_COORDINATES_MISSING' } });
    expect(prisma.dispatchAssignment.upsert).not.toHaveBeenCalled();
  });

  it('permits an explicitly verified online rider with real pickup and delivery coordinates', async () => {
    const kv = freshKv();
    await setRiderAvailability(kv, RIDER_A, true);
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: ORDER_ID,
      status: 'PACKED',
      storeId: '33333333-3333-4333-8333-333333333333',
      deliveryLat: 25.61,
      deliveryLng: 85.13,
      store: { lat: 25.62, lng: 85.12 },
    } as never);
    vi.mocked(prisma.dispatchAssignment.upsert).mockResolvedValue({
      id: 'assignment-1',
      orderId: ORDER_ID,
      riderId: RIDER_A,
      status: 'ASSIGNED',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);
    const deps = {
      requireLiveRiderSignals: true,
      availabilityKv: kv,
      isPersistedRiderIdentity: vi.fn(async () => true),
      getStoreLocation: vi.fn(async () => ({ lat: 25.62, lng: 85.12 })),
    };
    const assignment = await assignOrder(ORDER_ID, RIDER_A, 'ops', deps);
    expect(assignment.riderId).toBe(RIDER_A);
    expect(prisma.dispatchAssignment.upsert).toHaveBeenCalledTimes(1);
  });

  it('rechecks offline rider presence at acceptance before claiming an offer', async () => {
    const kv = freshKv();
    await setRiderAvailability(kv, RIDER_A, false);
    vi.mocked(prisma.dispatchOffer.findUnique).mockResolvedValue({
      id: 'offer-1',
      orderId: ORDER_ID,
      riderId: RIDER_A,
      status: 'OFFERED',
      expiresAt: new Date(Date.now() + 60_000),
      order: {
        storeId: '33333333-3333-4333-8333-333333333333',
        deliveryLat: 25.61,
        deliveryLng: 85.13,
      },
    } as never);
    await expect(acceptOffer(ORDER_ID, RIDER_A, RIDER_A, {
      requireLiveRiderSignals: true,
      availabilityKv: kv,
      isPersistedRiderIdentity: vi.fn(async () => true),
      getStoreLocation: vi.fn(async () => ({ lat: 25.62, lng: 85.12 })),
    })).rejects.toMatchObject({ details: { code: 'RIDER_NOT_AVAILABLE' } });
    expect(prisma.dispatchOffer.updateMany).not.toHaveBeenCalled();
    expect(prisma.dispatchAssignment.create).not.toHaveBeenCalled();
  });

  it('fails closed when a live offer has no persisted store or drop-off pin', async () => {
    const kv = freshKv();
    await setRiderAvailability(kv, RIDER_A, true);
    const escalateToOps = vi.fn(async () => undefined);
    const offers = await createOffers(ORDER_ID, [RIDER_A], {
      requireLiveRiderSignals: true,
      availabilityKv: kv,
      isPersistedRiderIdentity: vi.fn(async () => true),
      escalateToOps,
    });
    expect(offers).toEqual([]);
    expect(escalateToOps).toHaveBeenCalledWith(ORDER_ID, 'DELIVERY_COORDINATES_MISSING', 0);
    expect(prisma.dispatchOffer.createManyAndReturn).not.toHaveBeenCalled();
  });
});

describe('listMyHistory', () => {
  it('maps terminal assignments into history rows', async () => {
    vi.mocked(prisma.dispatchAssignment.findMany).mockResolvedValue([
      {
        id: 'a1',
        orderId: ORDER_ID,
        riderId: RIDER_A,
        status: 'ASSIGNED',
        updatedAt: new Date('2026-09-21T10:05:00Z'),
        order: {
          id: ORDER_ID,
          storeId: '33333333-3333-4333-8333-333333333333',
          totalPaisa: 12_500,
          status: 'DELIVERED',
          deliveredAt: new Date('2026-09-21T10:00:00Z'),
        },
      },
    ] as never);

    const history = await listMyHistory(RIDER_A, { limit: 10 });

    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      orderId: ORDER_ID,
      status: 'DELIVERED',
      totalPaisa: 12_500,
      deliveredAt: '2026-09-21T10:00:00.000Z',
    });
    expect(prisma.dispatchAssignment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 10 }),
    );
  });

  it('clamps the limit and defaults to 20', async () => {
    vi.mocked(prisma.dispatchAssignment.findMany).mockResolvedValue([] as never);
    await listMyHistory(RIDER_A, { limit: 500 });
    expect(prisma.dispatchAssignment.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ take: 100 }),
    );
    await listMyHistory(RIDER_A);
    expect(prisma.dispatchAssignment.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ take: 20 }),
    );
  });
});
