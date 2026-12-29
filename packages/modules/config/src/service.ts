import { badRequest, conflict, notFound } from '@faltu/utils/error';
import { haversineKm } from '@faltu/utils/geo';
import { hmToMinutes, localTimeHm } from '@faltu/utils/time';
import { DEFAULT_CITIES, DEFAULT_FLAGS, DEFAULT_PROMOS } from './defaults.js';
import { findCoveredStoreIds, geoIndexStoreCoverages } from './store-geo.js';
import type { StoreCoverage, StoreGeoKv } from './store-geo.js';
import type {
  CityConfig,
  CityConfigKv,
  FeatureFlag,
  FlagEvalContext,
  PromoCode,
  PromoKind,
  ServiceabilityHit,
  ServiceabilityResult,
  UpdateCityInput,
  UpdateFlagInput,
  UpdatePromoInput,
} from './types.js';

export const MAX_CITY_FEE_PAISA = 2_147_483_647; // PostgreSQL Int32 boundary
const REDIS_CITY_KEY = (slug: string) => `faltu:city:${slug}`;
/** Single JSON map of flag key → boolean | partial FeatureFlag. */
export const REDIS_FLAGS_KEY = 'faltu:flags';
/** Stage 15: map of promo code → partial PromoCode. */
export const REDIS_PROMOS_KEY = 'faltu:promos';

/** Redis channel used to invalidate the in-process flag cache across processes. */
export const FLAG_INVALIDATE_CHANNEL = 'faltu:flags:invalidate';

export interface ConfigServiceDeps {
  /** Optional Redis JSON overlay (city keys + faltu:flags). */
  kv?: CityConfigKv;
  /** Optional publish hook — updateFlag notifies other processes to drop their flag cache. */
  pub?: {
    publish(channel: string, message: string): Promise<void>;
  };
  /**
   * Optional Postgres source-of-truth for flags (monolith passes @faltu/db prisma).
   * Structural subset only — no @faltu/db import needed.
   */
  prisma?: {
    featureFlag: {
      findMany: unknown;
      upsert: unknown;
    };
    /** Draft-only launch proposals; never used by checkout or serviceability. */
    cityLaunchDraft?: {
      create: unknown;
      findUnique: unknown;
    };
    /** Per-store serviceability coords (SERVICEABILITY.md) — structural subset. */
    store?: {
      findUnique: unknown;
      update: unknown;
      findMany: unknown;
    };
  };
  /**
   * Optional GeoHash coverage index (SERVICEABILITY.md target). When present,
   * checkServiceability resolves candidate stores via tile lookup instead of
   * scanning every city. Index miss → full scan (fail-open).
   */
  geoKv?: StoreGeoKv;
}

/** Dirty marker: a non-empty but stale GeoHash index can omit newly moved outlets. */
export const STORE_GEO_INDEX_DIRTY_KEY = 'faltu:geo:store:index_dirty';
const STORE_GEO_INDEX_DIRTY_TTL_SEC = 82_800; // 23h, safely below 24h coverage-bucket TTL.

async function markStoreGeoIndexDirty(deps: ConfigServiceDeps): Promise<void> {
  if (!deps.geoKv) return;
  // Propagate failures: changing authoritative coverage without marking the
  // index dirty could make the candidate prefilter silently miss a valid store.
  await deps.geoKv.set(STORE_GEO_INDEX_DIRTY_KEY, '1', STORE_GEO_INDEX_DIRTY_TTL_SEC);
}

function cloneCityDefaults(): CityConfig[] {
  return DEFAULT_CITIES.map((c) => ({ ...c }));
}

function cloneFlagDefaults(): FeatureFlag[] {
  return DEFAULT_FLAGS.map((f) => ({ ...f }));
}

// Redis is a hot overlay, never authority for city identity, coordinates,
// currency, timezone or the associated default store.
function validatedCityOverlay(raw: unknown): UpdateCityInput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw badRequest('Invalid city overlay');
  }
  const input = raw as Record<string, unknown>;
  const patch: UpdateCityInput = {};

  for (const key of ['deliveryFeePaisa', 'freeDeliveryAbovePaisa'] as const) {
    if (key in input) {
      const amount = input[key];
      if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 0 || amount > MAX_CITY_FEE_PAISA) {
        throw badRequest(`${key} must be a non-negative safe integer (paisa)`);
      }
      patch[key] = amount;
    }
  }
  if ('slaMinutes' in input) {
    const minutes = input['slaMinutes'];
    if (typeof minutes !== 'number' || !Number.isSafeInteger(minutes) || minutes < 1) {
      throw badRequest('slaMinutes must be a positive safe integer');
    }
    patch.slaMinutes = minutes;
  }
  if ('radiusKm' in input) {
    const radius = input['radiusKm'];
    if (typeof radius !== 'number' || !Number.isFinite(radius) || radius < 0) {
      throw badRequest('radiusKm must be a non-negative finite number');
    }
    patch.radiusKm = radius;
  }
  for (const key of ['openLocal', 'closeLocal'] as const) {
    if (key in input) {
      const hour = input[key];
      if (typeof hour !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(hour)) {
        throw badRequest(`${key} must be HH:MM (24h)`);
      }
      patch[key] = hour;
    }
  }
  if ('peakBands' in input) {
    const bands = input['peakBands'];
    if (!Array.isArray(bands) || bands.length === 0) {
      throw badRequest('peakBands must be a non-empty array');
    }
    patch.peakBands = bands.map((item: unknown) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        throw badRequest('peakBands entries must be objects');
      }
      const band = item as Record<string, unknown>;
      const startHour = band['startHour'];
      const endHour = band['endHour'];
      const multiplier = band['multiplier'];
      const validHour = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 23;
      if (!validHour(startHour) || !validHour(endHour) ||
        typeof multiplier !== 'number' || !Number.isFinite(multiplier) ||
        multiplier < 1 || multiplier > 3) {
        throw badRequest('Invalid peakBands entry');
      }
      return { startHour: startHour as number, endHour: endHour as number, multiplier };
    });
  }
  return patch;
}

function mergeCity(base: CityConfig, overlay: unknown): CityConfig {
  return { ...base, ...validatedCityOverlay(overlay) };
}

function applyKillSwitch(flag: FeatureFlag): FeatureFlag {
  if (flag.killSwitch) return { ...flag, enabled: false };
  return flag;
}

function mergeFlag(
  base: FeatureFlag,
  overlay: boolean | Partial<FeatureFlag> | undefined,
): FeatureFlag {
  if (overlay === undefined) return applyKillSwitch({ ...base });
  if (typeof overlay === 'boolean') {
    return applyKillSwitch({ ...base, enabled: overlay });
  }
  return applyKillSwitch({
    ...base,
    ...overlay,
    key: base.key,
  });
}

export interface ListCitiesOpts {
  /** Stage 67: filter slug/name contains (case-insensitive). */
  q?: string;
  /** Stage 77: max cities (1–50, default all). */
  limit?: number;
  /** Stage 96: skip N cities. */
  offset?: number;
  /** Stage 116: max slaMinutes inclusive. */
  maxSlaMinutes?: number;
  /** Stage 136: min slaMinutes inclusive. */
  minSlaMinutes?: number;
  /** Stage 130: radiusKm bounds. */
  minRadiusKm?: number;
  maxRadiusKm?: number;
  /** Stage 146/246/256 */
  sort?:
    | 'name_asc'
    | 'name_desc'
    | 'sla_asc'
    | 'sla_desc'
    | 'radius_asc'
    | 'radius_desc'
    | 'fee_asc'
    | 'fee_desc'
    | 'slug_asc'
    | 'slug_desc'
    | 'currency_asc'
    | 'currency_desc'
    | 'timezone_asc'
    | 'timezone_desc'
    | 'freeDelivery_asc'
    | 'freeDelivery_desc';
  /** Stage 155: only cities with defaultStoreId set. */
  hasDefaultStore?: boolean;
  /** Stage 165 */
  maxDeliveryFeePaisa?: number;
  /** Stage 176 */
  minDeliveryFeePaisa?: number;
  /** Stage 185: freeDeliveryAbovePaisa ≤ */
  maxFreeDeliveryAbovePaisa?: number;
  /** Stage 196: freeDeliveryAbovePaisa ≥ */
  minFreeDeliveryAbovePaisa?: number;
  /** Stage 206 */
  slugPrefix?: string;
  /** Stage 216 */
  namePrefix?: string;
  /** Stage 226 */
  slugSuffix?: string;
  /** Stage 236 */
  nameSuffix?: string;
  /** Stage 266: freeDeliveryAbovePaisa > 0 */
  hasFreeDelivery?: boolean;
  /** Stage 276 */
  timezone?: string;
  /** Stage 285 */
  currency?: string;
  /** Stage 296 */
  excludeTimezone?: string;
  /** Stage 305 */
  excludeCurrency?: string;
  /** Stage 316 */
  excludeSlugPrefix?: string;
  /** Stage 325 */
  excludeSlug?: string;
  /** Stage 336 */
  excludeSlugSuffix?: string;
  /** Stage 345 */
  excludeTimezonePrefix?: string;
  /** Stage 356 */
  excludeNamePrefix?: string;
  /** Stage 365 */
  excludeNameSuffix?: string;
  /** Stage 376 */
  excludeSlugContains?: string;
  /** Stage 385 */
  excludeTimezoneSuffix?: string;
  /** Stage 396 */
  excludeNameContains?: string;
  /** Stage 405 */
  excludeCurrencyPrefix?: string;
  /** Stage 416 */
  slugContains?: string;
  /** Stage 425 */
  nameContains?: string;
  /** Stage 489: exact name (case-insensitive) */
  name?: string;
  /** Stage 495: exclude exact name */
  excludeName?: string;
  /** Stage 505: freeDeliveryAbovePaisa === N */
  exactFreeDeliveryAbovePaisa?: number;
  /** Stage 527: exact slug */
  slug?: string;
  /** Stage 518 */
  exactSlaMinutes?: number;
  /** Stage 519 */
  exactRadiusKm?: number;
  /** Stage 520 */
  exactDeliveryFeePaisa?: number;
  /** Stage 430 */
  currencyContains?: string;
  /** Stage 436 */
  timezoneContains?: string;
  /** Stage 445 */
  excludeCurrencySuffix?: string;
  excludeTimezoneContains?: string;
  /** Stage 465/466 */
  timezonePrefix?: string;
  timezoneSuffix?: string;
  /** Stage 467/468 */
  currencyPrefix?: string;
  currencySuffix?: string;
}

