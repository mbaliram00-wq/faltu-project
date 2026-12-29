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

interface TtlClock {
  now: number;
  store: Map<string, { value: string; expiresAt: number }>;
}

/** TTL-enforcing KV with the same atomic primitives production Redis uses. */
function ttlKv(shared: TtlClock = { now: 0, store: new Map() }): AvailabilityKv & {
  advance: (ms: number) => void;
  shared: TtlClock;
} {
  const read = (k: string): string | null => {
    const e = shared.store.get(k);
    if (!e) return null;
    if (e.expiresAt <= shared.now) {
      shared.store.delete(k);
      return null;
    }
    return e.value;
  };
  const write = (k: string, v: string, ttlSec: number) => {
    shared.store.set(k, { value: v, expiresAt: shared.now + ttlSec * 1000 });
  };
  return {
    shared,
    advance: (ms) => {
      shared.now += ms;
    },
    get: async (k) => read(k),
    set: async (k, v, ttlSec) => {
      write(k, v, ttlSec);
    },
    compareAndSet: async (k, expected, v, ttlSec) => {
      if (read(k) !== expected) return false;
      write(k, v, ttlSec);
      return true;
    },
    setNx: async (k, v, ttlSec) => {
      if (read(k) !== null) return false;
      write(k, v, ttlSec);
      return true;
    },
  };
}

