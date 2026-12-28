import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  listCities,
  getCity,
  defaultCitySlugs,
  listFlags,
  getFlag,
  isFlagEnabled,
  updateFlag,
  evaluateFlag,
  resetFlagCache,
  FLAG_INVALIDATE_CHANNEL,
  updateCity,
  listPromos,
  getPromo,
  resolvePromo,
  updatePromo,
  checkServiceability,
  STORE_GEO_INDEX_DIRTY_KEY,
  rebuildServiceabilityIndex,
  setStoreGeo,
  storeGeoOf,
  isOpenAt,
  defaultFlagKeys,
  REDIS_FLAGS_KEY,
} from './service.js';
import { haversineKm } from '@faltu/utils/geo';
import { geoIndexStoreCoverages, findCoveredStoreIds, memStoreGeoKv } from './store-geo.js';
import type { CityConfigKv } from './types.js';
import type { ConfigServiceDeps } from './service.js';

describe('city config', () => {
  it('Stage 70: listFlags enabled filter', async () => {
    const on = await listFlags({}, { enabled: true });
    expect(on.length).toBeGreaterThan(0);
    expect(on.every((f) => f.enabled)).toBe(true);
  });

  it('Stage 72: listFlags q filter', async () => {
    const hit = await listFlags({}, { q: 'reorder' });
    expect(hit.some((f) => f.key === 'reorder')).toBe(true);
    const miss = await listFlags({}, { q: 'zzzz-no-flag' });
    expect(miss).toHaveLength(0);
  });

  it('lists built-in cities', async () => {
    const cities = await listCities();
    expect(cities.length).toBeGreaterThanOrEqual(2);
    expect(defaultCitySlugs()).toContain('gurgaon');
    expect(cities[0]?.deliveryFeePaisa).toBeGreaterThan(0);
  });

  it('Stage 67: listCities q filters slug/name', async () => {
    const hit = await listCities({}, { q: 'gurg' });
    expect(hit.some((c) => c.slug === 'gurgaon')).toBe(true);
    const miss = await listCities({}, { q: 'zzzz-nope' });
    expect(miss).toHaveLength(0);
  });

  it('Stage 77: listCities limit', async () => {
    const one = await listCities({}, { limit: 1 });
    expect(one).toHaveLength(1);
  });

  it('getCity gurgaon', async () => {
    const c = await getCity('gurgaon');
    expect(c.slug).toBe('gurgaon');
    expect(c.slaMinutes).toBe(10);
    expect(c.defaultStoreId).toBeTruthy();
    expect(c.radiusKm).toBeGreaterThan(0);
    expect(c.lat).toBeCloseTo(28.4595, 3);
  });

  it('getCity 404 unknown', async () => {
    await expect(getCity('nowhere')).rejects.toMatchObject({ statusCode: 404 });
  });

  it('merges Redis overlay', async () => {
    const kv: CityConfigKv = {
      async get(key) {
        if (key === 'faltu:city:gurgaon') {
          return JSON.stringify({ deliveryFeePaisa: 1, slaMinutes: 8 });
        }
        return null;
      },
    };
    const c = await getCity('gurgaon', { kv });
    expect(c.deliveryFeePaisa).toBe(1);
    expect(c.slaMinutes).toBe(8);
    expect(c.name).toBe('Gurgaon');
  });

  it('updateCity writes overlay and returns merged city', async () => {
    const written = new Map<string, string>();
    const kv: CityConfigKv = {
      async get(key) {
        return written.get(key) ?? null;
      },
      async set(key, value) {
        written.set(key, value);
      },
    };
    const c = await updateCity('gurgaon', { deliveryFeePaisa: 3499, slaMinutes: 14 }, { kv });
    expect(c.deliveryFeePaisa).toBe(3499);
    expect(c.slaMinutes).toBe(14);
    const overlay = JSON.parse(written.get('faltu:city:gurgaon')!) as Record<string, unknown>;
    expect(overlay).toMatchObject({ deliveryFeePaisa: 3499, slaMinutes: 14 });
    const again = await updateCity('gurgaon', { openLocal: '06:00' }, { kv });
    expect(again.deliveryFeePaisa).toBe(3499);
    expect(again.openLocal).toBe('06:00');
  });

  it('keeps immutable city identity, coordinates and timezone out of Redis overlays', async () => {
    const original = await getCity('gurgaon');
    const city = await getCity('gurgaon', {
      kv: {
        get: async () => JSON.stringify({
          deliveryFeePaisa: 3999,
          slug: 'fake-city',
          name: 'Fake',
          lat: 0,
          lng: 0,
          defaultStoreId: 'attacker-outlet',
          currency: 'USD',
          timezone: 'UTC',
        }),
      },
    });
    expect(city.deliveryFeePaisa).toBe(3999);
    for (const key of ['slug', 'name', 'lat', 'lng', 'defaultStoreId', 'currency', 'timezone'] as const) {
      expect(city[key]).toEqual(original[key]);
    }
  });

  it('ignores corrupted persisted city overlays and rejects invalid internal writes', async () => {
    const original = await getCity('gurgaon');
    const invalidOverlay = { deliveryFeePaisa: '0', radiusKm: Infinity };
    const kv: CityConfigKv = {
      get: async () => JSON.stringify(invalidOverlay),
      set: vi.fn(async () => {}),
    };
    const read = await getCity('gurgaon', { kv });
    expect(read.deliveryFeePaisa).toBe(original.deliveryFeePaisa);
    await expect(updateCity('gurgaon', { deliveryFeePaisa: 1.5 }, { kv }))
      .rejects.toMatchObject({ statusCode: 400 });
    expect(kv.set).not.toHaveBeenCalled();

    const valid = await updateCity('gurgaon', { slaMinutes: 14 }, { kv });
    // The corrupt cached fee cannot be carried into a new overlay.
    expect(valid.deliveryFeePaisa).toBe(original.deliveryFeePaisa);
    expect(kv.set).toHaveBeenCalledWith('faltu:city:gurgaon', JSON.stringify({ slaMinutes: 14 }));
  });

  it('updateCity 404 unknown / 409 without set', async () => {
    await expect(
      updateCity('nowhere', { slaMinutes: 20 }, { kv: { get: async () => null } }),
    ).rejects.toMatchObject({ statusCode: 404 });
    await expect(updateCity('gurgaon', { slaMinutes: 20 })).rejects.toMatchObject({
      statusCode: 409,
    });
  });
});