export async function listCities(
  deps: ConfigServiceDeps = {},
  opts: ListCitiesOpts = {},
): Promise<CityConfig[]> {
  let out: CityConfig[] = [];
  for (const base of cloneCityDefaults()) {
    out.push(await resolveCity(base, deps));
  }
  const q = opts.q?.trim().toLowerCase() ?? '';
  if (q) {
    out = out.filter(
      (c) => c.slug.toLowerCase().includes(q) || c.name.toLowerCase().includes(q),
    );
  }
  // Stage 527
  if (opts.slug) {
    const s = opts.slug.trim().toLowerCase();
    if (s) out = out.filter((c) => c.slug.toLowerCase() === s);
  }
  // Stage 206
  if (opts.slugPrefix) {
    const pref = opts.slugPrefix.trim().toLowerCase();
    if (pref) {
      out = out.filter((c) => c.slug.toLowerCase().startsWith(pref));
    }
  }
  // Stage 216
  if (opts.namePrefix) {
    const pref = opts.namePrefix.trim().toLowerCase();
    if (pref) {
      out = out.filter((c) => c.name.toLowerCase().startsWith(pref));
    }
  }
  // Stage 226
  if (opts.slugSuffix) {
    const suf = opts.slugSuffix.trim().toLowerCase();
    if (suf) {
      out = out.filter((c) => c.slug.toLowerCase().endsWith(suf));
    }
  }
  // Stage 236
  if (opts.nameSuffix) {
    const suf = opts.nameSuffix.trim().toLowerCase();
    if (suf) {
      out = out.filter((c) => c.name.toLowerCase().endsWith(suf));
    }
  }
  // Stage 266
  if (opts.hasFreeDelivery === true) {
    out = out.filter((c) => c.freeDeliveryAbovePaisa > 0);
  } else if (opts.hasFreeDelivery === false) {
    out = out.filter((c) => !(c.freeDeliveryAbovePaisa > 0));
  }
  // Stage 276
  if (opts.timezone) {
    const tz = opts.timezone.trim();
    if (tz) out = out.filter((c) => c.timezone === tz);
  }
  // Stage 285
  if (opts.currency) {
    const cur = opts.currency.trim().toUpperCase();
    if (cur) out = out.filter((c) => c.currency === cur);
  }
  // Stage 296
  if (!opts.timezone && opts.excludeTimezone) {
    const tz = opts.excludeTimezone.trim();
    if (tz) out = out.filter((c) => c.timezone !== tz);
  }
  // Stage 305
  if (!opts.currency && opts.excludeCurrency) {
    const cur = opts.excludeCurrency.trim().toUpperCase();
    if (cur) out = out.filter((c) => c.currency !== cur);
  }
  // Stage 325
  if (opts.excludeSlug) {
    const s = opts.excludeSlug.trim().toLowerCase();
    if (s) out = out.filter((c) => c.slug.toLowerCase() !== s);
  }
  // Stage 316
  if (!opts.excludeSlug && opts.excludeSlugPrefix) {
    const pref = opts.excludeSlugPrefix.trim().toLowerCase();
    if (pref) out = out.filter((c) => !c.slug.toLowerCase().startsWith(pref));
  }
  // Stage 336
  if (!opts.excludeSlug && !opts.excludeSlugPrefix && opts.excludeSlugSuffix) {
    const suf = opts.excludeSlugSuffix.trim().toLowerCase();
    if (suf) out = out.filter((c) => !c.slug.toLowerCase().endsWith(suf));
  }
  // Stage 345
  if (!opts.timezone && !opts.excludeTimezone && opts.excludeTimezonePrefix) {
    const pref = opts.excludeTimezonePrefix.trim();
    if (pref) out = out.filter((c) => !c.timezone.startsWith(pref));
  }
  // Stage 356
  if (!opts.namePrefix && opts.excludeNamePrefix) {
    const pref = opts.excludeNamePrefix.trim().toLowerCase();
    if (pref) out = out.filter((c) => !c.name.toLowerCase().startsWith(pref));
  }
  // Stage 365
  if (!opts.namePrefix && !opts.nameSuffix && !opts.excludeNamePrefix && opts.excludeNameSuffix) {
    const suf = opts.excludeNameSuffix.trim().toLowerCase();
    if (suf) out = out.filter((c) => !c.name.toLowerCase().endsWith(suf));
  }
  // Stage 376
  if (
    !opts.excludeSlug &&
    !opts.excludeSlugPrefix &&
    !opts.excludeSlugSuffix &&
    opts.excludeSlugContains
  ) {
    const sub = opts.excludeSlugContains.trim().toLowerCase();
    if (sub) out = out.filter((c) => !c.slug.toLowerCase().includes(sub));
  }
  // Stage 385
  if (!opts.timezone && !opts.excludeTimezone && !opts.excludeTimezonePrefix && opts.excludeTimezoneSuffix) {
    const suf = opts.excludeTimezoneSuffix.trim();
    if (suf) out = out.filter((c) => !c.timezone.endsWith(suf));
  }
  // Stage 396
  if (
    !opts.namePrefix &&
    !opts.nameSuffix &&
    !opts.excludeNamePrefix &&
    !opts.excludeNameSuffix &&
    opts.excludeNameContains
  ) {
    const sub = opts.excludeNameContains.trim().toLowerCase();
    if (sub) out = out.filter((c) => !c.name.toLowerCase().includes(sub));
  }
  // Stage 405
  if (!opts.currency && !opts.excludeCurrency && opts.excludeCurrencyPrefix) {
    const pref = opts.excludeCurrencyPrefix.trim().toUpperCase();
    if (pref) out = out.filter((c) => !c.currency.startsWith(pref));
  }
  // Stage 416
  if (!opts.slugPrefix && !opts.slugSuffix && opts.slugContains) {
    const sub = opts.slugContains.trim().toLowerCase();
    if (sub) out = out.filter((c) => c.slug.toLowerCase().includes(sub));
  }
  // Stage 425
  if (!opts.namePrefix && !opts.nameSuffix && opts.nameContains) {
    const sub = opts.nameContains.trim().toLowerCase();
    if (sub) out = out.filter((c) => c.name.toLowerCase().includes(sub));
  }
  // Stage 489
  if (!opts.namePrefix && !opts.nameSuffix && !opts.nameContains && opts.name) {
    const d = opts.name.trim().toLowerCase();
    if (d) out = out.filter((c) => c.name.toLowerCase() === d);
  }
  // Stage 495
  if (opts.excludeName) {
    const d = opts.excludeName.trim().toLowerCase();
    if (d) out = out.filter((c) => c.name.toLowerCase() !== d);
  }
  // Stage 505
  if (opts.exactFreeDeliveryAbovePaisa !== undefined) {
    const n = Math.floor(Number(opts.exactFreeDeliveryAbovePaisa));
    if (Number.isFinite(n) && n >= 0) {
      out = out.filter((c) => c.freeDeliveryAbovePaisa === n);
    }
  }
  // Stage 518–520
  if (opts.exactSlaMinutes !== undefined) {
    const n = Math.floor(Number(opts.exactSlaMinutes));
    if (Number.isFinite(n) && n >= 0) out = out.filter((c) => c.slaMinutes === n);
  }
  if (opts.exactRadiusKm !== undefined) {
    const n = Number(opts.exactRadiusKm);
    if (Number.isFinite(n) && n >= 0) out = out.filter((c) => c.radiusKm === n);
  }
  if (opts.exactDeliveryFeePaisa !== undefined) {
    const n = Math.floor(Number(opts.exactDeliveryFeePaisa));
    if (Number.isFinite(n) && n >= 0) out = out.filter((c) => c.deliveryFeePaisa === n);
  }
  // Stage 425b currencyContains
  if (!opts.currency && opts.currencyContains) {
    const sub = opts.currencyContains.trim().toUpperCase();
    if (sub) out = out.filter((c) => c.currency.includes(sub));
  }
  // Stage 436
  if (!opts.timezone && !opts.excludeTimezone && opts.timezoneContains) {
    const sub = opts.timezoneContains.trim();
    if (sub) out = out.filter((c) => c.timezone.includes(sub));
  }
  // Stage 445
  if (!opts.currency && !opts.excludeCurrency && !opts.excludeCurrencyPrefix && opts.excludeCurrencySuffix) {
    const suf = opts.excludeCurrencySuffix.trim().toUpperCase();
    if (suf) out = out.filter((c) => !c.currency.endsWith(suf));
  }
  if (!opts.timezone && !opts.excludeTimezone && !opts.excludeTimezonePrefix && !opts.excludeTimezoneSuffix && opts.excludeTimezoneContains) {
    const sub = opts.excludeTimezoneContains.trim();
    if (sub) out = out.filter((c) => !c.timezone.includes(sub));
  }
  // Stage 465/466
  if (!opts.timezone && !opts.excludeTimezone && opts.timezonePrefix) {
    const pref = opts.timezonePrefix.trim();
    if (pref) out = out.filter((c) => c.timezone.startsWith(pref));
  }
  if (!opts.timezone && !opts.excludeTimezone && !opts.timezonePrefix && opts.timezoneSuffix) {
    const suf = opts.timezoneSuffix.trim();
    if (suf) out = out.filter((c) => c.timezone.endsWith(suf));
  }
  // Stage 467/468
  if (!opts.currency && !opts.excludeCurrency && opts.currencyPrefix) {
    const pref = opts.currencyPrefix.trim().toUpperCase();
    if (pref) out = out.filter((c) => c.currency.startsWith(pref));
  }
  if (!opts.currency && !opts.excludeCurrency && !opts.currencyPrefix && opts.currencySuffix) {
    const suf = opts.currencySuffix.trim().toUpperCase();
    if (suf) out = out.filter((c) => c.currency.endsWith(suf));
  }
  // Stage 116: SLA ceiling
  if (opts.maxSlaMinutes !== undefined) {
    const max = Math.floor(Number(opts.maxSlaMinutes));
    if (Number.isFinite(max) && max >= 0) {
      out = out.filter((c) => c.slaMinutes <= max);
    }
  }
  // Stage 136: SLA floor
  if (opts.minSlaMinutes !== undefined) {
    const min = Math.floor(Number(opts.minSlaMinutes));
    if (Number.isFinite(min) && min >= 0) {
      out = out.filter((c) => c.slaMinutes >= min);
    }
  }
  // Stage 130: radius bounds
  if (opts.minRadiusKm !== undefined) {
    const min = Number(opts.minRadiusKm);
    if (Number.isFinite(min)) {
      out = out.filter((c) => c.radiusKm >= min);
    }
  }
  if (opts.maxRadiusKm !== undefined) {
    const max = Number(opts.maxRadiusKm);
    if (Number.isFinite(max)) {
      out = out.filter((c) => c.radiusKm <= max);
    }
  }
  // Stage 155
  if (opts.hasDefaultStore === true) {
    out = out.filter((c) => !!c.defaultStoreId);
  } else if (opts.hasDefaultStore === false) {
    out = out.filter((c) => !c.defaultStoreId);
  }
  // Stage 165
  if (opts.maxDeliveryFeePaisa !== undefined) {
    const max = Math.floor(Number(opts.maxDeliveryFeePaisa));
    if (Number.isFinite(max) && max >= 0) {
      out = out.filter((c) => c.deliveryFeePaisa <= max);
    }
  }
  // Stage 176
  if (opts.minDeliveryFeePaisa !== undefined) {
    const min = Math.floor(Number(opts.minDeliveryFeePaisa));
    if (Number.isFinite(min) && min >= 0) {
      out = out.filter((c) => c.deliveryFeePaisa >= min);
    }
  }
  // Stage 185
  if (opts.maxFreeDeliveryAbovePaisa !== undefined) {
    const max = Math.floor(Number(opts.maxFreeDeliveryAbovePaisa));
    if (Number.isFinite(max) && max >= 0) {
      out = out.filter((c) => c.freeDeliveryAbovePaisa <= max);
    }
  }
  // Stage 196
  if (opts.minFreeDeliveryAbovePaisa !== undefined) {
    const min = Math.floor(Number(opts.minFreeDeliveryAbovePaisa));
    if (Number.isFinite(min) && min >= 0) {
      out = out.filter((c) => c.freeDeliveryAbovePaisa >= min);
    }
  }
  // Stage 146
  if (opts.sort === 'name_asc') {
    out = [...out].sort((a, b) => a.name.localeCompare(b.name));
  } else if (opts.sort === 'name_desc') {
    out = [...out].sort((a, b) => b.name.localeCompare(a.name));
  } else if (opts.sort === 'sla_asc') {
    out = [...out].sort((a, b) => a.slaMinutes - b.slaMinutes);
  } else if (opts.sort === 'sla_desc') {
    out = [...out].sort((a, b) => b.slaMinutes - a.slaMinutes);
  } else if (opts.sort === 'radius_asc') {
    out = [...out].sort((a, b) => a.radiusKm - b.radiusKm);
  } else if (opts.sort === 'radius_desc') {
    out = [...out].sort((a, b) => b.radiusKm - a.radiusKm);
  } else if (opts.sort === 'fee_asc') {
    out = [...out].sort((a, b) => a.deliveryFeePaisa - b.deliveryFeePaisa);
  } else if (opts.sort === 'fee_desc') {
    out = [...out].sort((a, b) => b.deliveryFeePaisa - a.deliveryFeePaisa);
  } else if (opts.sort === 'slug_asc') {
    out = [...out].sort((a, b) => a.slug.localeCompare(b.slug));
  } else if (opts.sort === 'slug_desc') {
    out = [...out].sort((a, b) => b.slug.localeCompare(a.slug));
  } else if (opts.sort === 'currency_asc') {
    out = [...out].sort((a, b) => a.currency.localeCompare(b.currency));
  } else if (opts.sort === 'currency_desc') {
    out = [...out].sort((a, b) => b.currency.localeCompare(a.currency));
  } else if (opts.sort === 'timezone_asc') {
    out = [...out].sort((a, b) => a.timezone.localeCompare(b.timezone));
  } else if (opts.sort === 'timezone_desc') {
    out = [...out].sort((a, b) => b.timezone.localeCompare(a.timezone));
  } else if (opts.sort === 'freeDelivery_asc') {
    // Stage 477
    out = [...out].sort((a, b) => a.freeDeliveryAbovePaisa - b.freeDeliveryAbovePaisa);
  } else if (opts.sort === 'freeDelivery_desc') {
    out = [...out].sort((a, b) => b.freeDeliveryAbovePaisa - a.freeDeliveryAbovePaisa);
  }
  if (opts.offset !== undefined) {
    const off = Math.floor(Number(opts.offset));
    if (Number.isFinite(off) && off > 0) {
      out = out.slice(Math.min(10_000, off));
    }
  }
  if (opts.limit !== undefined) {
    const n = Math.floor(Number(opts.limit));
    if (Number.isFinite(n) && n >= 1) {
      out = out.slice(0, Math.min(50, n));
    }
  }
  return out;
}

