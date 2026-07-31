import { describe, it, expect } from 'vitest';
import {
  listCities,
  getCity,
  defaultCitySlugs,
  listFlags,
  getFlag,
  isFlagEnabled,
  updateFlag,
  updateCity,
  listPromos,
  getPromo,
  resolvePromo,
  updatePromo,
  checkServiceability,
  haversineKm,
  isOpenAt,
  defaultFlagKeys,
  REDIS_FLAGS_KEY,
} from './service.js';
import type { CityConfigKv } from './types.js';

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
        if (key === 'werone:city:gurgaon') {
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
    const overlay = JSON.parse(written.get('werone:city:gurgaon')!) as Record<string, unknown>;
    expect(overlay).toMatchObject({ deliveryFeePaisa: 3499, slaMinutes: 14 });
    const again = await updateCity('gurgaon', { openLocal: '06:00' }, { kv });
    expect(again.deliveryFeePaisa).toBe(3499);
    expect(again.openLocal).toBe('06:00');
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
    expect(await isFlagEnabled('add_items_after_checkout', { kv })).toBe(true);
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
      'werone:promos',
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
});