describe('feature flags', () => {
  it('lists built-in flags', async () => {
    const flags = await listFlags();
    expect(flags.length).toBeGreaterThanOrEqual(3);
    expect(defaultFlagKeys()).toContain('reorder');
    expect(flags.every((f) => typeof f.enabled === 'boolean')).toBe(true);
  });

  it('getFlag reorder', async () => {
    const f = await getFlag('reorder');
    expect(f.key).toBe('reorder');
    expect(f.enabled).toBe(true);
    expect(f.killSwitch).toBe(false);
  });

  it('getFlag 404 unknown', async () => {
    await expect(getFlag('nope')).rejects.toMatchObject({ statusCode: 404 });
  });

  it('merges Redis boolean overlay', async () => {
    const kv: CityConfigKv = {
      async get(key) {
        if (key === REDIS_FLAGS_KEY) {
          return JSON.stringify({ reorder: false, auto_dispatch: { enabled: false } });
        }
        return null;
      },
    };
    const reorder = await getFlag('reorder', { kv });
    expect(reorder.enabled).toBe(false);
    const auto = await getFlag('auto_dispatch', { kv });
    expect(auto.enabled).toBe(false);
    expect(await isFlagEnabled('reorder', { kv })).toBe(false);
    expect(await isFlagEnabled('add_items_after_checkout', { kv })).toBe(false);
  });

  it('killSwitch forces enabled false', async () => {
    const kv: CityConfigKv = {
      async get(key) {
        if (key === REDIS_FLAGS_KEY) {
          return JSON.stringify({
            reorder: { enabled: true, killSwitch: true },
          });
        }
        return null;
      },
    };
    const f = await getFlag('reorder', { kv });
    expect(f.killSwitch).toBe(true);
    expect(f.enabled).toBe(false);
  });

  it('fail-open on bad Redis JSON', async () => {
    const kv: CityConfigKv = {
      async get() {
        return 'not-json{';
      },
    };
    const f = await getFlag('reorder', { kv });
    expect(f.enabled).toBe(true);
  });

  it('updateFlag writes overlay and returns effective flag', async () => {
    const store = new Map<string, string>();
    const kv: CityConfigKv = {
      async get(key) {
        return store.get(key) ?? null;
      },
      async set(key, value) {
        store.set(key, value);
      },
    };
    const f = await updateFlag('reorder', { enabled: false }, { kv });
    expect(f.enabled).toBe(false);
    expect(store.get(REDIS_FLAGS_KEY)).toContain('reorder');
    const again = await getFlag('reorder', { kv });
    expect(again.enabled).toBe(false);
  });

  it('updateFlag publishes invalidation on the pub channel', async () => {
    const store = new Map<string, string>();
    const kv: CityConfigKv = {
      async get(key) {
        return store.get(key) ?? null;
      },
      async set(key, value) {
        store.set(key, value);
      },
    };
    const published: { channel: string; message: string }[] = [];
    const pub = {
      async publish(channel: string, message: string) {
        published.push({ channel, message });
      },
    };
    await updateFlag('reorder', { enabled: false }, { kv, pub });
    expect(published).toHaveLength(1);
    expect(published[0]?.channel).toBe(FLAG_INVALIDATE_CHANNEL);
    expect(JSON.parse(published[0]?.message ?? '{}')).toEqual({ key: 'reorder' });
    // no pub → write still succeeds
    await expect(updateFlag('reorder', { enabled: true }, { kv })).resolves.toMatchObject({
      enabled: true,
    });
  });

  it('updateFlag killSwitch forces off', async () => {
    const store = new Map<string, string>();
    const kv: CityConfigKv = {
      async get(key) {
        return store.get(key) ?? null;
      },
      async set(key, value) {
        store.set(key, value);
      },
    };
    const f = await updateFlag('auto_dispatch', { enabled: true, killSwitch: true }, { kv });
    expect(f.killSwitch).toBe(true);
    expect(f.enabled).toBe(false);
  });

  it('updateFlag 404 unknown / 409 without set', async () => {
    await expect(updateFlag('nope', { enabled: false })).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(
      updateFlag('reorder', { enabled: false }, {
        kv: { async get() { return null; } },
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'FLAGS_NOT_WRITABLE' },
    });
  });
});

describe('flag rollout & targeting (evaluateFlag)', () => {
  const base = {
    key: 'reorder',
    description: 'x',
    enabled: true,
    killSwitch: false,
  };

  it('killSwitch wins over everything', () => {
    expect(evaluateFlag({ ...base, killSwitch: true, afterDate: '2000-01-01' }, { userId: 'u' })).toBe(false);
  });

  it('afterDate auto-enables', () => {
    expect(evaluateFlag({ ...base, enabled: false, afterDate: '2000-01-01' })).toBe(true);
    expect(evaluateFlag({ ...base, enabled: false, afterDate: '2999-01-01' })).toBe(false);
  });

  it('allowlists bypass rollout', () => {
    expect(evaluateFlag({ ...base, rolloutPercentage: 0, userIds: ['u1'] }, { userId: 'u1' })).toBe(true);
    expect(evaluateFlag({ ...base, rolloutPercentage: 0, userIds: ['u1'] }, { userId: 'u2' })).toBe(false);
  });

  it('cohort match bypasses rollout', () => {
    expect(evaluateFlag({ ...base, rolloutPercentage: 0, cohorts: ['beta'] }, { cohorts: ['beta'] })).toBe(true);
    expect(evaluateFlag({ ...base, rolloutPercentage: 0, cohorts: ['beta'] }, { cohorts: ['gamma'] })).toBe(false);
  });

  it('device match bypasses rollout', () => {
    expect(evaluateFlag({ ...base, rolloutPercentage: 0, devices: ['ios'] }, { device: 'ios' })).toBe(true);
    expect(evaluateFlag({ ...base, rolloutPercentage: 0, devices: ['ios'] }, { device: 'android' })).toBe(false);
    expect(evaluateFlag({ ...base, rolloutPercentage: 0, devices: ['ios'] })).toBe(false);
  });

  it('geo area match bypasses rollout', () => {
    const flag = {
      ...base,
      rolloutPercentage: 0,
      geoAreas: [{ lat: 28.4595, lng: 77.0266, radiusKm: 3 }],
    };
    expect(evaluateFlag(flag, { geo: { lat: 28.47, lng: 77.04 } })).toBe(true);
    expect(evaluateFlag(flag, { geo: { lat: 19.076, lng: 72.8777 } })).toBe(false);
    expect(evaluateFlag(flag)).toBe(false);
  });

  it('percentage rollout buckets deterministically per user', () => {
    const flag = { ...base, rolloutPercentage: 50 };
    const first = evaluateFlag(flag, { userId: 'u-1' });
    expect(evaluateFlag(flag, { userId: 'u-1' })).toBe(first); // stable
    const seen = new Set<boolean>();
    for (let i = 0; i < 40; i++) seen.add(evaluateFlag(flag, { userId: `u-${i}` }));
    expect(seen.has(true) && seen.has(false)).toBe(true); // both buckets populated
  });

  it('no userId with partial rollout → false', () => {
    expect(evaluateFlag({ ...base, rolloutPercentage: 50 })).toBe(false);
    expect(evaluateFlag({ ...base, rolloutPercentage: 100 })).toBe(true);
  });
});