export async function getCity(
  slug: string,
  deps: ConfigServiceDeps = {},
): Promise<CityConfig> {
  const key = slug.trim().toLowerCase();
  const base = DEFAULT_CITIES.find((c) => c.slug === key);
  if (!base) throw notFound('City');
  return resolveCity({ ...base }, deps);
}

async function resolveCity(base: CityConfig, deps: ConfigServiceDeps): Promise<CityConfig> {
  if (!deps.kv) return base;
  try {
    const raw = await deps.kv.get(REDIS_CITY_KEY(base.slug));
    if (!raw) return base;
    const partial = JSON.parse(raw) as Partial<CityConfig>;
    return mergeCity(base, partial);
  } catch {
    return base;
  }
}

/** Admin hot-update: merge whitelisted fields into the city's Redis overlay. */
export async function updateCity(
  slug: string,
  patch: UpdateCityInput,
  deps: ConfigServiceDeps = {},
): Promise<CityConfig> {
  const key = slug.trim().toLowerCase();
  await getCity(key, deps); // throws notFound for unknown cities
  if (!deps.kv?.set) {
    throw conflict('City writes not configured', { code: 'CITY_NOT_WRITABLE' });
  }
  // Validate caller values even for internal service calls (not only HTTP).
  const safePatch = validatedCityOverlay(patch);
  let overlay: UpdateCityInput = {};
  try {
    const raw = await deps.kv.get(REDIS_CITY_KEY(key));
    if (raw) overlay = validatedCityOverlay(JSON.parse(raw));
  } catch {
    // Corrupt or unknown overlay fields are not carried into the next write.
  }
  const next = { ...overlay, ...safePatch };
  // A radius change alters the city-anchor coverage even though the city
  // config itself is stored outside the GeoHash bucket index.
  if (safePatch.radiusKm !== undefined) await markStoreGeoIndexDirty(deps);
  await deps.kv.set(REDIS_CITY_KEY(key), JSON.stringify(next));
  return getCity(key, deps);
}

type FlagOverlayMap = Record<string, boolean | Partial<FeatureFlag>>;

/** Local cache of the DB flag rows (FEATURE_FLAGS.md: local cache, 60s TTL). */
const FLAG_CACHE_MS = 60_000;
let flagCache: { at: number; rows: Map<string, Partial<FeatureFlag>> } | null = null;

function rowToFlag(row: {
  key: string;
  enabled: boolean;
  killSwitch: boolean;
  rolloutPercentage: number;
  userIds: string[];
  cohorts: string[];
  devices: string[];
  geoAreas: { lat: number; lng: number; radiusKm: number }[] | null;
  afterDate: Date | null;
}): Partial<FeatureFlag> {
  return {
    enabled: row.enabled,
    killSwitch: row.killSwitch,
    rolloutPercentage: row.rolloutPercentage,
    userIds: row.userIds,
    cohorts: row.cohorts,
    ...(row.devices?.length ? { devices: row.devices } : {}),
    ...(row.geoAreas?.length ? { geoAreas: row.geoAreas } : {}),
    ...(row.afterDate ? { afterDate: row.afterDate.toISOString() } : {}),
  };
}

/** Postgres source-of-truth rows, cached in-process for 60s. */
async function loadDbFlagRows(deps: ConfigServiceDeps): Promise<Map<string, Partial<FeatureFlag>>> {
  if (!deps.prisma) return new Map();
  const now = Date.now();
  if (flagCache && now - flagCache.at < FLAG_CACHE_MS) return flagCache.rows;
  try {
    const findMany = deps.prisma.featureFlag.findMany as () => Promise<
      {
        key: string;
        enabled: boolean;
        killSwitch: boolean;
        rolloutPercentage: number;
        userIds: string[];
        cohorts: string[];
        devices: string[];
        geoAreas: { lat: number; lng: number; radiusKm: number }[] | null;
        afterDate: Date | null;
      }[]
    >;
    const rows = await findMany();
    flagCache = { at: now, rows: new Map(rows.map((r) => [r.key, rowToFlag(r)])) };
  } catch {
    // DB down → degrade to defaults + Redis overlay
    flagCache = { at: now, rows: new Map() };
  }
  return flagCache.rows;
}