const AVAIL_KEY_OF = (riderId: string) => `faltu:rider:availability:${riderId}`;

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

  // Regression guard (#399, #461): a renewal must be conditional, so a
  // heartbeat that read a pre-offline snapshot cannot write it back.
  it('does not resurrect an offline rider when an earlier online heartbeat completes late', async () => {
    const kv = ttlKv();
    await setRiderAvailability(kv, RIDER_A, true);
    const staleRaw = await kv.get(AVAIL_KEY_OF(RIDER_A));

    await setRiderAvailability(kv, RIDER_A, false);

    let served = false;
    const racing: AvailabilityKv = {
      ...kv,
      get: async (k) => {
        if (served) return kv.get(k);
        served = true;
        return staleRaw;
      },
    };
    const rec = await setRiderAvailability(racing, RIDER_A, true, { intent: 'heartbeat' });
    expect(rec.online).toBe(false);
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

describe('availability heartbeat renewal (conditional, TTL-enforcing KV)', () => {
  it('an explicit toggle replaces an unreadable record instead of wedging offline', async () => {
    const kv = ttlKv();
    await kv.set(AVAIL_KEY_OF(RIDER_A), '{not json', AVAILABILITY_TTL_SEC);
    const rec = await setRiderAvailability(kv, RIDER_A, true);
    expect(rec.online).toBe(true);
    expect(await isRiderAvailable(kv, RIDER_A)).toBe(true);
  });

  it('keeps presence alive beyond 300s with continuous heartbeats', async () => {
    const kv = ttlKv();
    await setRiderAvailability(kv, RIDER_A, true);
    // 25 simulated beats (15s test cadence) = 375s of continuous presence.
    for (let i = 0; i < 25; i++) {
      kv.advance(15_000);
      await setRiderAvailability(kv, RIDER_A, true, { intent: 'heartbeat' });
    }
    kv.advance(299_000);
    expect(await isRiderAvailable(kv, RIDER_A)).toBe(true);
    kv.advance(2_000);
    expect(await isRiderAvailable(kv, RIDER_A)).toBe(false);
  });

  it('expired presence stays offline; a heartbeat cannot resurrect it', async () => {
    const kv = ttlKv();
    await setRiderAvailability(kv, RIDER_A, true);
    kv.advance(301_000);
    expect(await isRiderAvailable(kv, RIDER_A)).toBe(false);
    expect(await filterAvailableRiders(kv, [RIDER_A])).toEqual({ available: [], recorded: 0 });

    const rec = await setRiderAvailability(kv, RIDER_A, true, { intent: 'heartbeat' });
    expect(rec.online).toBe(false);
    expect(await isRiderAvailable(kv, RIDER_A)).toBe(false);

    // A fresh explicit toggle is a new intent and may start presence again.
    await setRiderAvailability(kv, RIDER_A, true);
    expect(await isRiderAvailable(kv, RIDER_A)).toBe(true);
  });

  it('an offline arriving between read and renewal wins the CAS race', async () => {
    const kv = ttlKv();
    await setRiderAvailability(kv, RIDER_A, true);
    const cas = kv.compareAndSet!;
    let fired = false;
    kv.compareAndSet = async (k, expected, value, ttl) => {
      if (!fired) {
        fired = true;
        await setRiderAvailability(kv, RIDER_A, false);
      }
      return cas(k, expected, value, ttl);
    };
    const rec = await setRiderAvailability(kv, RIDER_A, true, { intent: 'heartbeat' });
    expect(rec.online).toBe(false);
    expect(await isRiderAvailable(kv, RIDER_A)).toBe(false);
  });

  it('an explicit toggle that started while online cannot undo a newer offline', async () => {
    const kv = ttlKv();
    await setRiderAvailability(kv, RIDER_A, true);
    const cas = kv.compareAndSet!;
    let fired = false;
    kv.compareAndSet = async (k, expected, value, ttl) => {
      if (!fired) {
        fired = true;
        // A different live session acknowledges offline after this request read.
        await setRiderAvailability(kv, RIDER_A, false);
      }
      return cas(k, expected, value, ttl);
    };
    const rec = await setRiderAvailability(kv, RIDER_A, true);
    expect(rec.online).toBe(false);
    expect(await isRiderAvailable(kv, RIDER_A)).toBe(false);
  });

  it('an absent-start toggle that loses setNx to a newer offline returns offline', async () => {
    const kv = ttlKv();
    const setNx = kv.setNx!;
    let fired = false;
    kv.setNx = async (k, v, ttl) => {
      if (!fired) {
        fired = true;
        await setRiderAvailability(kv, RIDER_A, false);
      }
      return setNx(k, v, ttl);
    };
    const rec = await setRiderAvailability(kv, RIDER_A, true);
    expect(rec.online).toBe(false);
    expect(await isRiderAvailable(kv, RIDER_A)).toBe(false);
    expect(await getRiderAvailability(kv, RIDER_A)).toMatchObject({ online: false });
  });

  it('an offline-start toggle cannot overwrite a newer offline record', async () => {
    const kv = ttlKv();
    await setRiderAvailability(kv, RIDER_A, false, { fence: 'session-1' });
    const cas = kv.compareAndSet!;
    let fired = false;
    kv.compareAndSet = async (k, expected, value, ttl) => {
      if (!fired) {
        fired = true;
        await setRiderAvailability(kv, RIDER_A, false, { fence: 'session-2' });
      }
      return cas(k, expected, value, ttl);
    };
    const rec = await setRiderAvailability(kv, RIDER_A, true, { fence: 'session-1' });
    expect(rec.online).toBe(false);
    expect(await isRiderAvailable(kv, RIDER_A)).toBe(false);
    const stored = JSON.parse((await kv.get(AVAIL_KEY_OF(RIDER_A)))!) as { sid?: string };
    expect(stored.sid).toBe('session-2');
  });

  it('an online-start toggle does not recreate presence that expired mid-flight', async () => {
    const kv = ttlKv();
    await setRiderAvailability(kv, RIDER_A, true);
    const cas = kv.compareAndSet!;
    let fired = false;
    kv.compareAndSet = async (k, expected, value, ttl) => {
      if (!fired) {
        fired = true;
        kv.advance(AVAILABILITY_TTL_SEC * 1000 + 1);
      }
      return cas(k, expected, value, ttl);
    };
    const rec = await setRiderAvailability(kv, RIDER_A, true);
    expect(rec).toEqual({ riderId: RIDER_A, online: false, updatedAt: '' });
    expect(await getRiderAvailability(kv, RIDER_A)).toBeNull();
  });

  it('an explicit toggle cannot blind-replace a corrupt record changed mid-flight', async () => {
    const kv = ttlKv();
    await kv.set(AVAIL_KEY_OF(RIDER_A), '{not json', AVAILABILITY_TTL_SEC);
    const cas = kv.compareAndSet!;
    let fired = false;
    kv.compareAndSet = async (k, expected, value, ttl) => {
      if (!fired) {
        fired = true;
        await setRiderAvailability(kv, RIDER_A, false);
      }
      return cas(k, expected, value, ttl);
    };
    const rec = await setRiderAvailability(kv, RIDER_A, true);
    expect(rec.online).toBe(false);
    expect(await isRiderAvailable(kv, RIDER_A)).toBe(false);
    expect(await getRiderAvailability(kv, RIDER_A)).toMatchObject({ online: false });
  });

  it('an explicit toggle flips an unchanged offline record online via CAS', async () => {
    const kv = ttlKv();
    await setRiderAvailability(kv, RIDER_A, false, { fence: 'session-1' });
    const initialRaw = await kv.get(AVAIL_KEY_OF(RIDER_A));
    const cas = vi.spyOn(kv, 'compareAndSet');
    const rec = await setRiderAvailability(kv, RIDER_A, true, { fence: 'session-2' });
    expect(rec.online).toBe(true);
    expect(cas).toHaveBeenCalledWith(
      AVAIL_KEY_OF(RIDER_A),
      initialRaw,
      expect.any(String),
      AVAILABILITY_TTL_SEC,
    );
    expect(await isRiderAvailable(kv, RIDER_A)).toBe(true);
    const stored = JSON.parse((await kv.get(AVAIL_KEY_OF(RIDER_A)))!) as { sid?: string };
    expect(stored.sid).toBe('session-2');
  });

  it('two API instances converge; a late heartbeat cannot revive offline', async () => {
    const clock: TtlClock = { now: 0, store: new Map() };
    const apiA = ttlKv(clock);
    const apiB = ttlKv(clock);
    await setRiderAvailability(apiA, RIDER_A, true);
    const staleRaw = await apiB.get(AVAIL_KEY_OF(RIDER_A));

    clock.now += 15_000;
    await setRiderAvailability(apiB, RIDER_A, true, { intent: 'heartbeat' });
    expect(await isRiderAvailable(apiA, RIDER_A)).toBe(true);

    await setRiderAvailability(apiA, RIDER_A, false);
    const racing: AvailabilityKv = {
      ...apiB,
      get: async (k) => (await apiB.get(k)) ?? staleRaw,
    };
    await setRiderAvailability(racing, RIDER_A, true, { intent: 'heartbeat' });
    expect(await isRiderAvailable(apiB, RIDER_A)).toBe(false);
  });

  it('a rotated or second session renews live presence but cannot revive offline', async () => {
    const kv = ttlKv();
    await setRiderAvailability(kv, RIDER_A, true, { fence: 'session-1' });
    kv.advance(15_000);
    const renewed = await setRiderAvailability(kv, RIDER_A, true, {
      intent: 'heartbeat',
      fence: 'session-2',
    });
    expect(renewed.online).toBe(true);
    expect((JSON.parse((await kv.get(AVAIL_KEY_OF(RIDER_A)))!) as { sid?: string }).sid).toBe('session-2');

    await setRiderAvailability(kv, RIDER_A, false, { fence: 'session-1' });
    const revived = await setRiderAvailability(kv, RIDER_A, true, {
      intent: 'heartbeat',
      fence: 'session-2',
    });
    expect(revived.online).toBe(false);
    expect(await isRiderAvailable(kv, RIDER_A)).toBe(false);
  });

  it('an explicit toggle from a new session claims presence; renewal stays rider-level', async () => {
    const kv = ttlKv();
    await setRiderAvailability(kv, RIDER_A, true, { fence: 'session-1' });
    await setRiderAvailability(kv, RIDER_A, true, { fence: 'session-2' });
    const owned = JSON.parse((await kv.get(AVAIL_KEY_OF(RIDER_A)))!) as { sid?: string };
    expect(owned.sid).toBe('session-2');

    // An older live session may renew the rider's presence: the rider is
    // online on their own account, and renewal cannot create/revive it.
    const before = await kv.get(AVAIL_KEY_OF(RIDER_A));
    const stale = await setRiderAvailability(kv, RIDER_A, true, {
      intent: 'heartbeat',
      fence: 'session-1',
    });
    expect(stale.online).toBe(true);
    expect(await kv.get(AVAIL_KEY_OF(RIDER_A))).not.toBe(before);

    // Continuous renewals from the claiming session keep presence past the TTL.
    for (let i = 0; i < 25; i++) {
      kv.advance(15_000);
      await setRiderAvailability(kv, RIDER_A, true, { intent: 'heartbeat', fence: 'session-2' });
    }
    kv.advance(299_000);
    expect(await isRiderAvailable(kv, RIDER_A)).toBe(true);
  });

  it('KV outage fails closed: no renewal, no offers, no assignment', async () => {
    const down = (): never => {
      throw new Error('redis down');
    };
    const outage: AvailabilityKv = {
      get: async () => down(),
      set: async () => down(),
      compareAndSet: async () => down(),
      setNx: async () => down(),
    };
    const escalateToOps = vi.fn(async () => undefined);

    await expect(
      setRiderAvailability(outage, RIDER_A, true, { intent: 'heartbeat' }),
    ).rejects.toThrow(/redis down/);
    await expect(
      createOffers(ORDER_ID, [RIDER_A], {
        availabilityKv: outage,
        requireLiveRiderSignals: true,
        escalateToOps,
      }),
    ).rejects.toThrow(/redis down/);
    await expect(
      assignOrder(ORDER_ID, RIDER_A, 'ops', {
        availabilityKv: outage,
        requireLiveRiderSignals: true,
        isPersistedRiderIdentity: vi.fn(async () => true),
      }),
    ).rejects.toThrow(/redis down/);

    expect(prisma.dispatchOffer.createManyAndReturn).not.toHaveBeenCalled();
    expect(prisma.dispatchAssignment.create).not.toHaveBeenCalled();
    expect(escalateToOps).not.toHaveBeenCalled();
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
    expect(prisma.dispatchAssignment.create).not.toHaveBeenCalled();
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
    expect(prisma.dispatchAssignment.create).not.toHaveBeenCalled();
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
    vi.mocked(prisma.dispatchAssignment.create).mockResolvedValue({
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
    const assignment = await assignOrder(ORDER_ID, RIDER_A, 'ops', { ...deps, commitAssignment: assignmentFixture(prisma) });
    expect(assignment.riderId).toBe(RIDER_A);
    expect(prisma.dispatchAssignment.create).toHaveBeenCalledTimes(1);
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