describe('flag Postgres source-of-truth', () => {
  let kv: CityConfigKv;
  let findMany: ReturnType<typeof vi.fn>;
  let upsert: ReturnType<typeof vi.fn>;

  function dbRow(over: Record<string, unknown> = {}) {
    return {
      key: 'reorder',
      enabled: true,
      killSwitch: false,
      rolloutPercentage: 100,
      userIds: [] as string[],
      cohorts: [] as string[],
      afterDate: null,
      ...over,
    };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    resetFlagCache();
    const store = new Map<string, string>();
    kv = {
      async get(key) {
        return store.get(key) ?? null;
      },
      async set(key, value) {
        store.set(key, value);
      },
    };
    findMany = vi.fn();
    upsert = vi.fn().mockResolvedValue({});
  });

  it('merges DB rows under defaults; Redis overlay still wins', async () => {
    findMany.mockResolvedValue([dbRow({ enabled: false })]);
    const deps = { kv, prisma: { featureFlag: { findMany, upsert } } } as unknown as ConfigServiceDeps;
    expect((await getFlag('reorder', deps)).enabled).toBe(false);

    const depsRedis = {
      kv: {
        async get(key: string) {
          if (key === REDIS_FLAGS_KEY) return JSON.stringify({ reorder: true });
          return null;
        },
      } as CityConfigKv,
      prisma: { featureFlag: { findMany, upsert } },
    } as unknown as ConfigServiceDeps;
    expect((await getFlag('reorder', depsRedis)).enabled).toBe(true);
  });

  it('rolloutPercentage from DB evaluated per-user', async () => {
    findMany.mockResolvedValue([dbRow({ rolloutPercentage: 0 })]);
    const deps = { kv, prisma: { featureFlag: { findMany, upsert } } } as unknown as ConfigServiceDeps;
    expect(await isFlagEnabled('reorder', deps, { userId: 'u-1' })).toBe(false);
    expect(await isFlagEnabled('reorder', deps, { userId: 'u-1' })).toBe(false);
  });

  it('runtime evaluation uses the persisted DB kill switch when Redis has no override', async () => {
    findMany.mockResolvedValue([dbRow({ enabled: true, killSwitch: true })]);
    const deps = { kv, prisma: { featureFlag: { findMany, upsert } } } as unknown as ConfigServiceDeps;
    expect(await isFlagEnabled('reorder', deps)).toBe(false);
  });

  it('runtime evaluation preserves Redis override precedence over the DB row', async () => {
    findMany.mockResolvedValue([dbRow({ enabled: false, killSwitch: false })]);
    const redisOverride: CityConfigKv = {
      async get(key) {
        return key === REDIS_FLAGS_KEY ? JSON.stringify({ reorder: true }) : null;
      },
    };
    const deps = { kv: redisOverride, prisma: { featureFlag: { findMany, upsert } } } as unknown as ConfigServiceDeps;
    expect(await isFlagEnabled('reorder', deps)).toBe(true);
  });

  it('DB read failure falls back to the code default; add-items remains off', async () => {
    findMany.mockRejectedValue(new Error('database unavailable'));
    const deps = { kv, prisma: { featureFlag: { findMany, upsert } } } as unknown as ConfigServiceDeps;
    expect(await isFlagEnabled('reorder', deps)).toBe(true);
    expect(await isFlagEnabled('add_items_after_checkout', deps)).toBe(false);
  });

  it('DB rows cached for 60s — single findMany across calls', async () => {
    findMany.mockResolvedValue([dbRow()]);
    const deps = { kv, prisma: { featureFlag: { findMany, upsert } } } as unknown as ConfigServiceDeps;
    await getFlag('reorder', deps);
    await getFlag('reorder', deps);
    expect(findMany).toHaveBeenCalledTimes(1);
  });

  it('updateFlag upserts Postgres row + writes Redis + invalidates cache', async () => {
    findMany.mockResolvedValue([]);
    const deps = { kv, prisma: { featureFlag: { findMany, upsert } } } as unknown as ConfigServiceDeps;
    await updateFlag('reorder', { enabled: false, rolloutPercentage: 25, userIds: ['a'] }, deps);
    expect(upsert).toHaveBeenCalledTimes(1);
    const [args] = upsert.mock.calls[0]!;
    expect(args.where).toEqual({ key: 'reorder' });
    expect(args.create).toMatchObject({ enabled: false, rolloutPercentage: 25, userIds: ['a'] });
    // cache invalidated → next read re-fetches with the new row
    findMany.mockResolvedValue([dbRow({ enabled: false, rolloutPercentage: 25, userIds: ['a'] })]);
    const f = await getFlag('reorder', deps);
    expect(f.enabled).toBe(false);
    expect(f.rolloutPercentage).toBe(25);
  });
});

describe('promos', () => {
  it('lists enabled promos including FREEDEL', async () => {
    const promos = await listPromos();
    expect(promos.some((p) => p.code === 'FREEDEL')).toBe(true);
    expect(promos.every((p) => p.enabled)).toBe(true);
  });

  it('Stage 73: listPromos q filter', async () => {
    const hit = await listPromos({}, { q: 'free' });
    expect(hit.some((p) => p.code === 'FREEDEL')).toBe(true);
    const miss = await listPromos({}, { q: 'zzzz-no-promo' });
    expect(miss).toHaveLength(0);
  });

  it('Stage 78: listPromos kind filter', async () => {
    const free = await listPromos({}, { kind: 'free_delivery' });
    expect(free.length).toBeGreaterThan(0);
    expect(free.every((p) => p.kind === 'free_delivery')).toBe(true);
  });

  it('Stage 66: includeDisabled returns disabled too', async () => {
    const store = new Map<string, string>();
    store.set(
      'faltu:promos',
      JSON.stringify({ FREEDEL: { enabled: false } }),
    );
    const kv: CityConfigKv = {
      async get(k) {
        return store.get(k) ?? null;
      },
      async set(k, v) {
        store.set(k, v);
      },
    };
    const enabledOnly = await listPromos({ kv });
    expect(enabledOnly.some((p) => p.code === 'FREEDEL')).toBe(false);
    const all = await listPromos({ kv }, { includeDisabled: true });
    expect(all.some((p) => p.code === 'FREEDEL' && p.enabled === false)).toBe(true);
  });

  it('getPromo FREEDEL', async () => {
    const p = await getPromo('freedel');
    expect(p.code).toBe('FREEDEL');
    expect(p.kind).toBe('free_delivery');
  });

  it('resolvePromo SAVE50 needs min subtotal', async () => {
    await expect(resolvePromo('SAVE50', 1000)).rejects.toMatchObject({
      details: { code: 'PROMO_MIN_SUBTOTAL' },
    });
    const ok = await resolvePromo('SAVE50', 15_000);
    expect(ok.discountPaisa).toBe(5_000);
    expect(ok.freeDelivery).toBe(false);
  });

  it('resolvePromo FREEDEL', async () => {
    const r = await resolvePromo('FREEDEL', 0);
    expect(r.freeDelivery).toBe(true);
    expect(r.discountPaisa).toBe(0);
  });

  it('resolvePromo PCT10 percent of subtotal', async () => {
    const r = await resolvePromo('PCT10', 10_000);
    expect(r.kind).toBe('percent_discount');
    expect(r.discountPercent).toBe(10);
    expect(r.discountPaisa).toBe(1_000);
  });

  it('updatePromo writes overlay', async () => {
    const store = new Map<string, string>();
    const kv: CityConfigKv = {
      async get(key) {
        return store.get(key) ?? null;
      },
      async set(key, value) {
        store.set(key, value);
      },
    };
    const p = await updatePromo('PCT10', { discountPercent: 15 }, { kv });
    expect(p.discountPercent).toBe(15);
    const again = await getPromo('PCT10', { kv });
    expect(again.discountPercent).toBe(15);
  });
});