/** Test/hot-reload hook — drop the in-process flag cache. */
export function resetFlagCache(): void {
  flagCache = null;
}

async function loadFlagOverlay(deps: ConfigServiceDeps): Promise<FlagOverlayMap> {
  const overlay: FlagOverlayMap = {};
  for (const [key, row] of await loadDbFlagRows(deps)) overlay[key] = row;
  if (deps.kv) {
    try {
      const raw = await deps.kv.get(REDIS_FLAGS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          // Redis overlay is the legacy emergency layer — wins over DB rows.
          for (const [k, v] of Object.entries(parsed as FlagOverlayMap)) overlay[k] = v;
        }
      }
    } catch {
      // fall through
    }
  }
  return overlay;
}

/** Deterministic 32-bit hash (FNV-1a) — stable per (flag, userId) bucketing. */
function fnv1a(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Rollout + targeting evaluation (FEATURE_FLAGS.md): killSwitch → afterDate →
 * userIds allowlist → cohort match → rolloutPercentage bucket → enabled.
 */
export function evaluateFlag(
  flag: FeatureFlag,
  ctx: FlagEvalContext = {},
): boolean {
  if (flag.killSwitch) return false;
  if (flag.afterDate && Date.now() >= Date.parse(flag.afterDate)) return true;
  if (flag.userIds?.includes(ctx.userId ?? '')) return true;
  if (ctx.cohorts?.some((c) => flag.cohorts?.includes(c))) return true;
  if (flag.devices?.includes(ctx.device ?? '')) return true;
  const geo = ctx.geo;
  if (
    geo &&
    flag.geoAreas?.some(
      (a) => haversineKm(geo, { lat: a.lat, lng: a.lng }) <= a.radiusKm,
    )
  ) {
    return true;
  }
  const pct = flag.rolloutPercentage ?? 100;
  if (pct >= 100) return flag.enabled;
  if (pct <= 0 || !ctx.userId) return false; // cannot bucket without a user
  return flag.enabled && fnv1a(`${flag.key}:${ctx.userId}`) % 100 < pct;
}

export interface ListFlagsOpts {
  /** Stage 70: when set, filter by enabled state. */
  enabled?: boolean;
  /** Stage 72: key/description contains (case-insensitive). */
  q?: string;
  /** Stage 104: max flags (1–100). */
  limit?: number;
  /** Stage 114: skip N flags. */
  offset?: number;
  /** Stage 129: filter by killSwitch. */
  killSwitch?: boolean;
  /** Stage 135/235/255: sort by key, description, or enabled. */
  sort?:
    | 'key_asc'
    | 'key_desc'
    | 'description_asc'
    | 'description_desc'
    | 'enabled_asc'
    | 'enabled_desc';
  /** Stage 145: key startsWith. */
  keyPrefix?: string;
  /** Stage 181: key endsWith. */
  keySuffix?: string;
  /** Stage 195: description startsWith (case-insensitive). */
  descriptionPrefix?: string;
  /** Stage 215: description endsWith. */
  descriptionSuffix?: string;
  /** Stage 275: exact key match */
  key?: string;
  /** Stage 295: exclude exact key */
  excludeKey?: string;
  /** Stage 315 */
  excludeKeyPrefix?: string;
  /** Stage 335 */
  excludeKeySuffix?: string;
  /** Stage 355 */
  excludeKeyContains?: string;
  /** Stage 375 */
  excludeDescriptionContains?: string;
  /** Stage 395 */
  excludeDescriptionPrefix?: string;
  /** Stage 405 for cities currency - flags: excludeDescriptionSuffix */
  excludeDescriptionSuffix?: string;
  /** Stage 415 */
  keyContains?: string;
  /** Stage 435 */
  descriptionContains?: string;
  /** Stage 455: exact description match */
  description?: string;
  /** Stage 516: exclude exact description */
  excludeDescription?: string;
}

export async function listFlags(
  deps: ConfigServiceDeps = {},
  opts: ListFlagsOpts = {},
): Promise<FeatureFlag[]> {
  const overlay = await loadFlagOverlay(deps);
  let all = cloneFlagDefaults().map((base) => mergeFlag(base, overlay[base.key]));
  if (opts.enabled !== undefined) {
    all = all.filter((f) => f.enabled === opts.enabled);
  }
  // Stage 275
  if (opts.key) {
    const k = opts.key.trim();
    if (k) all = all.filter((f) => f.key === k);
  }
  // Stage 295
  if (!opts.key && opts.excludeKey) {
    const k = opts.excludeKey.trim();
    if (k) all = all.filter((f) => f.key !== k);
  }
  // Stage 315
  if (!opts.key && !opts.excludeKey && opts.excludeKeyPrefix) {
    const pref = opts.excludeKeyPrefix.trim().toLowerCase();
    if (pref) all = all.filter((f) => !f.key.toLowerCase().startsWith(pref));
  }
  // Stage 335
  if (!opts.key && !opts.excludeKey && !opts.excludeKeyPrefix && opts.excludeKeySuffix) {
    const suf = opts.excludeKeySuffix.trim().toLowerCase();
    if (suf) all = all.filter((f) => !f.key.toLowerCase().endsWith(suf));
  }
  // Stage 355
  if (
    !opts.key &&
    !opts.excludeKey &&
    !opts.excludeKeyPrefix &&
    !opts.excludeKeySuffix &&
    opts.excludeKeyContains
  ) {
    const sub = opts.excludeKeyContains.trim().toLowerCase();
    if (sub) all = all.filter((f) => !f.key.toLowerCase().includes(sub));
  }
  // Stage 375
  if (opts.excludeDescriptionContains) {
    const sub = opts.excludeDescriptionContains.trim().toLowerCase();
    if (sub) all = all.filter((f) => !f.description.toLowerCase().includes(sub));
  }
  // Stage 395
  if (!opts.descriptionPrefix && opts.excludeDescriptionPrefix) {
    const pref = opts.excludeDescriptionPrefix.trim().toLowerCase();
    if (pref) all = all.filter((f) => !f.description.toLowerCase().startsWith(pref));
  }
  // Stage 405-flags
  if (!opts.descriptionPrefix && !opts.descriptionSuffix && !opts.excludeDescriptionPrefix && opts.excludeDescriptionSuffix) {
    const suf = opts.excludeDescriptionSuffix.trim().toLowerCase();
    if (suf) all = all.filter((f) => !f.description.toLowerCase().endsWith(suf));
  }
  // Stage 415
  if (!opts.key && !opts.keyPrefix && !opts.keySuffix && opts.keyContains) {
    const sub = opts.keyContains.trim().toLowerCase();
    if (sub) all = all.filter((f) => f.key.toLowerCase().includes(sub));
  }
  // Stage 435
  if (
    !opts.descriptionPrefix &&
    !opts.descriptionSuffix &&
    opts.descriptionContains
  ) {
    const sub = opts.descriptionContains.trim().toLowerCase();
    if (sub) all = all.filter((f) => f.description.toLowerCase().includes(sub));
  }
  // Stage 455
  if (opts.description) {
    const d = opts.description.trim().toLowerCase();
    if (d) all = all.filter((f) => f.description.toLowerCase() === d);
  }
  // Stage 516
  if (opts.excludeDescription) {
    const d = opts.excludeDescription.trim().toLowerCase();
    if (d) all = all.filter((f) => f.description.toLowerCase() !== d);
  }
  // Stage 129
  if (opts.killSwitch !== undefined) {
    all = all.filter((f) => f.killSwitch === opts.killSwitch);
  }
  const q = opts.q?.trim().toLowerCase() ?? '';
  if (q) {
    all = all.filter(
      (f) =>
        f.key.toLowerCase().includes(q) || f.description.toLowerCase().includes(q),
    );
  }
  // Stage 145
  if (opts.keyPrefix) {
    const pref = opts.keyPrefix.trim().toLowerCase();
    if (pref) {
      all = all.filter((f) => f.key.toLowerCase().startsWith(pref));
    }
  }
  // Stage 181
  if (opts.keySuffix) {
    const suf = opts.keySuffix.trim().toLowerCase();
    if (suf) {
      all = all.filter((f) => f.key.toLowerCase().endsWith(suf));
    }
  }
  // Stage 195
  if (opts.descriptionPrefix) {
    const pref = opts.descriptionPrefix.trim().toLowerCase();
    if (pref) {
      all = all.filter((f) => f.description.toLowerCase().startsWith(pref));
    }
  }
  // Stage 215
  if (opts.descriptionSuffix) {
    const suf = opts.descriptionSuffix.trim().toLowerCase();
    if (suf) {
      all = all.filter((f) => f.description.toLowerCase().endsWith(suf));
    }
  }
  // Stage 135/235
  if (opts.sort === 'key_asc') {
    all = [...all].sort((a, b) => a.key.localeCompare(b.key));
  } else if (opts.sort === 'key_desc') {
    all = [...all].sort((a, b) => b.key.localeCompare(a.key));
  } else if (opts.sort === 'description_asc') {
    all = [...all].sort((a, b) => a.description.localeCompare(b.description));
  } else if (opts.sort === 'description_desc') {
    all = [...all].sort((a, b) => b.description.localeCompare(a.description));
  } else if (opts.sort === 'enabled_asc') {
    all = [...all].sort((a, b) => Number(a.enabled) - Number(b.enabled));
  } else if (opts.sort === 'enabled_desc') {
    all = [...all].sort((a, b) => Number(b.enabled) - Number(a.enabled));
  }
  if (opts.offset !== undefined) {
    const off = Math.floor(Number(opts.offset));
    if (Number.isFinite(off) && off > 0) {
      all = all.slice(Math.min(10_000, off));
    }
  }
  if (opts.limit !== undefined) {
    const n = Math.floor(Number(opts.limit));
    if (Number.isFinite(n) && n >= 1) {
      all = all.slice(0, Math.min(100, n));
    }
  }
  return all;
}

export async function getFlag(
  key: string,
  deps: ConfigServiceDeps = {},
): Promise<FeatureFlag> {
  const k = key.trim();
  const base = DEFAULT_FLAGS.find((f) => f.key === k);
  if (!base) throw notFound('Feature flag');
  const overlay = await loadFlagOverlay(deps);
  return mergeFlag({ ...base }, overlay[base.key]);
}

/** Convenience for server-side checks. */
export async function isFlagEnabled(
  key: string,
  deps: ConfigServiceDeps = {},
  ctx: FlagEvalContext = {},
): Promise<boolean> {
  try {
    const f = await getFlag(key, deps);
    return evaluateFlag(f, ctx);
  } catch {
    return false;
  }
}

/**
 * Stage 5 admin: merge patch into Redis `faltu:flags` overlay and return effective flag.
 * Requires `kv.set`. Unknown keys 404. Empty patch 400.
 */
export async function updateFlag(
  key: string,
  patch: UpdateFlagInput,
  deps: ConfigServiceDeps = {},
): Promise<FeatureFlag> {
  const k = key.trim();
  if (!DEFAULT_FLAGS.some((f) => f.key === k)) throw notFound('Feature flag');
  const hasPatch =
    patch.enabled !== undefined ||
    patch.killSwitch !== undefined ||
    patch.rolloutPercentage !== undefined ||
    patch.userIds !== undefined ||
    patch.cohorts !== undefined ||
    patch.devices !== undefined ||
    patch.geoAreas !== undefined ||
    patch.afterDate !== undefined;
  if (!hasPatch) throw badRequest('at least one field required');
  if (!deps.kv?.set) {
    throw conflict('Flag writes not configured', { code: 'FLAGS_NOT_WRITABLE' });
  }

  const overlay = await loadFlagOverlay(deps);
  const prev = overlay[k];
  const prevObj: Partial<FeatureFlag> =
    typeof prev === 'boolean' ? { enabled: prev } : prev && typeof prev === 'object' ? { ...prev } : {};

  const next: Partial<FeatureFlag> = { ...prevObj };
  if (patch.enabled !== undefined) next.enabled = patch.enabled;
  if (patch.killSwitch !== undefined) next.killSwitch = patch.killSwitch;
  if (patch.rolloutPercentage !== undefined) next.rolloutPercentage = patch.rolloutPercentage;
  if (patch.userIds !== undefined) next.userIds = patch.userIds;
  if (patch.cohorts !== undefined) next.cohorts = patch.cohorts;
  if (patch.devices !== undefined) next.devices = patch.devices;
  if (patch.geoAreas !== undefined) next.geoAreas = patch.geoAreas;
  if (patch.afterDate !== undefined) next.afterDate = patch.afterDate;

  // Postgres is the durable source of truth; Redis overlay stays as the hot
  // path + legacy emergency layer. Write both so they agree.
  if (deps.prisma) {
    const afterDate = next.afterDate ? new Date(next.afterDate) : null;
    const upsert = deps.prisma.featureFlag.upsert as (args: {
      where: { key: string };
      create: object;
      update: object;
    }) => Promise<unknown>;
    await upsert({
      where: { key: k },
      create: {
        key: k,
        description: DEFAULT_FLAGS.find((f) => f.key === k)?.description,
        enabled: next.enabled ?? true,
        killSwitch: next.killSwitch ?? false,
        rolloutPercentage: next.rolloutPercentage ?? 100,
        userIds: next.userIds ?? [],
        cohorts: next.cohorts ?? [],
        devices: next.devices ?? [],
        geoAreas: next.geoAreas ?? [],
        afterDate,
      },
      update: {
        enabled: next.enabled,
        killSwitch: next.killSwitch,
        rolloutPercentage: next.rolloutPercentage,
        userIds: next.userIds,
        cohorts: next.cohorts,
        devices: next.devices,
        geoAreas: next.geoAreas,
        afterDate,
      },
    });
    flagCache = null; // invalidate local cache
  }

  overlay[k] = next;
  await deps.kv.set(REDIS_FLAGS_KEY, JSON.stringify(overlay));
  try {
    await deps.pub?.publish(FLAG_INVALIDATE_CHANNEL, JSON.stringify({ key: k }));
  } catch {
    // pub failure never fails the admin write
  }
  return getFlag(k, deps);
}

function clonePromoDefaults(): PromoCode[] {
  return DEFAULT_PROMOS.map((p) => ({ ...p }));
}

type PromoOverlayMap = Record<string, Partial<PromoCode> | boolean>;

async function loadPromoOverlay(deps: ConfigServiceDeps): Promise<PromoOverlayMap> {
  if (!deps.kv) return {};
  try {
    const raw = await deps.kv.get(REDIS_PROMOS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as PromoOverlayMap;
  } catch {
    return {};
  }
}

const PROMO_KINDS = new Set<PromoKind>([
  'free_delivery',
  'fixed_discount',
  'percent_discount',
]);

function mergePromo(
  base: PromoCode,
  overlay: boolean | Partial<PromoCode> | undefined,
): PromoCode {
  if (overlay === undefined) return { ...base };
  if (typeof overlay === 'boolean') return { ...base, enabled: overlay };
  const kind =
    overlay.kind && PROMO_KINDS.has(overlay.kind as PromoKind)
      ? (overlay.kind as PromoKind)
      : base.kind;
  return {
    ...base,
    ...overlay,
    code: base.code,
    kind,
    discountPercent: Math.max(0, Math.min(100, overlay.discountPercent ?? base.discountPercent)),
    discountPaisa: Math.max(0, overlay.discountPaisa ?? base.discountPaisa),
  };
}

export interface ListPromosOpts {
  /**
   * Stage 66: when true, include disabled promos.
   * Default false — only enabled (Stage 15 behavior).
   */
  includeDisabled?: boolean;
  /** Stage 73: code/description contains (case-insensitive). */
  q?: string;
  /** Stage 78: filter by promo kind. */
  kind?: PromoKind;
  /** Stage 105: max promos (1–100). */
  limit?: number;
  /** Stage 115: skip N promos. */
  offset?: number;
  /** Stage 134/265: sort by code or kind. */
  sort?: 'code_asc' | 'code_desc' | 'kind_asc' | 'kind_desc';
  /** Stage 144: fixed discount floor (discountPaisa ≥). */
  minDiscountPaisa?: number;
  /** Stage 154: discountPaisa ≤. */
  maxDiscountPaisa?: number;
  /** Stage 164: discountPercent ≥ */
  minDiscountPercent?: number;
  /** Stage 175: code startsWith (case-insensitive) */
  codePrefix?: string;
  /** Stage 491: exact code (case-insensitive) */
  code?: string;
  /** Stage 501 */
  excludeCode?: string;
  /** Stage 184 */
  maxDiscountPercent?: number;
  /** Stage 205 */
  codeSuffix?: string;
  /** Stage 225: discountPercent > 0 */
  hasPercentDiscount?: boolean;
  /** Stage 245: discountPaisa > 0 */
  hasFixedDiscount?: boolean;
  /** Stage 284 */
  excludeKind?: PromoKind;
  /** Stage 304: kind startsWith (ignored when kind/excludeKind set) */
  kindPrefix?: string;
  /** Stage 324 */
  excludeCodePrefix?: string;
  /** Stage 344 */
  excludeCodeSuffix?: string;
  /** Stage 364 */
  excludeKindPrefix?: string;
  /** Stage 384 */
  excludeKindSuffix?: string;
  /** Stage 404 */
  excludeCodeContains?: string;
  /** Stage 424 */
  codeContains?: string;
  kindContains?: string;
  /** Stage 444 */
  descriptionContains?: string;
  /** Stage 482 */
  description?: string;
}

export async function listPromos(
  deps: ConfigServiceDeps = {},
  opts: ListPromosOpts = {},
): Promise<PromoCode[]> {
  const overlay = await loadPromoOverlay(deps);
  let all = clonePromoDefaults().map((base) =>
    mergePromo(base, overlay[base.code] ?? overlay[base.code.toUpperCase()]),
  );
  if (!opts.includeDisabled) {
    all = all.filter((p) => p.enabled);
  }
  const q = opts.q?.trim().toLowerCase() ?? '';
  if (q) {
    all = all.filter(
      (p) =>
        p.code.toLowerCase().includes(q) || p.description.toLowerCase().includes(q),
    );
  }
  if (opts.kind) {
    all = all.filter((p) => p.kind === opts.kind);
  }
  // Stage 491
  if (opts.code) {
    const c = opts.code.trim().toLowerCase();
    if (c) all = all.filter((p) => p.code.toLowerCase() === c);
  }
  // Stage 501
  if (opts.excludeCode) {
    const c = opts.excludeCode.trim().toLowerCase();
    if (c) all = all.filter((p) => p.code.toLowerCase() !== c);
  }
  // Stage 284
  if (opts.excludeKind) {
    all = all.filter((p) => p.kind !== opts.excludeKind);
  }
  // Stage 304
  if (!opts.kind && !opts.excludeKind && opts.kindPrefix) {
    const pref = opts.kindPrefix.trim().toLowerCase();
    if (pref) all = all.filter((p) => p.kind.toLowerCase().startsWith(pref));
  }
  // Stage 364
  if (!opts.kind && !opts.excludeKind && !opts.kindPrefix && opts.excludeKindPrefix) {
    const pref = opts.excludeKindPrefix.trim().toLowerCase();
    if (pref) all = all.filter((p) => !p.kind.toLowerCase().startsWith(pref));
  }
  // Stage 384
  if (
    !opts.kind &&
    !opts.excludeKind &&
    !opts.kindPrefix &&
    !opts.excludeKindPrefix &&
    opts.excludeKindSuffix
  ) {
    const suf = opts.excludeKindSuffix.trim().toLowerCase();
    if (suf) all = all.filter((p) => !p.kind.toLowerCase().endsWith(suf));
  }
  // Stage 404
  if (
    !opts.codePrefix &&
    !opts.codeSuffix &&
    !opts.excludeCodePrefix &&
    !opts.excludeCodeSuffix &&
    opts.excludeCodeContains
  ) {
    const sub = opts.excludeCodeContains.trim().toUpperCase();
    if (sub) all = all.filter((p) => !p.code.toUpperCase().includes(sub));
  }
  // Stage 424
  if (!opts.codePrefix && !opts.codeSuffix && opts.codeContains) {
    const sub = opts.codeContains.trim().toUpperCase();
    if (sub) all = all.filter((p) => p.code.toUpperCase().includes(sub));
  }
  if (!opts.kind && !opts.kindPrefix && opts.kindContains) {
    const sub = opts.kindContains.trim().toLowerCase();
    if (sub) all = all.filter((p) => p.kind.toLowerCase().includes(sub));
  }
  // Stage 444
  if (opts.descriptionContains) {
    const sub = opts.descriptionContains.trim().toLowerCase();
    if (sub) all = all.filter((p) => p.description.toLowerCase().includes(sub));
  }
  // Stage 175
  if (opts.codePrefix) {
    const pref = opts.codePrefix.trim().toUpperCase();
    if (pref) {
      all = all.filter((p) => p.code.toUpperCase().startsWith(pref));
    }
  // Stage 482
  if (opts.description) {
    const d = opts.description.trim().toLowerCase();
    if (d) all = all.filter((p) => p.description.toLowerCase() === d);
  }
  }
  // Stage 324
  if (!opts.codePrefix && opts.excludeCodePrefix) {
    const pref = opts.excludeCodePrefix.trim().toUpperCase();
    if (pref) all = all.filter((p) => !p.code.toUpperCase().startsWith(pref));
  }
  // Stage 344
  if (!opts.codePrefix && !opts.excludeCodePrefix && !opts.codeSuffix && opts.excludeCodeSuffix) {
    const suf = opts.excludeCodeSuffix.trim().toUpperCase();
    if (suf) all = all.filter((p) => !p.code.toUpperCase().endsWith(suf));
  }
  // Stage 205
  if (opts.codeSuffix) {
    const suf = opts.codeSuffix.trim().toUpperCase();
    if (suf) {
      all = all.filter((p) => p.code.toUpperCase().endsWith(suf));
    }
  }
  // Stage 225
  if (opts.hasPercentDiscount === true) {
    all = all.filter((p) => p.discountPercent > 0);
  } else if (opts.hasPercentDiscount === false) {
    all = all.filter((p) => !(p.discountPercent > 0));
  }
  // Stage 245
  if (opts.hasFixedDiscount === true) {
    all = all.filter((p) => p.discountPaisa > 0);
  } else if (opts.hasFixedDiscount === false) {
    all = all.filter((p) => !(p.discountPaisa > 0));
  }
  // Stage 144
  if (opts.minDiscountPaisa !== undefined) {
    const min = Math.floor(Number(opts.minDiscountPaisa));
    if (Number.isFinite(min) && min >= 0) {
      all = all.filter((p) => p.discountPaisa >= min);
    }
  }
  // Stage 154
  if (opts.maxDiscountPaisa !== undefined) {
    const max = Math.floor(Number(opts.maxDiscountPaisa));
    if (Number.isFinite(max) && max >= 0) {
      all = all.filter((p) => p.discountPaisa <= max);
    }
  }
  // Stage 164
  if (opts.minDiscountPercent !== undefined) {
    const min = Number(opts.minDiscountPercent);
    if (Number.isFinite(min) && min >= 0) {
      all = all.filter((p) => p.discountPercent >= min);
    }
  }
  // Stage 184
  if (opts.maxDiscountPercent !== undefined) {
    const max = Number(opts.maxDiscountPercent);
    if (Number.isFinite(max) && max >= 0) {
      all = all.filter((p) => p.discountPercent <= max);
    }
  }
  // Stage 134/265
  if (opts.sort === 'code_asc') {
    all = [...all].sort((a, b) => a.code.localeCompare(b.code));
  } else if (opts.sort === 'code_desc') {
    all = [...all].sort((a, b) => b.code.localeCompare(a.code));
  } else if (opts.sort === 'kind_asc') {
    all = [...all].sort((a, b) => a.kind.localeCompare(b.kind));
  } else if (opts.sort === 'kind_desc') {
    all = [...all].sort((a, b) => b.kind.localeCompare(a.kind));
  }
  if (opts.offset !== undefined) {
    const off = Math.floor(Number(opts.offset));
    if (Number.isFinite(off) && off > 0) {
      all = all.slice(Math.min(10_000, off));
    }
  }
  if (opts.limit !== undefined) {
    const n = Math.floor(Number(opts.limit));
    if (Number.isFinite(n) && n >= 1) {
      all = all.slice(0, Math.min(100, n));
    }
  }
  return all;
}

export async function getPromo(
  code: string,
  deps: ConfigServiceDeps = {},
): Promise<PromoCode> {
  const k = code.trim().toUpperCase();
  if (!k) throw badRequest('promo code required');
  const base = DEFAULT_PROMOS.find((p) => p.code === k);
  if (!base) throw notFound('Promo');
  const overlay = await loadPromoOverlay(deps);
  const promo = mergePromo({ ...base }, overlay[k] ?? overlay[base.code]);
  if (!promo.enabled) throw notFound('Promo');
  return promo;
}

export interface ResolvedPromo {
  code: string;
  kind: PromoCode['kind'];
  description: string;
  /** Paisa off subtotal (0 for free_delivery; computed for percent). */
  discountPaisa: number;
  /** Stage 16: percent 0–100 (0 if not percent kind). */
  discountPercent: number;
  freeDelivery: boolean;
  minSubtotalPaisa: number;
}

/**
 * Stage 15–16: validate promo against subtotal; throw 409 if invalid/min not met.
 */
export async function resolvePromo(
  code: string,
  subtotalPaisa: number,
  deps: ConfigServiceDeps = {},
): Promise<ResolvedPromo> {
  const promo = await getPromo(code, deps);
  if (subtotalPaisa < promo.minSubtotalPaisa) {
    throw conflict(
      `Promo ${promo.code} requires minimum subtotal ${promo.minSubtotalPaisa} paisa`,
      {
        code: 'PROMO_MIN_SUBTOTAL',
        promoCode: promo.code,
        minSubtotalPaisa: promo.minSubtotalPaisa,
        subtotalPaisa,
      },
    );
  }
  if (promo.kind === 'free_delivery') {
    return {
      code: promo.code,
      kind: promo.kind,
      description: promo.description,
      discountPaisa: 0,
      discountPercent: 0,
      freeDelivery: true,
      minSubtotalPaisa: promo.minSubtotalPaisa,
    };
  }
  if (promo.kind === 'percent_discount') {
    const pct = Math.max(0, Math.min(100, promo.discountPercent));
    const discountPaisa = Math.min(
      Math.max(0, subtotalPaisa),
      Math.floor((Math.max(0, subtotalPaisa) * pct) / 100),
    );
    return {
      code: promo.code,
      kind: promo.kind,
      description: promo.description,
      discountPaisa,
      discountPercent: pct,
      freeDelivery: false,
      minSubtotalPaisa: promo.minSubtotalPaisa,
    };
  }
  const discountPaisa = Math.min(
    Math.max(0, promo.discountPaisa),
    Math.max(0, subtotalPaisa),
  );
  return {
    code: promo.code,
    kind: promo.kind,
    description: promo.description,
    discountPaisa,
    discountPercent: 0,
    freeDelivery: false,
    minSubtotalPaisa: promo.minSubtotalPaisa,
  };
}

/**
 * Stage 16 admin: merge patch into Redis `faltu:promos` for a known code.
 */
export async function updatePromo(
  code: string,
  patch: UpdatePromoInput,
  deps: ConfigServiceDeps = {},
): Promise<PromoCode> {
  const k = code.trim().toUpperCase();
  if (!DEFAULT_PROMOS.some((p) => p.code === k)) throw notFound('Promo');
  if (
    patch.enabled === undefined &&
    patch.description === undefined &&
    patch.discountPaisa === undefined &&
    patch.discountPercent === undefined &&
    patch.minSubtotalPaisa === undefined &&
    patch.kind === undefined
  ) {
    throw badRequest('at least one promo field required');
  }
  if (patch.kind !== undefined && !PROMO_KINDS.has(patch.kind)) {
    throw badRequest('invalid promo kind');
  }
  if (
    patch.discountPercent !== undefined &&
    (!Number.isInteger(patch.discountPercent) ||
      patch.discountPercent < 0 ||
      patch.discountPercent > 100)
  ) {
    throw badRequest('discountPercent must be integer 0–100');
  }
  if (
    patch.discountPaisa !== undefined &&
    (!Number.isInteger(patch.discountPaisa) || patch.discountPaisa < 0)
  ) {
    throw badRequest('discountPaisa must be non-negative integer');
  }
  if (!deps.kv?.set) {
    throw conflict('Promo writes not configured', { code: 'PROMOS_NOT_WRITABLE' });
  }

  const overlay = await loadPromoOverlay(deps);
  const prev = overlay[k];
  const prevObj: Partial<PromoCode> =
    typeof prev === 'boolean' ? { enabled: prev } : prev && typeof prev === 'object' ? { ...prev } : {};
  const next: Partial<PromoCode> = { ...prevObj, ...patch };
  overlay[k] = next;
  await deps.kv.set(REDIS_PROMOS_KEY, JSON.stringify(overlay));
  // getPromo hides disabled as 404 — for admin update, merge and return even if disabled
  const base = DEFAULT_PROMOS.find((p) => p.code === k)!;
  return mergePromo({ ...base }, overlay[k]);
}


/** Inclusive open, exclusive close; handles overnight windows (close < open). */
export function isOpenAt(
  openLocal: string,
  closeLocal: string,
  now: Date,
  timeZone: string | undefined,
): boolean {
  // Bad city hours or timezone cannot authorize order intake.
  // Explicit 00:00–00:00 remains a documented 24-hour schedule.
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(openLocal) ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(closeLocal) ||
      !Number.isFinite(now.getTime()) ||
      typeof timeZone !== 'string' || !timeZone.trim()) return false;
  const openM = hmToMinutes(openLocal);
  const closeM = hmToMinutes(closeLocal);
  if (openM == null || closeM == null) return false;
  let nowM: number | null;
  try {
    nowM = hmToMinutes(localTimeHm(now, timeZone));
  } catch {
    return false;
  }
  if (nowM == null) return false;
  if (openM === closeM) return true; // 24h
  if (closeM > openM) return nowM >= openM && nowM < closeM;
  // overnight e.g. 22:00–06:00
  return nowM >= openM || nowM < closeM;
}

export interface CheckServiceabilityOpts {
  lat: number;
  lng: number;
  /** Optional filter to one city slug. */
  citySlug?: string;
  /** Optional filter to city whose defaultStoreId matches. */
  storeId?: string;
  now?: Date;
}

export interface StoreGeo {
  storeId: string;
  lat: number;
  lng: number;
  radiusKm: number | null;
  citySlug?: string | null;
}

function storeApi(deps: ConfigServiceDeps): NonNullable<ConfigServiceDeps['prisma']>['store'] | undefined {
  return deps.prisma?.store;
}

/**
 * SERVICEABILITY.md — per-store coordinates replace the city anchor.
 * An outlet radius can narrow the linked city's delivery area.
 */
export async function setStoreGeo(
  storeId: string,
  geo: { lat: number; lng: number; radiusKm?: number; citySlug?: string },
  deps: ConfigServiceDeps = {},
): Promise<StoreGeo> {
  const api = storeApi(deps);
  if (!api) throw conflict('Store geo store not configured', { code: 'GEO_STORE_UNCONFIGURED' });
  const { lat, lng } = geo;
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    throw badRequest('lat must be between -90 and 90');
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    throw badRequest('lng must be between -180 and 180');
  }
  const radiusKm = geo.radiusKm ?? null;
  if (radiusKm !== null && (!Number.isFinite(radiusKm) || radiusKm <= 0 || radiusKm > 100)) {
    throw badRequest('radiusKm must be > 0 and ≤ 100');
  }
  const citySlug = geo.citySlug?.trim().toLowerCase();
  if (geo.citySlug !== undefined) {
    if (!citySlug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(citySlug)) {
      throw badRequest('citySlug must be a lowercase city slug');
    }
    // Do not persist a city association that cannot resolve to current city config.
    await getCity(citySlug, deps);
  }
  // Coordinates/radius/city ownership are authoritative; force full-scan serviceability
  // until the coverage index has been rebuilt from the new topology.
  await markStoreGeoIndexDirty(deps);
  const data: Record<string, unknown> = { lat, lng };
  if (radiusKm !== null) data['radiusKm'] = radiusKm;
  if (citySlug !== undefined) data['citySlug'] = citySlug;
  const updated = await (api.update as (a: object) => Promise<{ id: string; citySlug?: string | null }>)({
    where: { id: storeId },
    data,
  });
  if (!updated) {
    throw notFound(`Store not found: ${storeId}`);
  }
  return {
    storeId,
    lat,
    lng,
    radiusKm,
    citySlug: updated.citySlug ?? citySlug ?? null,
  };
}

/**
 * Per-store serviceability override for a store (null = none configured).
 */
export async function storeGeoOf(
  storeId: string,
  deps: ConfigServiceDeps = {},
): Promise<StoreGeo | null> {
  const api = storeApi(deps);
  if (!api) return null;
  const row = await (api.findUnique as (a: object) => Promise<{
    id: string;
    lat: number | null;
    lng: number | null;
    radiusKm: number | null;
    citySlug: string | null;
  } | null>)({ where: { id: storeId } });
  if (!row || row.lat == null || row.lng == null) return null;
  return {
    storeId: row.id,
    lat: row.lat,
    lng: row.lng,
    radiusKm: row.radiusKm,
    citySlug: row.citySlug,
  };
}

/**
 * Stage 7 lite + GeoHash index (SERVICEABILITY.md): which cities can deliver
 * to lat/lng. With `geoKv` injected, candidates resolve via the tile index
 * (res 7, fallback 6); index miss or no geoKv → full haversine scan.
 */
interface ServiceStoreRow {
  id: string;
  citySlug: string | null;
  lat: number | null;
  lng: number | null;
  radiusKm: number | null;
  isOpen: boolean;
  intakeMode: string;
  intakeResumeAt: Date | null;
  cuisine: string | null;
  approvedAt: Date | null;
}