describe('serviceability', () => {
  it('haversine near zero for same point', () => {
    expect(haversineKm({ lat: 28.46, lng: 77.03 }, { lat: 28.46, lng: 77.03 })).toBeLessThan(0.01);
  });

  it('isOpenAt daytime window', () => {
    // 2026-07-25 12:00 UTC = 17:30 IST
    const noonUtc = new Date('2026-07-25T12:00:00.000Z');
    expect(isOpenAt('07:00', '23:30', noonUtc, 'Asia/Kolkata')).toBe(true);
    // 2026-07-25 00:00 UTC = 05:30 IST — before open
    const early = new Date('2026-07-25T00:00:00.000Z');
    expect(isOpenAt('07:00', '23:30', early, 'Asia/Kolkata')).toBe(false);
  });

  it('keeps city intake closed when hours, clock or timezone are invalid', () => {
    const now = new Date('2026-07-25T12:00:00.000Z');
    for (const [open, close] of [
      ['24:00', '23:00'],
      ['7:00', '23:00'],
      ['', '23:00'],
      ['07:00', '99:00'],
      ['07:00', ''],
    ] as [string, string][]) {
      expect(isOpenAt(open, close, now, 'Asia/Kolkata')).toBe(false);
    }
    expect(isOpenAt('07:00', '23:00', now, 'Invalid/Timezone')).toBe(false);
    expect(isOpenAt('07:00', '23:00', now, '')).toBe(false);
    expect(isOpenAt('07:00', '23:00', now, undefined as unknown as string)).toBe(false);
    expect(isOpenAt('07:00', '23:00', new Date(NaN), 'Asia/Kolkata')).toBe(false);
    expect(isOpenAt('00:00', '00:00', now, 'Asia/Kolkata')).toBe(true);
    expect(isOpenAt('22:00', '06:00', new Date('2026-07-25T20:00:00.000Z'), 'Asia/Kolkata')).toBe(true);
  });

  it('serviceable near Gurgaon store during open hours', async () => {
    const noonUtc = new Date('2026-07-25T12:00:00.000Z');
    const r = await checkServiceability({
      lat: 28.46,
      lng: 77.03,
      now: noonUtc,
    });
    expect(r.serviceable).toBe(true);
    expect(r.best?.citySlug).toBe('gurgaon');
    expect(r.best?.distanceKm).toBeLessThan(1);
    expect(r.best?.etaMinutes).toBe(10);
  });

  it('not serviceable far away', async () => {
    const noonUtc = new Date('2026-07-25T12:00:00.000Z');
    const r = await checkServiceability({
      lat: 19.076, // Mumbai
      lng: 72.8777,
      now: noonUtc,
    });
    expect(r.serviceable).toBe(false);
    expect(r.best).toBeNull();
    expect(r.hits.every((h) => !h.serviceable)).toBe(true);
  });

  it('closed hours makes in-range unserviceable', async () => {
    // 00:00 UTC = 05:30 IST
    const early = new Date('2026-07-25T00:00:00.000Z');
    const r = await checkServiceability({
      lat: 28.46,
      lng: 77.03,
      citySlug: 'gurgaon',
      now: early,
    });
    expect(r.hits[0]?.openNow).toBe(false);
    expect(r.serviceable).toBe(false);
  });

  it('rejects bad coords', async () => {
    await expect(checkServiceability({ lat: 999, lng: 0 })).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it('geoKv index path resolves the same Gurgaon hit', async () => {
    const noonUtc = new Date('2026-07-25T12:00:00.000Z');
    const kv = memStoreGeoKv();
    await geoIndexStoreCoverages(
      [{ storeId: '22222222-2222-4222-8222-222222222222', lat: 28.4595, lng: 77.0266, radiusKm: 3 }],
      kv,
    );
    const r = await checkServiceability({ lat: 28.46, lng: 77.03, now: noonUtc }, { geoKv: kv });
    expect(r.serviceable).toBe(true);
    expect(r.best?.citySlug).toBe('gurgaon');
    expect(r.best?.distanceKm).toBeLessThan(1);
  });

  it('geoKv empty index fails open to full scan', async () => {
    const noonUtc = new Date('2026-07-25T12:00:00.000Z');
    const r = await checkServiceability({ lat: 28.46, lng: 77.03, now: noonUtc }, { geoKv: memStoreGeoKv() });
    expect(r.serviceable).toBe(true);
    expect(r.best?.citySlug).toBe('gurgaon');
  });

  it('geoKv index with unknown storeId filters out cities (no fail-open)', async () => {
    const noonUtc = new Date('2026-07-25T12:00:00.000Z');
    const kv = memStoreGeoKv();
    await geoIndexStoreCoverages(
      [{ storeId: '00000000-0000-4000-8000-0000000000aa', lat: 28.4595, lng: 77.0266, radiusKm: 3 }],
      kv,
    );
    // Explicitly clean test fixture: this case verifies candidate filtering,
    // not the missing-marker full-scan recovery path.
    await kv.set(STORE_GEO_INDEX_DIRTY_KEY, '0', 82_800);
    const r = await checkServiceability({ lat: 28.46, lng: 77.03, now: noonUtc }, { geoKv: kv });
    expect(r.serviceable).toBe(false);
    expect(r.hits).toHaveLength(0);
  });

  it('city-anchor fallback retains the real store intake state', async () => {
    const pausedStore = {
      id: '22222222-2222-4222-8222-222222222222',
      lat: null,
      lng: null,
      radiusKm: null,
      isOpen: true,
      intakeMode: 'PAUSED',
      cuisine: null,
    };
    const findMany = vi.fn(async (args: { where: Record<string, unknown> }) =>
      'id' in args.where ? [pausedStore] : [],
    );
    const prisma = { store: { findMany, findUnique: vi.fn(), update: vi.fn() } };
    const r = await checkServiceability(
      {
        lat: 28.46,
        lng: 77.03,
        now: new Date('2026-07-25T12:00:00.000Z'),
      },
      { prisma: prisma as never },
    );
    expect(r.scope).toBe('city');
    expect(r.hits[0]?.storeId).toBe(pausedStore.id);
    expect(r.hits[0]?.openNow).toBe(false);
    expect(r.serviceable).toBe(false);
    expect(r.best).toBeNull();
  });

  it('rebuildServiceabilityIndex builds coverage for all seeded cities', async () => {
    const kv = memStoreGeoKv();
    const res = await rebuildServiceabilityIndex({ geoKv: kv });
    expect(res.cities).toBeGreaterThan(0);
    expect(res.tiles).toBeGreaterThan(0);
    expect(await kv.get(STORE_GEO_INDEX_DIRTY_KEY)).toBe('0');
    const noonUtc = new Date('2026-07-25T12:00:00.000Z');
    const r = await checkServiceability({ lat: 28.46, lng: 77.03, now: noonUtc }, { geoKv: kv });
    expect(r.serviceable).toBe(true);
  });

  it('rebuildServiceabilityIndex without geoKv returns empty', async () => {
    const res = await rebuildServiceabilityIndex({});
    expect(res.cities).toBe(0);
    expect(res.tiles).toBe(0);
  });

  it('setStoreGeo persists per-store coords (SERVICEABILITY.md)', async () => {
    const update = vi.fn().mockResolvedValue({ id: '22222222-2222-4222-8222-222222222222' });
    const findUnique = vi.fn().mockResolvedValue({
      id: '22222222-2222-4222-8222-222222222222',
      lat: 28.6,
      lng: 77.2,
      radiusKm: 5,
    });
    const prisma = { store: { update, findUnique, findMany: vi.fn() } };
    const g = await setStoreGeo(
      '22222222-2222-4222-8222-222222222222',
      { lat: 28.6, lng: 77.2, radiusKm: 5 },
      { prisma: prisma as never },
    );
    expect(g.radiusKm).toBe(5);
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: '22222222-2222-4222-8222-222222222222' } }),
    );
    await expect(
      setStoreGeo('x', { lat: 200, lng: 0 }, { prisma: prisma as never }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it.each([
    // Outlet radius, city radius, metres from outlet, eligible, effective radius.
    [8, 8, 4_999, true, 5],
    [8, 8, 5_000, true, 5],
    [5, 8, 5_000.3, false, 5],
    [8, 8, 6_000, false, 5],
    [3, 8, 3_001, false, 3],
    [8, 3, 3_001, false, 3],
    [null, 3, 3_000.3, false, 3],
  ] as const)('checks outlet %s km and city %s km at %s m before rounding', async (
    outletRadius, cityRadius, metres, allowed, effectiveRadius,
  ) => {
    const values = new Map<string, string>();
    const kv = {
      async get(key: string) { return values.get(key) ?? null; },
      async set(key: string, value: string) { values.set(key, value); },
    };
    await updateCity('gurgaon', { radiusKm: cityRadius }, { kv });
    const store = {
      id: 'outlet', citySlug: 'gurgaon', lat: 0, lng: 0,
      radiusKm: outletRadius, isOpen: true, intakeMode: 'OPEN', cuisine: null,
    };
    const prisma = { store: { findUnique: vi.fn().mockResolvedValue(store) } };
    const result = await checkServiceability({
      storeId: store.id, lat: (metres / 1_000) * 180 / (6_371 * Math.PI), lng: 0,
      now: new Date('2026-07-25T12:00:00.000Z'),
    }, { kv, prisma: prisma as never });
    expect(result.serviceable).toBe(allowed);
    expect(result.hits[0]).toMatchObject({
      radiusKm: effectiveRadius, distanceKm: Math.round(metres) / 1_000,
      serviceable: allowed, openNow: true, etaMinutes: allowed ? 10 : null,
    });
    expect(result.best?.storeId).toBe(allowed ? store.id : undefined);
  });

  it('checkServiceability uses per-store coords override for storeId', async () => {
    const noonUtc = new Date('2026-07-25T12:00:00.000Z');
    const findUnique = vi.fn().mockResolvedValue({
      id: '22222222-2222-4222-8222-222222222222',
      lat: 19.076, // Mumbai — far from Gurgaon anchor
      lng: 72.8777,
      radiusKm: 10,
    });
    const prisma = { store: { findUnique, update: vi.fn(), findMany: vi.fn() } };
    const r = await checkServiceability(
      { lat: 19.076, lng: 72.8777, storeId: '22222222-2222-4222-8222-222222222222', now: noonUtc },
      { prisma: prisma as never },
    );
    expect(r.serviceable).toBe(true);
    expect(r.best?.distanceKm).toBeLessThan(1);
    expect(r.best?.citySlug).toBe('gurgaon');
  });

  it('no storeId → nearest store with own coords, not city default', async () => {
    const noonUtc = new Date('2026-07-25T12:00:00.000Z');
    const findMany = vi.fn().mockResolvedValue([
      // Both outlets are explicitly linked to the Gurgaon city schedule.
      // Close store, in range, open → should win
      { id: 'store-b', citySlug: 'gurgaon', lat: 28.461, lng: 77.031, radiusKm: 5, isOpen: true, intakeMode: 'OPEN' },
      // Far store, out of range for this pin
      { id: 'store-a', citySlug: 'gurgaon', lat: 28.5, lng: 77.1, radiusKm: 1, isOpen: true, intakeMode: 'OPEN' },
    ]);
    const prisma = { store: { findMany, findUnique: vi.fn(), update: vi.fn() } };
    const r = await checkServiceability(
      { lat: 28.46, lng: 77.03, now: noonUtc },
      { prisma: prisma as never },
    );
    expect(r.scope).toBe('store');
    expect(r.serviceable).toBe(true);
    expect(r.best?.storeId).toBe('store-b');
    expect(r.best?.distanceKm).toBeLessThan(2);
  });

  it('GeoHash candidates pre-filter the per-store database query', async () => {
    const kv = memStoreGeoKv();
    const noonUtc = new Date('2026-07-25T12:00:00.000Z');
    const nearby = {
      id: 'restaurant-near',
      citySlug: 'gurgaon',
      lat: 28.461,
      lng: 77.031,
      radiusKm: 5,
      isOpen: true,
      intakeMode: 'OPEN',
      cuisine: 'Biryani',
      approvedAt: new Date('2026-07-01T00:00:00.000Z'),
    };
    const far = {
      id: 'restaurant-far',
      citySlug: 'gurgaon',
      lat: 28.8,
      lng: 77.8,
      radiusKm: 5,
      isOpen: true,
      intakeMode: 'OPEN',
      cuisine: 'Pizza',
      approvedAt: new Date('2026-07-01T00:00:00.000Z'),
    };
    await geoIndexStoreCoverages(
      [{ storeId: nearby.id, lat: nearby.lat, lng: nearby.lng, radiusKm: nearby.radiusKm }],
      kv,
    );
    // The candidate index is only trusted after an explicit completed rebuild.
    await kv.set(STORE_GEO_INDEX_DIRTY_KEY, '0', 82_800);
    const findMany = vi.fn(async (args: { where: { id?: { in: string[] } } }) =>
      [nearby, far].filter((row) => !args.where.id || args.where.id.in.includes(row.id)),
    );
    const prisma = { store: { findMany, findUnique: vi.fn(), update: vi.fn() } };
    const r = await checkServiceability(
      { lat: 28.46, lng: 77.03, now: noonUtc },
      { geoKv: kv, prisma: prisma as never },
    );
    // Two queries by design: the GeoHash-narrowed geocoded scan, then the
    // city-default rows that have no outlet coordinates. Neither may be a
    // full store scan.
    expect(findMany).toHaveBeenCalledTimes(2);
    expect(findMany.mock.calls[0]?.[0].where.id?.in).toContain('restaurant-near');
    expect(findMany.mock.calls[0]?.[0].where.id?.in).not.toContain('restaurant-far');
    expect(findMany.mock.calls[1]?.[0].where.id?.in).not.toContain('restaurant-far');
    expect(r.scope).toBe('store');
    expect(r.hits.map((hit) => hit.storeId)).toEqual(['restaurant-near']);
    expect(r.best?.cuisine).toBe('Biryani');
  });

  it('new or dirty GeoHash indexes force a full database scan until rebuilt', async () => {
    const kv = memStoreGeoKv();
    const noonUtc = new Date('2026-07-25T12:00:00.000Z');
    const nearby = {
      id: 'restaurant-near',
      citySlug: 'gurgaon',
      lat: 28.461,
      lng: 77.031,
      radiusKm: 5,
      isOpen: true,
      intakeMode: 'OPEN',
      cuisine: 'Biryani',
      approvedAt: new Date('2026-07-01T00:00:00.000Z'),
    };
    const far = {
      id: 'restaurant-far',
      citySlug: 'gurgaon',
      lat: 28.8,
      lng: 77.8,
      radiusKm: 5,
      isOpen: true,
      intakeMode: 'OPEN',
      cuisine: 'Pizza',
      approvedAt: new Date('2026-07-01T00:00:00.000Z'),
    };
    await geoIndexStoreCoverages(
      [{ storeId: far.id, lat: far.lat, lng: far.lng, radiusKm: far.radiusKm }],
      kv,
    );
    // No marker means pre-migration/unverified state; the index must not narrow.
    const findMany = vi.fn(async (args: { where: { id?: { in: string[] } } }) =>
      [nearby, far].filter((row) => !args.where.id || args.where.id.in.includes(row.id)),
    );
    const prisma = { store: { findMany, findUnique: vi.fn(), update: vi.fn() } };
    const r = await checkServiceability(
      { lat: 28.46, lng: 77.03, now: noonUtc },
      { geoKv: kv, prisma: prisma as never },
    );
    expect(findMany.mock.calls[0]?.[0].where.id).toBeUndefined();
    expect(r.hits.some((hit) => hit.storeId === nearby.id)).toBe(true);
    expect(r.serviceable).toBe(true);
  });

  it('setStoreGeo marks the candidate index dirty before changing outlet coordinates', async () => {
    const kv = memStoreGeoKv();
    const storeId = '22222222-2222-4222-8222-222222222222';
    const update = vi.fn(async () => {
      expect(await kv.get(STORE_GEO_INDEX_DIRTY_KEY)).toBe('1');
      return { id: storeId };
    });
    const prisma = {
      store: {
        update,
        findUnique: vi.fn().mockResolvedValue({
          id: storeId,
          lat: 12.9716,
          lng: 77.5946,
          radiusKm: 4,
          citySlug: 'bangalore',
        }),
        findMany: vi.fn(),
      },
    };
    await setStoreGeo(storeId, {
      lat: 12.9716,
      lng: 77.5946,
      radiusKm: 4,
      citySlug: 'bangalore',
    }, {
      geoKv: kv,
      prisma: prisma as never,
    });
    expect(await kv.get(STORE_GEO_INDEX_DIRTY_KEY)).toBe('1');
    expect(update).toHaveBeenCalledWith({
      where: { id: storeId },
      data: { lat: 12.9716, lng: 77.5946, radiusKm: 4, citySlug: 'bangalore' },
    });
    await expect(storeGeoOf(storeId, { geoKv: kv, prisma: prisma as never })).resolves.toMatchObject({
      storeId,
      citySlug: 'bangalore',
    });
  });

  it('updateCity marks the candidate index dirty when radius changes', async () => {
    const cityValues = new Map<string, string>();
    const kv = {
      async get(key: string) { return cityValues.get(key) ?? null; },
      async set(key: string, value: string) { cityValues.set(key, value); },
    };
    const geoKv = memStoreGeoKv();
    await updateCity('gurgaon', { radiusKm: 6 }, { kv, geoKv });
    expect(await geoKv.get(STORE_GEO_INDEX_DIRTY_KEY)).toBe('1');
  });

  it('does not treat a stale city defaultStoreId as a real outlet', async () => {
    const findUnique = vi.fn().mockResolvedValue(null);
    const prisma = { store: { findUnique, findMany: vi.fn(), update: vi.fn() } };
    const r = await checkServiceability(
      {
        lat: 28.4595,
        lng: 77.0266,
        storeId: '22222222-2222-4222-8222-222222222222',
        now: new Date('2026-07-25T12:00:00.000Z'),
      },
      { prisma: prisma as never },
    );
    expect(r.scope).toBe('store');
    expect(r.serviceable).toBe(false);
    expect(r.best).toBeNull();
    expect(r.hits).toEqual([]);
  });

  it('storeId probe retains the outlet city hours when buyer citySlug differs', async () => {
    const findUnique = vi.fn().mockResolvedValue({
      id: '22222222-2222-4222-8222-222222222222',
      lat: 28.4595,
      lng: 77.0266,
      radiusKm: 3,
      isOpen: true,
      intakeMode: 'OPEN',
      cuisine: null,
    });
    const prisma = { store: { findUnique, findMany: vi.fn(), update: vi.fn() } };
    // 05:30 IST: Gurgaon opens at 07:00, even though the caller labels
    // the selected address as Bengaluru. The outlet's linked city is the
    // hours authority for this store-specific probe.
    const r = await checkServiceability(
      {
        lat: 28.4595,
        lng: 77.0266,
        citySlug: 'bangalore',
        storeId: '22222222-2222-4222-8222-222222222222',
        now: new Date('2026-07-25T00:00:00.000Z'),
      },
      { prisma: prisma as never },
    );
    expect(r.scope).toBe('store');
    expect(r.hits[0]?.citySlug).toBe('gurgaon');
    expect(r.hits[0]?.openNow).toBe(false);
    expect(r.serviceable).toBe(false);
    expect(r.best).toBeNull();
  });

  it('fails closed for geocoded non-default outlets without a city mapping', async () => {
    const findUnique = vi.fn().mockResolvedValue({
      id: 'restaurant-without-city',
      citySlug: null,
      lat: 25.6,
      lng: 85.1,
      radiusKm: 5,
      isOpen: true,
      intakeMode: 'OPEN',
      cuisine: 'Bihari',
      approvedAt: new Date('2026-07-01T00:00:00.000Z'),
    });
    const prisma = { store: { findUnique, findMany: vi.fn(), update: vi.fn() } };
    const r = await checkServiceability(
      {
        lat: 25.6,
        lng: 85.1,
        storeId: 'restaurant-without-city',
        now: new Date('2026-07-25T12:00:00.000Z'),
      },
      { prisma: prisma as never },
    );
    expect(r.serviceable).toBe(false);
    expect(r.best).toBeNull();
    expect(r.hits).toEqual([]);
  });

  it('resolves a non-default outlet city from Store.citySlug, not the buyer pin city', async () => {
    const findUnique = vi.fn().mockResolvedValue({
      id: 'restaurant-bangalore-outlet',
      citySlug: 'bangalore',
      lat: 12.9716,
      lng: 77.5946,
      radiusKm: 3,
      isOpen: true,
      intakeMode: 'OPEN',
      cuisine: 'South Indian',
      approvedAt: new Date('2026-07-01T00:00:00.000Z'),
    });
    const prisma = { store: { findUnique, findMany: vi.fn(), update: vi.fn() } };
    // 05:30 IST in Bengaluru: the outlet remains closed even when the buyer
    // supplies a different city slug and this store is not that city's default.
    const r = await checkServiceability(
      {
        lat: 12.9716,
        lng: 77.5946,
        citySlug: 'gurgaon',
        storeId: 'restaurant-bangalore-outlet',
        now: new Date('2026-07-25T00:00:00.000Z'),
      },
      { prisma: prisma as never },
    );
    expect(r.hits[0]?.citySlug).toBe('bangalore');
    expect(r.hits[0]?.openNow).toBe(false);
    expect(r.serviceable).toBe(false);
  });

  it('fails closed when an explicitly city-mapped outlet has incomplete coordinates', async () => {
    const storeId = 'restaurant-city-without-coordinate-pair';
    const findUnique = vi.fn().mockResolvedValue({
      id: storeId,
      citySlug: 'gurgaon',
      lat: 28.4595,
      lng: null,
      radiusKm: 3,
      isOpen: true,
      intakeMode: 'OPEN',
      cuisine: null,
      approvedAt: null,
    });
    const prisma = { store: { findUnique, findMany: vi.fn(), update: vi.fn() } };

    const result = await checkServiceability(
      {
        lat: 28.4595,
        lng: 77.0266,
        storeId,
        now: new Date('2026-07-25T12:00:00.000Z'),
      },
      { prisma: prisma as never },
    );

    expect(result.serviceable).toBe(false);
    expect(result.best).toBeNull();
    expect(result.hits).toEqual([]);
  });

  it('fails closed when an outlet has an unknown explicit city mapping', async () => {
    const findUnique = vi.fn().mockResolvedValue({
      id: 'restaurant-unknown-city',
      citySlug: 'unconfigured-city',
      lat: 25.6,
      lng: 85.1,
      radiusKm: 3,
      isOpen: true,
      intakeMode: 'OPEN',
      cuisine: 'Bihari',
      approvedAt: new Date('2026-07-01T00:00:00.000Z'),
    });
    const prisma = { store: { findUnique, findMany: vi.fn(), update: vi.fn() } };
    const r = await checkServiceability(
      {
        lat: 25.6,
        lng: 85.1,
        storeId: 'restaurant-unknown-city',
        now: new Date('2026-07-25T12:00:00.000Z'),
      },
      { prisma: prisma as never },
    );
    expect(r.serviceable).toBe(false);
    expect(r.best).toBeNull();
    expect(r.hits).toEqual([]);
  });

  it.each([
    { offset: 0, open: true }, { offset: -1, open: true }, { offset: 1, open: false },
    { offset: null, open: false }, { offset: 0, approved: false, open: false },
    { offset: 0, outsideHours: true, open: false }, { offset: 0, outsideRadius: true, open: true },
    { offset: 0, grocery: true, open: false },
  ])('checks scheduled intake at the pin and in discovery %j', async (scenario) => {
    const now = new Date(scenario.outsideHours ? '2026-07-25T00:00:00Z' : '2026-07-25T12:00:00Z');
    const row = {
      id: 'scheduled-kitchen', citySlug: 'gurgaon', lat: 28.46, lng: 77.03, radiusKm: 5,
      cuisine: scenario.grocery ? null : 'Bihari', isOpen: false, intakeMode: 'SCHEDULED',
      approvedAt: scenario.approved === false ? null : now,
      intakeResumeAt: scenario.offset == null ? null : new Date(now.getTime() + scenario.offset),
    };
    const store = { findUnique: vi.fn().mockResolvedValue(row), findMany: vi.fn().mockResolvedValue([row]) };
    for (const storeId of [row.id, undefined]) {
      const result = await checkServiceability(
        { lat: scenario.outsideRadius ? 28.56 : 28.46, lng: 77.03, now, ...(storeId ? { storeId } : {}) },
        { prisma: { store } as never },
      );
      expect(result.hits.find(h => h.storeId === row.id)).toMatchObject({
        openNow: scenario.open, serviceable: scenario.open && !scenario.outsideRadius,
      });
      expect(storeId ? store.findUnique : store.findMany).toHaveBeenCalledWith(expect.objectContaining({
        select: expect.objectContaining({ intakeResumeAt: true }),
      }));
    }
  });

  it('store-specific probe respects a partner-closed outlet', async () => {
    const findUnique = vi.fn().mockResolvedValue({
      id: '22222222-2222-4222-8222-222222222222',
      lat: 28.4595,
      lng: 77.0266,
      radiusKm: 3,
      isOpen: false,
      intakeMode: 'CLOSED',
      cuisine: null,
    });
    const prisma = { store: { findUnique, findMany: vi.fn(), update: vi.fn() } };
    const r = await checkServiceability(
      {
        lat: 28.4595,
        lng: 77.0266,
        storeId: '22222222-2222-4222-8222-222222222222',
        now: new Date('2026-07-25T12:00:00.000Z'),
      },
      { prisma: prisma as never },
    );
    expect(r.hits[0]?.openNow).toBe(false);
    expect(r.serviceable).toBe(false);
  });

  it('mixed outlet coverage keeps the city-anchor grocery store visible', async () => {
    const restaurant = {
      id: 'restaurant-near',
      citySlug: 'gurgaon',
      lat: 28.461,
      lng: 77.031,
      radiusKm: 5,
      isOpen: true,
      intakeMode: 'OPEN',
      cuisine: 'Biryani',
      approvedAt: new Date('2026-07-01T00:00:00.000Z'),
    };
    const groceryStore = {
      id: '22222222-2222-4222-8222-222222222222',
      lat: null,
      lng: null,
      radiusKm: null,
      isOpen: true,
      intakeMode: 'OPEN',
      cuisine: null,
    };
    const kv = memStoreGeoKv();
    await geoIndexStoreCoverages(
      [{ storeId: restaurant.id, lat: restaurant.lat, lng: restaurant.lng, radiusKm: restaurant.radiusKm }],
      kv,
    );
    const findMany = vi.fn(async (args: { where: Record<string, unknown> }) => {
      const ids = (args.where['id'] as { in?: string[] } | undefined)?.in;
      if (ids?.includes(groceryStore.id)) return [groceryStore];
      return [restaurant].filter((row) => !ids || ids.includes(row.id));
    });
    const prisma = { store: { findMany, findUnique: vi.fn(), update: vi.fn() } };
    const r = await checkServiceability(
      { lat: 28.46, lng: 77.03, now: new Date('2026-07-25T12:00:00.000Z') },
      { geoKv: kv, prisma: prisma as never },
    );
    expect(r.scope).toBe('store');
    expect(r.serviceable).toBe(true);
    expect(r.hits.map((hit) => hit.storeId).sort()).toEqual([
      '22222222-2222-4222-8222-222222222222',
      'restaurant-near',
    ]);
    expect(r.hits.find((hit) => hit.storeId === groceryStore.id)?.cuisine).toBeNull();
    expect(r.hits.find((hit) => hit.storeId === restaurant.id)?.cuisine).toBe('Biryani');
  });

  it('unapproved restaurants remain unavailable even when intake defaults to OPEN', async () => {
    const findUnique = vi.fn().mockResolvedValue({
      id: 'restaurant-pending',
      citySlug: 'gurgaon',
      lat: 28.461,
      lng: 77.031,
      radiusKm: 5,
      isOpen: true,
      intakeMode: 'OPEN',
      cuisine: 'Biryani',
      approvedAt: null,
    });
    const prisma = { store: { findUnique, findMany: vi.fn(), update: vi.fn() } };
    const r = await checkServiceability(
      {
        lat: 28.46,
        lng: 77.03,
        storeId: 'restaurant-pending',
        now: new Date('2026-07-25T12:00:00.000Z'),
      },
      { prisma: prisma as never },
    );
    expect(r.hits[0]?.openNow).toBe(false);
    expect(r.serviceable).toBe(false);
    expect(r.best).toBeNull();
  });

  it('storeId checks work for additional outlets with an explicit city mapping', async () => {
    const findUnique = vi.fn().mockResolvedValue({
      id: 'restaurant-outlet',
      citySlug: 'gurgaon',
      lat: 28.461,
      lng: 77.031,
      radiusKm: 5,
      isOpen: true,
      intakeMode: 'OPEN',
      cuisine: 'Biryani',
      approvedAt: new Date('2026-07-01T00:00:00.000Z'),
    });
    const prisma = { store: { findUnique, findMany: vi.fn(), update: vi.fn() } };
    const r = await checkServiceability(
      { lat: 28.46, lng: 77.03, storeId: 'restaurant-outlet', now: new Date('2026-07-25T12:00:00.000Z') },
      { prisma: prisma as never },
    );
    expect(r.scope).toBe('store');
    expect(r.serviceable).toBe(true);
    expect(r.best?.storeId).toBe('restaurant-outlet');
    expect(r.best?.cuisine).toBe('Biryani');
  });

  it('no storeId → paused store is not serviceable', async () => {
    const noonUtc = new Date('2026-07-25T12:00:00.000Z');
    const findMany = vi.fn().mockResolvedValue([
      { id: 'store-b', citySlug: 'gurgaon', lat: 28.461, lng: 77.031, radiusKm: 5, isOpen: true, intakeMode: 'PAUSED' },
      { id: 'store-a', lat: 28.5, lng: 77.1, radiusKm: 1, isOpen: true, intakeMode: 'OPEN' },
    ]);
    const prisma = { store: { findMany, findUnique: vi.fn(), update: vi.fn() } };
    const r = await checkServiceability(
      { lat: 28.46, lng: 77.03, now: noonUtc },
      { prisma: prisma as never },
    );
    expect(r.serviceable).toBe(false);
    expect(r.best).toBeNull();
  });

  it('rebuildServiceabilityIndex covers stores with per-store coords', async () => {
    const kv = memStoreGeoKv();
    const findMany = vi.fn().mockResolvedValue([
      { id: '22222222-2222-4222-8222-222222222222', lat: 19.076, lng: 72.8777, radiusKm: 10 },
    ]);
    const findUnique = vi.fn().mockResolvedValue({
      id: '22222222-2222-4222-8222-222222222222',
      lat: 19.076,
      lng: 72.8777,
      radiusKm: 10,
    });
    const prisma = { store: { findMany, findUnique, update: vi.fn() } };
    const res = await rebuildServiceabilityIndex({ geoKv: kv, prisma: prisma as never });
    expect(res.cities).toBeGreaterThan(0);
    const r = await checkServiceability(
      { lat: 19.076, lng: 72.8777, storeId: '22222222-2222-4222-8222-222222222222', now: new Date('2026-07-25T12:00:00.000Z') },
      { geoKv: kv, prisma: prisma as never },
    );
    expect(r.serviceable).toBe(true);
  });
});

describe('city peakBands (per-city surge windows)', () => {
  const BANDS = [
    { startHour: 12, endHour: 14, multiplier: 1.25 },
    { startHour: 19, endHour: 23, multiplier: 1.5 },
  ];

  it('updateCity persists peakBands overlay and getCity returns them', async () => {
    const written = new Map<string, string>();
    const kv: CityConfigKv = {
      async get(key) {
        return written.get(key) ?? null;
      },
      async set(key, value) {
        written.set(key, value);
      },
    };
    const c = await updateCity('gurgaon', { peakBands: BANDS }, { kv });
    expect(c.peakBands).toEqual(BANDS);
    expect((await getCity('gurgaon', { kv })).peakBands).toEqual(BANDS);
    // cities without an overlay keep undefined → dispatch defaults apply
    expect((await getCity('bangalore')).peakBands).toBeUndefined();
  });

  it('rejects coerced or fractional city fees and accepts integer paisa', async () => {
    const { parseCityPatch } = await import('./routes.js');
    expect(parseCityPatch({
      deliveryFeePaisa: 0,
      freeDeliveryAbovePaisa: 19900,
      slaMinutes: 12,
      radiusKm: 3.5,
    })).toEqual({
      deliveryFeePaisa: 0,
      freeDeliveryAbovePaisa: 19900,
      slaMinutes: 12,
      radiusKm: 3.5,
    });

    for (const field of ['deliveryFeePaisa', 'freeDeliveryAbovePaisa'] as const) {
      for (const invalid of [null, '', '2900', true, false, 1.5, -1, Infinity, 2_147_483_648, Number.MAX_SAFE_INTEGER + 1]) {
        expect(() => parseCityPatch({ [field]: invalid })).toThrow();
      }
    }
    for (const invalid of [null, '', '15', false, 1.5, -2, Infinity]) {
      expect(() => parseCityPatch({ slaMinutes: invalid })).toThrow();
    }
    for (const invalid of [null, '3', false, Infinity, -1]) {
      expect(() => parseCityPatch({ radiusKm: invalid })).toThrow();
    }
  });

  it('parseCityPatch accepts valid bands and rejects malformed ones', async () => {
    // valid path exercised through the route parser directly
    const { parseCityPatch } = await import('./routes.js');
    expect(parseCityPatch({ peakBands: BANDS })).toEqual({ peakBands: BANDS });
    expect(() => parseCityPatch({ peakBands: 'soon' })).toThrow();
    expect(() => parseCityPatch({ peakBands: [{ startHour: 12 }] })).toThrow();
    expect(() => parseCityPatch({ peakBands: [{ startHour: 25, endHour: 14, multiplier: 1.2 }] })).toThrow();
    expect(() => parseCityPatch({ peakBands: [{ startHour: 12, endHour: 14, multiplier: 9 }] })).toThrow();
    expect(() => parseCityPatch({ peakBands: [] })).toThrow();
    // strict typing at the trust boundary — no string/bool coercion
    expect(() => parseCityPatch({ peakBands: [{ startHour: '12', endHour: 14, multiplier: 1.2 }] })).toThrow();
    expect(() => parseCityPatch({ peakBands: [{ startHour: 12, endHour: 14, multiplier: true }] })).toThrow();
  });
});

describe('store-scoped serviceability coordinates', () => {
  // Fixed clock: 17:30 IST, inside the seeded 07:00-23:30 city window.
  const noon = new Date('2026-07-25T12:00:00.000Z');
  const base = {
    id: '22222222-2222-4222-8222-222222222222',
    radiusKm: 3,
    isOpen: true,
    intakeMode: 'OPEN',
    cuisine: null,
    approvedAt: null,
  };
  const deps = (row: Record<string, unknown>) =>
    ({ prisma: { store: { findUnique: async () => row } } }) as unknown as ConfigServiceDeps;

  it('fails closed when a city-scoped outlet has no coordinates', async () => {
    const r = await checkServiceability(
      { lat: 28.4595, lng: 77.0266, storeId: 's1', now: noon },
      deps({ ...base, citySlug: 'gurgaon', lat: null, lng: null }),
    );
    expect(r.serviceable).toBe(false);
    expect(r.best).toBeNull();
    expect(r.hits).toEqual([]);
  });

  it('serves an address inside the outlet radius', async () => {
    const r = await checkServiceability(
      { lat: 28.461, lng: 77.028, storeId: 's1', now: noon },
      deps({ ...base, citySlug: 'gurgaon', lat: 28.4595, lng: 77.0266 }),
    );
    expect(r.serviceable).toBe(true);
    expect(r.scope).toBe('store');
  });

  it('refuses an address outside the outlet radius', async () => {
    const r = await checkServiceability(
      { lat: 28.5, lng: 77.1, storeId: 's1', now: noon },
      deps({ ...base, citySlug: 'gurgaon', lat: 28.4595, lng: 77.0266 }),
    );
    expect(r.serviceable).toBe(false);
  });
});