function storeRecordApi(deps: ConfigServiceDeps) {
  return deps.prisma?.store as unknown as {
    findMany?: (args: { where: Record<string, unknown>; select: Record<string, boolean> }) => Promise<ServiceStoreRow[]>;
    findUnique?: (args: { where: { id: string }; select: Record<string, boolean> }) => Promise<ServiceStoreRow | null>;
  } | undefined;
}

// A city or outlet can tighten the product ceiling, never expand it.
const MAX_DELIVERY_RADIUS_KM = 5;

function deliveryRadiusKm(city: CityConfig | undefined, outletRadiusKm?: number | null): number {
  return Math.min(
    MAX_DELIVERY_RADIUS_KM,
    city?.radiusKm ?? MAX_DELIVERY_RADIUS_KM,
    outletRadiusKm ?? MAX_DELIVERY_RADIUS_KM,
  );
}

function serviceabilityHit(
  point: { lat: number; lng: number },
  row: ServiceStoreRow | null,
  city: CityConfig | undefined,
  now: Date,
): ServiceabilityHit | null {
  // A persisted outlet must resolve an explicit or legacy default city;
  // never evaluate its hours without an authoritative city configuration.
  if (row && !city) return null;
  // Coordinates are an atomic pair. An explicitly city-mapped outlet must
  // have its own coordinates; never silently place it at a generic city anchor.
  const hasOutletCoords = row?.lat != null && row.lng != null;
  if (row?.citySlug != null && !hasOutletCoords) return null;
  const lat = hasOutletCoords ? row.lat : city?.lat;
  const lng = hasOutletCoords ? row.lng : city?.lng;
  if (lat == null || lng == null) return null;

  const distanceKm = haversineKm(point, { lat, lng });
  const radiusKm = deliveryRadiusKm(city, row?.radiusKm);
  // Self-registered restaurants stay unavailable until an admin stamps
  // approvedAt. Grocery/dark stores (cuisine=null) do not use this gate.
  const approvalOpen = row?.cuisine == null || row.approvedAt != null;
  // A scheduled kitchen stays isOpen=false until the first order or store
  // refresh. Use the same instant as the city-hours check for both probes.
  const scheduledRestaurantDue = row?.cuisine != null && row.intakeMode === 'SCHEDULED' &&
    row.intakeResumeAt != null && row.intakeResumeAt.getTime() <= now.getTime();
  const partnerOpen = !row || (approvalOpen && (
    scheduledRestaurantDue || (row.isOpen !== false && (row.intakeMode ?? 'OPEN') === 'OPEN')
  ));
  const cityHoursOpen = city
    ? isOpenAt(city.openLocal, city.closeLocal, now, city.timezone)
    : true;
  const openNow = partnerOpen && cityHoursOpen;
  const serviceable = distanceKm <= radiusKm && openNow;

  return {
    citySlug: city?.slug ?? '',
    cityName: city?.name ?? '',
    storeId: row?.id ?? city?.defaultStoreId ?? null,
    // Round for display only. Eligibility uses the full distance above.
    distanceKm: Math.round(distanceKm * 1000) / 1000,
    radiusKm,
    serviceable,
    etaMinutes: serviceable ? (city?.slaMinutes ?? null) : null,
    openNow,
    openLocal: city?.openLocal ?? '',
    closeLocal: city?.closeLocal ?? '',
    cuisine: row?.cuisine ?? null,
  };
}

/**
 * Resolve the stores that can serve a buyer pin. GeoHash is a candidate
 * pre-filter only: exact Haversine distance, partner intake and city hours
 * are still checked before a hit is marked serviceable.
 *
 * When the index has no candidates (new/stale/unavailable index), fall back
 * to the database scan rather than returning a false "not serviceable".
 */
export async function checkServiceability(
  opts: CheckServiceabilityOpts,
  deps: ConfigServiceDeps = {},
): Promise<ServiceabilityResult> {
  const { lat, lng } = opts;
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    throw badRequest('lat must be between -90 and 90');
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    throw badRequest('lng must be between -180 and 180');
  }

  const now = opts.now ?? new Date();
  const point = { lat, lng };
  let cities = await listCities(deps);
  // A store probe needs its own linked city config for hours even when the
  // buyer-supplied citySlug differs. City filtering applies to directory mode
  // and the legacy city fallback, never before resolving an explicit outlet.
  if (!opts.storeId?.trim() && opts.citySlug?.trim()) {
    const slug = opts.citySlug.trim().toLowerCase();
    cities = cities.filter((city) => city.slug === slug);
  }
  const cityByStore = new Map<string, CityConfig>();
  const cityBySlug = new Map<string, CityConfig>();
  for (const city of cities) {
    cityBySlug.set(city.slug, city);
    if (city.defaultStoreId) cityByStore.set(city.defaultStoreId, city);
  }
  const storeDb = storeRecordApi(deps);
  const storeSelect = {
    id: true,
    lat: true,
    lng: true,
    radiusKm: true,
    isOpen: true,
    intakeMode: true,
    intakeResumeAt: true,
    cuisine: true,
    approvedAt: true,
    citySlug: true,
  };

  // A store-specific probe must work for every restaurant outlet, not only
  // stores linked as a city's defaultStoreId. This is the check used by menu
  // entry/deep links; checkout remains the final authoritative gate.
  if (opts.storeId?.trim()) {
    const storeId = opts.storeId.trim();
    const legacyCity = cityByStore.get(storeId);
    if (storeDb?.findUnique) {
      const row = await storeDb.findUnique({ where: { id: storeId }, select: storeSelect });
      // A city defaultStoreId is not proof that the Store row still exists.
      if (!row) {
        return { lat, lng, scope: 'store', serviceable: false, best: null, hits: [] };
      }
      const city = row.citySlug != null ? cityBySlug.get(row.citySlug) : legacyCity;
      // Unknown explicit city mappings fail closed; a stale slug must never
      // skip operating-hours checks by falling through to an unscoped outlet.
      if (row.citySlug != null && !city) {
        return { lat, lng, scope: 'store', serviceable: false, best: null, hits: [] };
      }
      const hit = serviceabilityHit(point, row, city, now);
      const scope: 'store' | 'city' = row.lat != null && row.lng != null ? 'store' : 'city';
      return {
        lat,
        lng,
        scope,
        serviceable: hit?.serviceable === true,
        best: hit?.serviceable ? hit : null,
        hits: hit ? [hit] : [],
      };
    }
    // Legacy config-only deployments retain their city-anchor behavior.
    const hit = serviceabilityHit(point, null, legacyCity, now);
    return {
      lat,
      lng,
      scope: 'city',
      serviceable: hit?.serviceable === true,
      best: hit?.serviceable ? hit : null,
      hits: hit ? [hit] : [],
    };
  }

  // Resolve nearby per-store candidates from the existing GeoHash index.
  // An empty/error result intentionally falls back to the full DB query:
  // the index is an optimization, not an availability authority.
  let coveredIds: string[] = [];
  if (deps.geoKv) {
    try {
      const indexDirty = await deps.geoKv.get(STORE_GEO_INDEX_DIRTY_KEY);
      // Dirty, missing, or unreadable state never authorizes a restrictive
      // candidate prefilter. A full DB scan is slower but preserves coverage.
      if (indexDirty === '0') coveredIds = await findCoveredStoreIds(deps.geoKv, point);
    } catch {
      coveredIds = [];
    }
  }

  if (storeDb?.findMany) {
    const where: Record<string, unknown> = {
      lat: { not: null },
      lng: { not: null },
    };
    if (coveredIds.length > 0) where['id'] = { in: coveredIds };
    const geoStores = await storeDb.findMany({ where, select: storeSelect });
    if (geoStores.length > 0) {
      const hits = geoStores
        .map((row) => serviceabilityHit(
          point,
          row,
          row.citySlug != null ? cityBySlug.get(row.citySlug) : cityByStore.get(row.id),
          now,
        ))
        .filter((hit): hit is ServiceabilityHit => hit != null);

      // Mixed rollout is expected: restaurants may have outlet coordinates
      // while a city's grocery dark store still relies on its legacy anchor.
      // Include only real city-default Store rows with no outlet coordinates;
      // never reintroduce geocoded outlets excluded by the GeoHash candidates.
      const geocodedIds = new Set(geoStores.map((row) => row.id));
      const fallbackStoreIds = cities
        .map((city) => city.defaultStoreId)
        .filter((id): id is string => id != null && !geocodedIds.has(id));
      if (fallbackStoreIds.length > 0) {
        const fallbackRows = await storeDb.findMany({
          where: { id: { in: fallbackStoreIds } },
          select: storeSelect,
        });
        // A partial coordinate pair is not a usable outlet location; the
        // linked city anchor is the only coherent fallback point.
        const fallbackById = new Map(
          fallbackRows
            .filter((row) => row.lat == null || row.lng == null)
            .map((row) => [row.id, row]),
        );
        for (const city of cities) {
          const storeId = city.defaultStoreId;
          if (!storeId) continue;
          const row = fallbackById.get(storeId);
          if (!row) continue;
          const hit = serviceabilityHit(point, row, city, now);
          if (hit) hits.push(hit);
        }
      }

      hits.sort((a, b) => a.distanceKm - b.distanceKm);
      const best = hits.find((hit) => hit.serviceable) ?? null;
      return {
        lat,
        lng,
        scope: 'store',
        serviceable: best != null,
        best,
        hits,
      };
    }
  }

  // Legacy city-anchor mode remains available for dark stores and deployments
  // that have not yet provisioned per-outlet coordinates.
  if (coveredIds.length > 0) {
    cities = cities.filter(
      (city) => city.defaultStoreId != null && coveredIds.includes(city.defaultStoreId),
    );
  }

  const storeById = new Map<string, ServiceStoreRow>();
  const storeIds = cities
    .map((city) => city.defaultStoreId)
    .filter((id): id is string => Boolean(id));
  if (storeDb?.findMany && storeIds.length > 0) {
    // The actual store row is also the source of partner intake state.
    // Do not replace a missing-geo store with a synthetic OPEN row.
    const rows = await storeDb.findMany({
      where: { id: { in: storeIds } },
      select: storeSelect,
    });
    for (const row of rows) storeById.set(row.id, row);
  }

  const hits = cities.map((city) => {
    const row = city.defaultStoreId ? storeById.get(city.defaultStoreId) ?? null : null;
    // When persistence is available, a missing Store row cannot inherit
    // serviceability from a stale city config defaultStoreId.
    if (storeDb?.findMany && city.defaultStoreId && !row) return null;
    return serviceabilityHit(point, row, city, now);
  }).filter((hit): hit is ServiceabilityHit => hit != null);

  hits.sort((a, b) => a.distanceKm - b.distanceKm);
  const best = hits.find((hit) => hit.serviceable) ?? null;
  return {
    lat,
    lng,
    scope: 'city',
    serviceable: best != null,
    best,
    hits,
  };
}

export interface RebuildIndexResult {
  cities: number;
  tiles: number;
  at: string;
}

/**
 * Rebuild store coverage from city anchors and per-store coordinates/radius.
 * Per-store coordinates override a linked city anchor; stores without a complete
 * coordinate pair retain the city-anchor fallback. No geoKv → empty result.
 */
export async function rebuildServiceabilityIndex(
  deps: ConfigServiceDeps,
): Promise<RebuildIndexResult> {
  if (!deps.geoKv) {
    return { cities: 0, tiles: 0, at: new Date().toISOString() };
  }
  // Keep the index bypassed while a rebuild is in progress. Any failure leaves
  // the marker dirty, so a partially written index cannot cause false misses.
  await markStoreGeoIndexDirty(deps);
  const cities = await listCities(deps);
  const cityBySlug = new Map(cities.map((city) => [city.slug, city]));
  const anchors = new Map<string, CityConfig>();
  for (const c of cities) {
    if (c.defaultStoreId != null) {
      anchors.set(c.defaultStoreId, c);
    }
  }
  // Per-store coords (SERVICEABILITY.md) override city anchors; stores with
  // coords but no city linkage still get covered.
  const storesWithGeo = await listStoresWithGeo(deps);
  const coverages: StoreCoverage[] = [];
  const seen = new Set<string>();
  for (const s of storesWithGeo) {
    const city = s.citySlug != null ? cityBySlug.get(s.citySlug) : anchors.get(s.storeId);
    coverages.push({
      storeId: s.storeId,
      lat: s.lat,
      lng: s.lng,
      radiusKm: deliveryRadiusKm(city, s.radiusKm),
    });
    seen.add(s.storeId);
  }
  for (const [storeId, anchor] of anchors) {
    if (seen.has(storeId)) continue;
    coverages.push({ storeId, lat: anchor.lat, lng: anchor.lng, radiusKm: deliveryRadiusKm(anchor) });
  }
  const tiles = await geoIndexStoreCoverages(coverages, deps.geoKv);
  // Clear only after every current coverage has been written successfully.
  await deps.geoKv.set(STORE_GEO_INDEX_DIRTY_KEY, '0', STORE_GEO_INDEX_DIRTY_TTL_SEC);
  return { cities: coverages.length, tiles, at: new Date().toISOString() };
}

/** Stores with per-store serviceability coords (structural prisma subset). */
async function listStoresWithGeo(deps: ConfigServiceDeps): Promise<StoreGeo[]> {
  const api = storeApi(deps);
  if (!api?.findMany) return [];
  const rows = await (api.findMany as (a: object) => Promise<{
    id: string;
    citySlug: string | null;
    lat: number | null;
    lng: number | null;
    radiusKm: number | null;
  }[]>)({
    where: { lat: { not: null }, lng: { not: null } },
    select: { id: true, citySlug: true, lat: true, lng: true, radiusKm: true },
  });
  return rows
    .filter((r) => r.lat != null && r.lng != null)
    .map((r) => ({ storeId: r.id, citySlug: r.citySlug, lat: r.lat as number, lng: r.lng as number, radiusKm: r.radiusKm }));
}

/** Test helper */
export function defaultCitySlugs(): string[] {
  return DEFAULT_CITIES.map((c) => c.slug);
}

/** Test helper */
export function defaultFlagKeys(): string[] {
  return DEFAULT_FLAGS.map((f) => f.key);
}
