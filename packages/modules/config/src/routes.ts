import { Router } from 'express';
import { requireAuth, requireRole } from '@faltu/utils/auth';
import { asyncHandler, badRequest, forbidden } from '@faltu/utils/error';
import * as service from './service.js';
import type { ConfigServiceDeps } from './service.js';
import { parseCityLaunchDraft, createCityLaunchDraft, getCityLaunchDraft, assessCityLaunchReadiness } from './city-launch.js';
import type { PromoKind, UpdateCityInput, UpdateFlagInput, UpdatePromoInput } from './types.js';

export type ConfigRouteDeps = ConfigServiceDeps;

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function parseCityPatch(body: unknown): UpdateCityInput {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw badRequest('JSON body required');
  }
  const o = body as Record<string, unknown>;
  const patch: UpdateCityInput = {};
  // Never coerce currency at the HTTP boundary: Number(null), Number(''),
  // and Number(false) otherwise become 0, silently changing customer fees.
  for (const f of ['deliveryFeePaisa', 'freeDeliveryAbovePaisa'] as const) {
    if (f in o) {
      const n = o[f];
      if (typeof n !== 'number' || !Number.isSafeInteger(n) ||
          n < 0 || n > service.MAX_CITY_FEE_PAISA) {
        throw badRequest(`${f} must be a non-negative PostgreSQL Int32 integer (paisa)`);
      }
      patch[f] = n;
    }
  }
  if ('radiusKm' in o) {
    const n = o['radiusKm'];
    if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) {
      throw badRequest('radiusKm must be a non-negative finite number');
    }
    patch.radiusKm = n;
  }
  if ('slaMinutes' in o) {
    const n = o['slaMinutes'];
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 1) {
      throw badRequest('slaMinutes must be a positive safe integer');
    }
    patch.slaMinutes = n;
  }
  for (const f of ['openLocal', 'closeLocal'] as const) {
    if (f in o) {
      if (typeof o[f] !== 'string' || !HHMM.test(o[f] as string)) {
        throw badRequest(`${f} must be HH:MM (24h)`);
      }
      patch[f] = o[f] as string;
    }
  }
  if ('peakBands' in o) {
    const bands = o['peakBands'];
    if (!Array.isArray(bands) || bands.length === 0) {
      throw badRequest('peakBands must be a non-empty array');
    }
    patch.peakBands = bands.map((b) => {
      if (!b || typeof b !== 'object') throw badRequest('peakBands entries must be objects');
      const band = b as Record<string, unknown>;
      // strict numbers — no "12"/true coercion past the trust boundary
      const strictNum = (v: unknown): number | null =>
        typeof v === 'number' && Number.isFinite(v) ? v : null;
      const startHour = strictNum(band['startHour']);
      const endHour = strictNum(band['endHour']);
      const multiplier = strictNum(band['multiplier']);
      const validHour = (n: number | null): n is number =>
        n !== null && Number.isInteger(n) && n >= 0 && n <= 23;
      if (!validHour(startHour) || !validHour(endHour)) {
        throw badRequest('peakBands hours must be integers 0–23');
      }
      if (multiplier === null || multiplier < 1 || multiplier > 3) {
        throw badRequest('peakBands multiplier must be between 1 and 3');
      }
      return { startHour, endHour, multiplier };
    });
  }
  if (
    patch.deliveryFeePaisa === undefined &&
    patch.peakBands === undefined &&
    Object.keys(patch).length === 0
  ) {
    throw badRequest('at least one city field required');
  }
  return patch;
}

function parseFlagPatch(body: unknown): UpdateFlagInput {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw badRequest('JSON body required');
  }
  const o = body as Record<string, unknown>;
  const patch: UpdateFlagInput = {};
  if ('enabled' in o) {
    if (typeof o['enabled'] !== 'boolean') throw badRequest('enabled must be boolean');
    patch.enabled = o['enabled'];
  }
  if ('killSwitch' in o) {
    if (typeof o['killSwitch'] !== 'boolean') throw badRequest('killSwitch must be boolean');
    patch.killSwitch = o['killSwitch'];
  }
  if ('rolloutPercentage' in o) {
    const n = Math.floor(Number(o['rolloutPercentage']));
    if (!Number.isInteger(n) || n < 0 || n > 100) {
      throw badRequest('rolloutPercentage must be an integer 0–100');
    }
    patch.rolloutPercentage = n;
  }
  for (const field of ['userIds', 'cohorts'] as const) {
    if (field in o) {
      if (!Array.isArray(o[field]) || !o[field].every((s) => typeof s === 'string')) {
        throw badRequest(`${field} must be an array of strings`);
      }
      patch[field] = o[field] as string[];
    }
  }
  if ('devices' in o) {
    if (!Array.isArray(o['devices']) || !o['devices'].every((s) => typeof s === 'string')) {
      throw badRequest('devices must be an array of strings');
    }
    patch.devices = o['devices'] as string[];
  }
  if ('geoAreas' in o) {
    const areas = o['geoAreas'];
    if (!Array.isArray(areas)) throw badRequest('geoAreas must be an array');
    patch.geoAreas = areas.map((a) => {
      if (!a || typeof a !== 'object' || Array.isArray(a)) {
        throw badRequest('geoAreas entries must be objects');
      }
      const { lat, lng, radiusKm } = a as Record<string, unknown>;
      const la = Number(lat);
      const ln = Number(lng);
      const r = Number(radiusKm);
      if (!Number.isFinite(la) || !Number.isFinite(ln) || la < -90 || la > 90 || ln < -180 || ln > 180) {
        throw badRequest('geoAreas lat/lng out of range');
      }
      if (!Number.isFinite(r) || r <= 0 || r > 5000) {
        throw badRequest('geoAreas radiusKm must be > 0 and ≤ 5000');
      }
      return { lat: la, lng: ln, radiusKm: r };
    });
  }
  if ('afterDate' in o) {
    const raw = o['afterDate'];
    if (typeof raw !== 'string' || Number.isNaN(Date.parse(raw))) {
      throw badRequest('afterDate must be an ISO date string');
    }
    patch.afterDate = raw;
  }
  const hasPatch =
    patch.enabled !== undefined ||
    patch.killSwitch !== undefined ||
    patch.rolloutPercentage !== undefined ||
    patch.userIds !== undefined ||
    patch.cohorts !== undefined ||
    patch.devices !== undefined ||
    patch.geoAreas !== undefined ||
    patch.afterDate !== undefined;
  if (!hasPatch) {
    throw badRequest('at least one of enabled, killSwitch, rolloutPercentage, userIds, cohorts, devices, geoAreas, afterDate required');
  }
  return patch;
}

function parsePromoPatch(body: unknown): UpdatePromoInput {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw badRequest('JSON body required');
  }
  const o = body as Record<string, unknown>;
  const patch: UpdatePromoInput = {};
  if ('enabled' in o) {
    if (typeof o['enabled'] !== 'boolean') throw badRequest('enabled must be boolean');
    patch.enabled = o['enabled'];
  }
  if ('description' in o) {
    if (typeof o['description'] !== 'string') throw badRequest('description must be string');
    patch.description = o['description'];
  }
  if ('discountPaisa' in o) {
    if (typeof o['discountPaisa'] !== 'number' || !Number.isInteger(o['discountPaisa'])) {
      throw badRequest('discountPaisa must be integer');
    }
    patch.discountPaisa = o['discountPaisa'];
  }
  if ('discountPercent' in o) {
    if (typeof o['discountPercent'] !== 'number' || !Number.isInteger(o['discountPercent'])) {
      throw badRequest('discountPercent must be integer');
    }
    patch.discountPercent = o['discountPercent'];
  }
  if ('minSubtotalPaisa' in o) {
    if (
      typeof o['minSubtotalPaisa'] !== 'number' ||
      !Number.isInteger(o['minSubtotalPaisa'])
    ) {
      throw badRequest('minSubtotalPaisa must be integer');
    }
    patch.minSubtotalPaisa = o['minSubtotalPaisa'];
  }
  if ('kind' in o) {
    if (typeof o['kind'] !== 'string') throw badRequest('kind must be string');
    patch.kind = o['kind'] as PromoKind;
  }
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
  return patch;
}

export function createConfigRoutes(deps: ConfigRouteDeps = {}): ReturnType<typeof Router> {
  // Name must stay `configRoutes.*` for docs/scripts/check-api-contract.mjs markers.
  const configRoutes: ReturnType<typeof Router> = Router();

  // Draft intake only. These endpoints never publish a city or change
  // checkout, store discovery, fees, serviceability, or dispatch eligibility.
  configRoutes.post(
    '/city-launch-drafts',
    requireAuth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const actorId = (req as unknown as { user?: { sub?: string } }).user?.sub;
      if (!actorId) throw forbidden('Authenticated admin identity required');
      const input = parseCityLaunchDraft(req.body);
      const draft = await createCityLaunchDraft(input, actorId, deps.prisma);
      res.status(201).json(draft);
    }),
  );

  configRoutes.get(
    '/city-launch-drafts/:slug',
    requireAuth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const draft = await getCityLaunchDraft(req.params['slug'] as string, deps.prisma);
      res.json({ ...draft, readiness: assessCityLaunchReadiness(draft) });
    }),
  );

  configRoutes.get(
    '/cities',
    requireAuth,
    asyncHandler(async (req, res) => {
      // Stage 67: optional ?q= slug/name filter
      const q = req.query['q'] ? String(req.query['q']) : undefined;
      // Stage 77: optional ?limit=
      let limit: number | undefined;
      if (req.query['limit'] !== undefined && req.query['limit'] !== '') {
        const n = Number(req.query['limit']);
        if (!Number.isInteger(n) || n < 1 || n > 50) {
          throw badRequest('limit must be an integer 1–50');
        }
        limit = n;
      }
      // Stage 96: optional ?offset=
      let offset: number | undefined;
      if (req.query['offset'] !== undefined && req.query['offset'] !== '') {
        const n = Number(req.query['offset']);
        if (!Number.isInteger(n) || n < 0 || n > 10_000) {
          throw badRequest('offset must be an integer 0–10000');
        }
        offset = n;
      }
      // Stage 116: optional ?maxSlaMinutes=
      let maxSlaMinutes: number | undefined;
      if (req.query['maxSlaMinutes'] !== undefined && req.query['maxSlaMinutes'] !== '') {
        const n = Number(req.query['maxSlaMinutes']);
        if (!Number.isInteger(n) || n < 0 || n > 10_000) {
          throw badRequest('maxSlaMinutes must be an integer 0–10000');
        }
        maxSlaMinutes = n;
      }
      // Stage 136: optional ?minSlaMinutes=
      let minSlaMinutes: number | undefined;
      if (req.query['minSlaMinutes'] !== undefined && req.query['minSlaMinutes'] !== '') {
        const n = Number(req.query['minSlaMinutes']);
        if (!Number.isInteger(n) || n < 0 || n > 10_000) {
          throw badRequest('minSlaMinutes must be an integer 0–10000');
        }
        minSlaMinutes = n;
      }
      // Stage 130: optional radius bounds
      let minRadiusKm: number | undefined;
      if (req.query['minRadiusKm'] !== undefined && req.query['minRadiusKm'] !== '') {
        const n = Number(req.query['minRadiusKm']);
        if (!Number.isFinite(n) || n < 0) {
          throw badRequest('minRadiusKm must be a non-negative number');
        }
        minRadiusKm = n;
      }
      let maxRadiusKm: number | undefined;
      if (req.query['maxRadiusKm'] !== undefined && req.query['maxRadiusKm'] !== '') {
        const n = Number(req.query['maxRadiusKm']);
        if (!Number.isFinite(n) || n < 0) {
          throw badRequest('maxRadiusKm must be a non-negative number');
        }
        maxRadiusKm = n;
      }
      // Stage 146/246/256: optional sort
      let citySort:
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
        | 'freeDelivery_desc'
        | undefined;
      if (req.query['sort'] !== undefined && req.query['sort'] !== '') {
        const s = String(req.query['sort']);
        if (
          s !== 'name_asc' &&
          s !== 'name_desc' &&
          s !== 'sla_asc' &&
          s !== 'sla_desc' &&
          s !== 'radius_asc' &&
          s !== 'radius_desc' &&
          s !== 'fee_asc' &&
          s !== 'fee_desc' &&
          s !== 'slug_asc' &&
          s !== 'slug_desc' &&
          s !== 'currency_asc' &&
          s !== 'currency_desc' &&
          s !== 'timezone_asc' &&
          s !== 'timezone_desc' &&
          s !== 'freeDelivery_asc' &&
          s !== 'freeDelivery_desc'
        ) {
          throw badRequest(
            'sort must be name_asc, name_desc, sla_asc, sla_desc, radius_asc, radius_desc, fee_asc, fee_desc, slug_asc, slug_desc, currency_asc, currency_desc, timezone_asc, timezone_desc, freeDelivery_asc, or freeDelivery_desc',
          );
        }
        citySort = s;
      }
      // Stage 155: hasDefaultStore
      const rawDef = String(req.query['hasDefaultStore'] ?? '').toLowerCase();
      let hasDefaultStore: boolean | undefined;
      if (rawDef === 'true' || rawDef === '1' || rawDef === 'yes') hasDefaultStore = true;
      else if (rawDef === 'false' || rawDef === '0' || rawDef === 'no') hasDefaultStore = false;
      // Stage 165/176 delivery fee bounds
      let maxDeliveryFeePaisa: number | undefined;
      if (
        req.query['maxDeliveryFeePaisa'] !== undefined &&
        req.query['maxDeliveryFeePaisa'] !== ''
      ) {
        const n = Number(req.query['maxDeliveryFeePaisa']);
        if (!Number.isInteger(n) || n < 0) {
          throw badRequest('maxDeliveryFeePaisa must be a non-negative integer');
        }
        maxDeliveryFeePaisa = n;
      }
      let minDeliveryFeePaisa: number | undefined;
      if (
        req.query['minDeliveryFeePaisa'] !== undefined &&
        req.query['minDeliveryFeePaisa'] !== ''
      ) {
        const n = Number(req.query['minDeliveryFeePaisa']);
        if (!Number.isInteger(n) || n < 0) {
          throw badRequest('minDeliveryFeePaisa must be a non-negative integer');
        }
        minDeliveryFeePaisa = n;
      }
      // Stage 185/196 free-delivery threshold bounds
      let maxFreeDeliveryAbovePaisa: number | undefined;
      if (
        req.query['maxFreeDeliveryAbovePaisa'] !== undefined &&
        req.query['maxFreeDeliveryAbovePaisa'] !== ''
      ) {
        const n = Number(req.query['maxFreeDeliveryAbovePaisa']);
        if (!Number.isInteger(n) || n < 0) {
          throw badRequest('maxFreeDeliveryAbovePaisa must be a non-negative integer');
        }
        maxFreeDeliveryAbovePaisa = n;
      }
      let minFreeDeliveryAbovePaisa: number | undefined;
      if (
        req.query['minFreeDeliveryAbovePaisa'] !== undefined &&
        req.query['minFreeDeliveryAbovePaisa'] !== ''
      ) {
        const n = Number(req.query['minFreeDeliveryAbovePaisa']);
        if (!Number.isInteger(n) || n < 0) {
          throw badRequest('minFreeDeliveryAbovePaisa must be a non-negative integer');
        }
        minFreeDeliveryAbovePaisa = n;
      }
      // Stage 206/216
      const slugPrefix =
        req.query['slugPrefix'] !== undefined && req.query['slugPrefix'] !== ''
          ? String(req.query['slugPrefix']).slice(0, 48)
          : undefined;
      const namePrefix =
        req.query['namePrefix'] !== undefined && req.query['namePrefix'] !== ''
          ? String(req.query['namePrefix']).slice(0, 64)
          : undefined;
      // Stage 226/236
      const slugSuffix =
        req.query['slugSuffix'] !== undefined && req.query['slugSuffix'] !== ''
          ? String(req.query['slugSuffix']).slice(0, 48)
          : undefined;
      const nameSuffix =
        req.query['nameSuffix'] !== undefined && req.query['nameSuffix'] !== ''
          ? String(req.query['nameSuffix']).slice(0, 64)
          : undefined;
      // Stage 266
      const rawFree = String(req.query['hasFreeDelivery'] ?? '').toLowerCase();
      let hasFreeDelivery: boolean | undefined;
      if (rawFree === 'true' || rawFree === '1' || rawFree === 'yes') hasFreeDelivery = true;
      else if (rawFree === 'false' || rawFree === '0' || rawFree === 'no') hasFreeDelivery = false;
      // Stage 276/285
      const timezone =
        req.query['timezone'] !== undefined && req.query['timezone'] !== ''
          ? String(req.query['timezone']).slice(0, 64)
          : undefined;
      const currency =
        req.query['currency'] !== undefined && req.query['currency'] !== ''
          ? String(req.query['currency']).slice(0, 8)
          : undefined;
      // Stage 296/305
      const excludeTimezone =
        !timezone &&
        req.query['excludeTimezone'] !== undefined &&
        req.query['excludeTimezone'] !== ''
          ? String(req.query['excludeTimezone']).slice(0, 64)
          : undefined;
      const excludeCurrency =
        !currency &&
        req.query['excludeCurrency'] !== undefined &&
        req.query['excludeCurrency'] !== ''
          ? String(req.query['excludeCurrency']).slice(0, 8)
          : undefined;
      // Stage 316/325
      const excludeSlug =
        req.query['excludeSlug'] !== undefined && req.query['excludeSlug'] !== ''
          ? String(req.query['excludeSlug']).slice(0, 48)
          : undefined;
      const excludeSlugPrefix =
        !excludeSlug &&
        req.query['excludeSlugPrefix'] !== undefined &&
        req.query['excludeSlugPrefix'] !== ''
          ? String(req.query['excludeSlugPrefix']).slice(0, 48)
          : undefined;
      // Stage 336/345
      const excludeSlugSuffix =
        !excludeSlug &&
        !excludeSlugPrefix &&
        req.query['excludeSlugSuffix'] !== undefined &&
        req.query['excludeSlugSuffix'] !== ''
          ? String(req.query['excludeSlugSuffix']).slice(0, 48)
          : undefined;
      const excludeTimezonePrefix =
        !timezone &&
        !excludeTimezone &&
        req.query['excludeTimezonePrefix'] !== undefined &&
        req.query['excludeTimezonePrefix'] !== ''
          ? String(req.query['excludeTimezonePrefix']).slice(0, 64)
          : undefined;
      // Stage 356/365
      const excludeNamePrefix =
        !namePrefix &&
        req.query['excludeNamePrefix'] !== undefined &&
        req.query['excludeNamePrefix'] !== ''
          ? String(req.query['excludeNamePrefix']).slice(0, 64)
          : undefined;
      const excludeNameSuffix =
        !namePrefix &&
        !nameSuffix &&
        !excludeNamePrefix &&
        req.query['excludeNameSuffix'] !== undefined &&
        req.query['excludeNameSuffix'] !== ''
          ? String(req.query['excludeNameSuffix']).slice(0, 64)
          : undefined;
      // Stage 376/385
      const excludeSlugContains =
        !excludeSlug &&
        !excludeSlugPrefix &&
        !excludeSlugSuffix &&
        req.query['excludeSlugContains'] !== undefined &&
        req.query['excludeSlugContains'] !== ''
          ? String(req.query['excludeSlugContains']).slice(0, 48)
          : undefined;
      const excludeTimezoneSuffix =
        !timezone &&
        !excludeTimezone &&
        !excludeTimezonePrefix &&
        req.query['excludeTimezoneSuffix'] !== undefined &&
        req.query['excludeTimezoneSuffix'] !== ''
          ? String(req.query['excludeTimezoneSuffix']).slice(0, 64)
          : undefined;
      // Stage 396/405
      const excludeNameContains =
        !namePrefix &&
        !nameSuffix &&
        !excludeNamePrefix &&
        !excludeNameSuffix &&
        req.query['excludeNameContains'] !== undefined &&
        req.query['excludeNameContains'] !== ''
          ? String(req.query['excludeNameContains']).slice(0, 64)
          : undefined;
      const excludeCurrencyPrefix =
        !currency &&
        !excludeCurrency &&
        req.query['excludeCurrencyPrefix'] !== undefined &&
        req.query['excludeCurrencyPrefix'] !== ''
          ? String(req.query['excludeCurrencyPrefix']).slice(0, 8)
          : undefined;
      // Stage 416/425/430
      const slugContains =
        !slugPrefix &&
        !slugSuffix &&
        req.query['slugContains'] !== undefined &&
        req.query['slugContains'] !== ''
          ? String(req.query['slugContains']).slice(0, 48)
          : undefined;
      // Stage 527
      const slugExact =
        !slugPrefix &&
        !slugSuffix &&
        !slugContains &&
        req.query['slug'] !== undefined &&
        req.query['slug'] !== ''
          ? String(req.query['slug']).slice(0, 48)
          : undefined;
      const nameContains =
        !namePrefix &&
        !nameSuffix &&
        req.query['nameContains'] !== undefined &&
        req.query['nameContains'] !== ''
          ? String(req.query['nameContains']).slice(0, 64)
          : undefined;
      // Stage 489
      const nameExact =
        !namePrefix &&
        !nameSuffix &&
        !nameContains &&
        req.query['name'] !== undefined &&
        req.query['name'] !== ''
          ? String(req.query['name']).slice(0, 64)
          : undefined;
      // Stage 495
      const excludeName =
        !nameExact &&
        req.query['excludeName'] !== undefined &&
        req.query['excludeName'] !== ''
          ? String(req.query['excludeName']).slice(0, 64)
          : undefined;
      // Stage 505
      let exactFreeDeliveryAbovePaisa: number | undefined;
      if (
        req.query['exactFreeDeliveryAbovePaisa'] !== undefined &&
        req.query['exactFreeDeliveryAbovePaisa'] !== ''
      ) {
        const n = Number(req.query['exactFreeDeliveryAbovePaisa']);
        if (!Number.isInteger(n) || n < 0) {
          throw badRequest('exactFreeDeliveryAbovePaisa must be a non-negative integer');
        }
        exactFreeDeliveryAbovePaisa = n;
      }
      // Stage 518–520
      let exactSlaMinutes: number | undefined;
      if (req.query['exactSlaMinutes'] !== undefined && req.query['exactSlaMinutes'] !== '') {
        const n = Number(req.query['exactSlaMinutes']);
        if (!Number.isInteger(n) || n < 0) throw badRequest('exactSlaMinutes must be a non-negative integer');
        exactSlaMinutes = n;
      }
      let exactRadiusKm: number | undefined;
      if (req.query['exactRadiusKm'] !== undefined && req.query['exactRadiusKm'] !== '') {
        const n = Number(req.query['exactRadiusKm']);
        if (!Number.isFinite(n) || n < 0) throw badRequest('exactRadiusKm must be a non-negative number');
        exactRadiusKm = n;
      }
      let exactDeliveryFeePaisa: number | undefined;
      if (req.query['exactDeliveryFeePaisa'] !== undefined && req.query['exactDeliveryFeePaisa'] !== '') {
        const n = Number(req.query['exactDeliveryFeePaisa']);
        if (!Number.isInteger(n) || n < 0) throw badRequest('exactDeliveryFeePaisa must be a non-negative integer');
        exactDeliveryFeePaisa = n;
      }
      const currencyContains =
        !currency &&
        req.query['currencyContains'] !== undefined &&
        req.query['currencyContains'] !== ''
          ? String(req.query['currencyContains']).slice(0, 8)
          : undefined;
      // Stage 436/445
      const timezoneContains =
        !timezone &&
        !excludeTimezone &&
        req.query['timezoneContains'] !== undefined &&
        req.query['timezoneContains'] !== ''
          ? String(req.query['timezoneContains']).slice(0, 64)
          : undefined;
      const excludeCurrencySuffix =
        !currency &&
        !excludeCurrency &&
        !excludeCurrencyPrefix &&
        req.query['excludeCurrencySuffix'] !== undefined &&
        req.query['excludeCurrencySuffix'] !== ''
          ? String(req.query['excludeCurrencySuffix']).slice(0, 8)
          : undefined;
      const excludeTimezoneContains =
        !timezone &&
        !excludeTimezone &&
        !excludeTimezonePrefix &&
        !excludeTimezoneSuffix &&
        req.query['excludeTimezoneContains'] !== undefined &&
        req.query['excludeTimezoneContains'] !== ''
          ? String(req.query['excludeTimezoneContains']).slice(0, 64)
          : undefined;
      // Stage 465/466
      const timezonePrefix =
        !timezone &&
        !excludeTimezone &&
        req.query['timezonePrefix'] !== undefined &&
        req.query['timezonePrefix'] !== ''
          ? String(req.query['timezonePrefix']).slice(0, 64)
          : undefined;
      const timezoneSuffix =
        !timezone &&
        !excludeTimezone &&
        !timezonePrefix &&
        req.query['timezoneSuffix'] !== undefined &&
        req.query['timezoneSuffix'] !== ''
          ? String(req.query['timezoneSuffix']).slice(0, 64)
          : undefined;
      // Stage 467/468
      const currencyPrefix =
        !currency &&
        !excludeCurrency &&
        req.query['currencyPrefix'] !== undefined &&
        req.query['currencyPrefix'] !== ''
          ? String(req.query['currencyPrefix']).slice(0, 8)
          : undefined;
      const currencySuffix =
        !currency &&
        !excludeCurrency &&
        !currencyPrefix &&
        req.query['currencySuffix'] !== undefined &&
        req.query['currencySuffix'] !== ''
          ? String(req.query['currencySuffix']).slice(0, 8)
          : undefined;
      res.json(
        await service.listCities(deps, {
          q,
          limit,
          offset,
          maxSlaMinutes,
          minSlaMinutes,
          minRadiusKm,
          maxRadiusKm,
          sort: citySort,
          hasDefaultStore,
          maxDeliveryFeePaisa,
          minDeliveryFeePaisa,
          maxFreeDeliveryAbovePaisa,
          minFreeDeliveryAbovePaisa,
          slugPrefix,
          namePrefix,
          slugSuffix,
          nameSuffix,
          hasFreeDelivery,
          timezone,
          currency,
          excludeTimezone,
          excludeCurrency,
          excludeSlug,
          excludeSlugPrefix,
          excludeSlugSuffix,
          excludeTimezonePrefix,
          excludeNamePrefix,
          excludeNameSuffix,
          excludeSlugContains,
          excludeTimezoneSuffix,
          excludeNameContains,
          excludeCurrencyPrefix,
          slugContains,
          slug: slugExact,
          nameContains,
          name: nameExact,
          excludeName,
          exactFreeDeliveryAbovePaisa,
          exactSlaMinutes,
          exactRadiusKm,
          exactDeliveryFeePaisa,
          currencyContains,
          timezoneContains,
          excludeCurrencySuffix,
          excludeTimezoneContains,
          timezonePrefix,
          timezoneSuffix,
          currencyPrefix,
          currencySuffix,
        }),
      );
    }),
  );

  configRoutes.get(
    '/cities/:slug',
    requireAuth,
    asyncHandler(async (req, res) => {
      const slug = req.params['slug'] as string;
      if (!slug?.trim()) throw badRequest('slug required');
      res.json(await service.getCity(slug, deps));
    }),
  );

  /** Stage 7 lite: which cities serve this lat/lng (haversine + hours). */
  configRoutes.get(
    '/serviceability',
    requireAuth,
    asyncHandler(async (req, res) => {
      const latRaw = req.query['lat'];
      const lngRaw = req.query['lng'];
      if (latRaw === undefined || lngRaw === undefined || latRaw === '' || lngRaw === '') {
        throw badRequest('lat and lng query params required');
      }
      const lat = Number(latRaw);
      const lng = Number(lngRaw);
      const citySlug = req.query['citySlug'] ? String(req.query['citySlug']) : undefined;
      const storeId = req.query['storeId'] ? String(req.query['storeId']) : undefined;
      res.json(
        await service.checkServiceability({ lat, lng, citySlug, storeId }, deps),
      );
    }),
  );

  /** SERVICEABILITY.md: rebuild the GeoHash coverage index from city config (admin). */
  configRoutes.post(
    '/serviceability/reload',
    requireAuth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      res.json(await service.rebuildServiceabilityIndex(deps));
    }),
  );

  /** SERVICEABILITY.md: per-store coordinates/radius override (admin). */
  configRoutes.patch(
    '/stores/:storeId/geo',
    requireAuth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const body = req.body as { lat?: unknown; lng?: unknown; radiusKm?: unknown; citySlug?: unknown } | null;
      if (!body) throw badRequest('lat/lng required');
      const lat = Number(body['lat']);
      const lng = Number(body['lng']);
      const radiusKm = body['radiusKm'] === undefined ? undefined : Number(body['radiusKm']);
      let citySlug: string | undefined;
      if (body['citySlug'] !== undefined) {
        if (typeof body['citySlug'] !== 'string' || !body['citySlug'].trim()) {
          throw badRequest('citySlug must be a non-empty string');
        }
        citySlug = body['citySlug'].trim().toLowerCase();
      }
      res.json(
        await service.setStoreGeo(
          String(req.params['storeId']),
          { lat, lng, radiusKm, ...(citySlug ? { citySlug } : {}) },
          deps,
        ),
      );
    }),
  );

  /** Stage 15 lite: list enabled promo codes. Stage 66: ?includeDisabled=true. Stage 73: ?q=. */
  configRoutes.get(
    '/promos',
    requireAuth,
    asyncHandler(async (req, res) => {
      const raw = String(req.query['includeDisabled'] ?? '').toLowerCase();
      const includeDisabled = raw === 'true' || raw === '1' || raw === 'yes';
      const q = req.query['q'] ? String(req.query['q']) : undefined;
      // Stage 78/284: optional ?kind= / excludeKind=
      let kind: 'free_delivery' | 'fixed_discount' | 'percent_discount' | undefined;
      if (req.query['kind'] !== undefined && req.query['kind'] !== '') {
        const k = String(req.query['kind']);
        if (
          k !== 'free_delivery' &&
          k !== 'fixed_discount' &&
          k !== 'percent_discount'
        ) {
          throw badRequest(
            'kind must be free_delivery, fixed_discount, or percent_discount',
          );
        }
        kind = k;
      }
      let excludeKind: 'free_delivery' | 'fixed_discount' | 'percent_discount' | undefined;
      if (
        !kind &&
        req.query['excludeKind'] !== undefined &&
        req.query['excludeKind'] !== ''
      ) {
        const k = String(req.query['excludeKind']);
        if (
          k !== 'free_delivery' &&
          k !== 'fixed_discount' &&
          k !== 'percent_discount'
        ) {
          throw badRequest(
            'excludeKind must be free_delivery, fixed_discount, or percent_discount',
          );
        }
        excludeKind = k;
      }
      // Stage 304
      const kindPrefix =
        !kind &&
        !excludeKind &&
        req.query['kindPrefix'] !== undefined &&
        req.query['kindPrefix'] !== ''
          ? String(req.query['kindPrefix']).slice(0, 32)
          : undefined;
      // Stage 364
      const excludeKindPrefix =
        !kind &&
        !excludeKind &&
        !kindPrefix &&
        req.query['excludeKindPrefix'] !== undefined &&
        req.query['excludeKindPrefix'] !== ''
          ? String(req.query['excludeKindPrefix']).slice(0, 32)
          : undefined;
      // Stage 384
      const excludeKindSuffix =
        !kind &&
        !excludeKind &&
        !kindPrefix &&
        !excludeKindPrefix &&
        req.query['excludeKindSuffix'] !== undefined &&
        req.query['excludeKindSuffix'] !== ''
          ? String(req.query['excludeKindSuffix']).slice(0, 32)
          : undefined;
      // Stage 105: optional ?limit=
      let limit: number | undefined;
      if (req.query['limit'] !== undefined && req.query['limit'] !== '') {
        const n = Number(req.query['limit']);
        if (!Number.isInteger(n) || n < 1 || n > 100) {
          throw badRequest('limit must be an integer 1–100');
        }
        limit = n;
      }
      // Stage 115: optional ?offset=
      let offset: number | undefined;
      if (req.query['offset'] !== undefined && req.query['offset'] !== '') {
        const n = Number(req.query['offset']);
        if (!Number.isInteger(n) || n < 0 || n > 10_000) {
          throw badRequest('offset must be an integer 0–10000');
        }
        offset = n;
      }
      // Stage 134/265: optional ?sort=
      let sort: 'code_asc' | 'code_desc' | 'kind_asc' | 'kind_desc' | undefined;
      if (req.query['sort'] !== undefined && req.query['sort'] !== '') {
        const s = String(req.query['sort']);
        if (
          s !== 'code_asc' &&
          s !== 'code_desc' &&
          s !== 'kind_asc' &&
          s !== 'kind_desc'
        ) {
          throw badRequest('sort must be code_asc, code_desc, kind_asc, or kind_desc');
        }
        sort = s;
      }
      // Stage 144/154: discount bounds
      let minDiscountPaisa: number | undefined;
      if (req.query['minDiscountPaisa'] !== undefined && req.query['minDiscountPaisa'] !== '') {
        const n = Number(req.query['minDiscountPaisa']);
        if (!Number.isInteger(n) || n < 0) {
          throw badRequest('minDiscountPaisa must be a non-negative integer');
        }
        minDiscountPaisa = n;
      }
      let maxDiscountPaisa: number | undefined;
      if (req.query['maxDiscountPaisa'] !== undefined && req.query['maxDiscountPaisa'] !== '') {
        const n = Number(req.query['maxDiscountPaisa']);
        if (!Number.isInteger(n) || n < 0) {
          throw badRequest('maxDiscountPaisa must be a non-negative integer');
        }
        maxDiscountPaisa = n;
      }
      // Stage 164
      let minDiscountPercent: number | undefined;
      if (req.query['minDiscountPercent'] !== undefined && req.query['minDiscountPercent'] !== '') {
        const n = Number(req.query['minDiscountPercent']);
        if (!Number.isFinite(n) || n < 0 || n > 100) {
          throw badRequest('minDiscountPercent must be 0–100');
        }
        minDiscountPercent = n;
      }
      // Stage 175
      const codePrefix =
        req.query['codePrefix'] !== undefined && req.query['codePrefix'] !== ''
          ? String(req.query['codePrefix']).slice(0, 32)
          : undefined;
      // Stage 324
      const excludeCodePrefix =
        !codePrefix &&
        req.query['excludeCodePrefix'] !== undefined &&
        req.query['excludeCodePrefix'] !== ''
          ? String(req.query['excludeCodePrefix']).slice(0, 32)
          : undefined;
      // Stage 344 — excludeCodeSuffix parsed after codeSuffix below
      // Stage 184
      let maxDiscountPercent: number | undefined;
      if (req.query['maxDiscountPercent'] !== undefined && req.query['maxDiscountPercent'] !== '') {
        const n = Number(req.query['maxDiscountPercent']);
        if (!Number.isFinite(n) || n < 0 || n > 100) {
          throw badRequest('maxDiscountPercent must be 0–100');
        }
        maxDiscountPercent = n;
      }
      // Stage 205
      const codeSuffix =
        req.query['codeSuffix'] !== undefined && req.query['codeSuffix'] !== ''
          ? String(req.query['codeSuffix']).slice(0, 32)
          : undefined;
      // Stage 344
      const excludeCodeSuffix =
        !codePrefix &&
        !excludeCodePrefix &&
        !codeSuffix &&
        req.query['excludeCodeSuffix'] !== undefined &&
        req.query['excludeCodeSuffix'] !== ''
          ? String(req.query['excludeCodeSuffix']).slice(0, 32)
          : undefined;
      // Stage 404
      const excludeCodeContains =
        !codePrefix &&
        !codeSuffix &&
        !excludeCodePrefix &&
        !excludeCodeSuffix &&
        req.query['excludeCodeContains'] !== undefined &&
        req.query['excludeCodeContains'] !== ''
          ? String(req.query['excludeCodeContains']).slice(0, 32)
          : undefined;
      // Stage 424
      const codeContains =
        !codePrefix &&
        !codeSuffix &&
        !excludeCodeContains &&
        req.query['codeContains'] !== undefined &&
        req.query['codeContains'] !== ''
          ? String(req.query['codeContains']).slice(0, 32)
          : undefined;
      const kindContains =
        !kind &&
        !kindPrefix &&
        req.query['kindContains'] !== undefined &&
        req.query['kindContains'] !== ''
          ? String(req.query['kindContains']).slice(0, 32)
          : undefined;
      // Stage 444
      const descriptionContains =
        req.query['descriptionContains'] !== undefined &&
        req.query['descriptionContains'] !== ''
          ? String(req.query['descriptionContains']).slice(0, 64)
          : undefined;
      // Stage 491
      const codeExact =
        req.query['code'] !== undefined && req.query['code'] !== ''
          ? String(req.query['code']).slice(0, 32)
          : undefined;
      // Stage 501
      const excludeCode =
        !codeExact &&
        req.query['excludeCode'] !== undefined &&
        req.query['excludeCode'] !== ''
          ? String(req.query['excludeCode']).slice(0, 32)
          : undefined;
      // Stage 482
      const description =
        !descriptionContains &&
        req.query['description'] !== undefined &&
        req.query['description'] !== ''
          ? String(req.query['description']).slice(0, 128)
          : undefined;
      // Stage 225/245
      const rawPct = String(req.query['hasPercentDiscount'] ?? '').toLowerCase();
      let hasPercentDiscount: boolean | undefined;
      if (rawPct === 'true' || rawPct === '1' || rawPct === 'yes') hasPercentDiscount = true;
      else if (rawPct === 'false' || rawPct === '0' || rawPct === 'no') hasPercentDiscount = false;
      const rawFix = String(req.query['hasFixedDiscount'] ?? '').toLowerCase();
      let hasFixedDiscount: boolean | undefined;
      if (rawFix === 'true' || rawFix === '1' || rawFix === 'yes') hasFixedDiscount = true;
      else if (rawFix === 'false' || rawFix === '0' || rawFix === 'no') hasFixedDiscount = false;
      res.json(
        await service.listPromos(deps, {
          includeDisabled,
          q,
          kind,
          limit,
          offset,
          sort,
          minDiscountPaisa,
          maxDiscountPaisa,
          minDiscountPercent,
          codePrefix,
          maxDiscountPercent,
          codeSuffix,
          hasPercentDiscount,
          hasFixedDiscount,
          excludeKind,
          kindPrefix,
          excludeCodePrefix,
          excludeCodeSuffix,
          excludeKindPrefix,
          excludeKindSuffix,
          excludeCodeContains,
          codeContains,
          kindContains,
          descriptionContains,
          description,
          code: codeExact,
          excludeCode,
        }),
      );
    }),
  );

  configRoutes.get(
    '/promos/:code',
    requireAuth,
    asyncHandler(async (req, res) => {
      const code = req.params['code'] as string;
      if (!code?.trim()) throw badRequest('code required');
      res.json(await service.getPromo(code, deps));
    }),
  );

  /** Admin-only: write Redis overlay for a known promo code. */
  configRoutes.patch(
    '/promos/:code',
    requireAuth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const code = req.params['code'] as string;
      if (!code?.trim()) throw badRequest('code required');
      const patch = parsePromoPatch(req.body);
      res.json(await service.updatePromo(code, patch, deps));
    }),
  );

  configRoutes.get(
    '/flags',
    requireAuth,
    asyncHandler(async (req, res) => {
      // Stage 70: optional ?enabled=true|false
      const raw = String(req.query['enabled'] ?? '').toLowerCase();
      let enabled: boolean | undefined;
      if (raw === 'true' || raw === '1' || raw === 'yes') enabled = true;
      else if (raw === 'false' || raw === '0' || raw === 'no') enabled = false;
      // Stage 72: optional ?q=
      const q = req.query['q'] ? String(req.query['q']) : undefined;
      // Stage 104: optional ?limit=
      let limit: number | undefined;
      if (req.query['limit'] !== undefined && req.query['limit'] !== '') {
        const n = Number(req.query['limit']);
        if (!Number.isInteger(n) || n < 1 || n > 100) {
          throw badRequest('limit must be an integer 1–100');
        }
        limit = n;
      }
      // Stage 114: optional ?offset=
      let offset: number | undefined;
      if (req.query['offset'] !== undefined && req.query['offset'] !== '') {
        const n = Number(req.query['offset']);
        if (!Number.isInteger(n) || n < 0 || n > 10_000) {
          throw badRequest('offset must be an integer 0–10000');
        }
        offset = n;
      }
      // Stage 129: optional ?killSwitch=
      const rawKill = String(req.query['killSwitch'] ?? '').toLowerCase();
      let killSwitch: boolean | undefined;
      if (rawKill === 'true' || rawKill === '1' || rawKill === 'yes') killSwitch = true;
      else if (rawKill === 'false' || rawKill === '0' || rawKill === 'no') killSwitch = false;
      // Stage 135/235/255: optional ?sort=
      let sort:
        | 'key_asc'
        | 'key_desc'
        | 'description_asc'
        | 'description_desc'
        | 'enabled_asc'
        | 'enabled_desc'
        | undefined;
      if (req.query['sort'] !== undefined && req.query['sort'] !== '') {
        const s = String(req.query['sort']);
        if (
          s !== 'key_asc' &&
          s !== 'key_desc' &&
          s !== 'description_asc' &&
          s !== 'description_desc' &&
          s !== 'enabled_asc' &&
          s !== 'enabled_desc'
        ) {
          throw badRequest(
            'sort must be key_asc, key_desc, description_asc, description_desc, enabled_asc, or enabled_desc',
          );
        }
        sort = s;
      }
      // Stage 145/181: keyPrefix / keySuffix
      const keyPrefix =
        req.query['keyPrefix'] !== undefined && req.query['keyPrefix'] !== ''
          ? String(req.query['keyPrefix']).slice(0, 64)
          : undefined;
      const keySuffix =
        !keyPrefix &&
        req.query['keySuffix'] !== undefined &&
        req.query['keySuffix'] !== ''
          ? String(req.query['keySuffix']).slice(0, 64)
          : undefined;
      // Stage 275
      const key =
        req.query['key'] !== undefined && req.query['key'] !== ''
          ? String(req.query['key']).slice(0, 64)
          : undefined;
      // Stage 295
      const excludeKey =
        !key &&
        req.query['excludeKey'] !== undefined &&
        req.query['excludeKey'] !== ''
          ? String(req.query['excludeKey']).slice(0, 64)
          : undefined;
      // Stage 315
      const excludeKeyPrefix =
        !key &&
        !excludeKey &&
        req.query['excludeKeyPrefix'] !== undefined &&
        req.query['excludeKeyPrefix'] !== ''
          ? String(req.query['excludeKeyPrefix']).slice(0, 64)
          : undefined;
      // Stage 335
      const excludeKeySuffix =
        !key &&
        !excludeKey &&
        !excludeKeyPrefix &&
        req.query['excludeKeySuffix'] !== undefined &&
        req.query['excludeKeySuffix'] !== ''
          ? String(req.query['excludeKeySuffix']).slice(0, 64)
          : undefined;
      // Stage 355
      const excludeKeyContains =
        !key &&
        !excludeKey &&
        !excludeKeyPrefix &&
        !excludeKeySuffix &&
        req.query['excludeKeyContains'] !== undefined &&
        req.query['excludeKeyContains'] !== ''
          ? String(req.query['excludeKeyContains']).slice(0, 64)
          : undefined;
      // Stage 195/215
      const descriptionPrefix =
        req.query['descriptionPrefix'] !== undefined &&
        req.query['descriptionPrefix'] !== ''
          ? String(req.query['descriptionPrefix']).slice(0, 64)
          : undefined;
      const descriptionSuffix =
        !descriptionPrefix &&
        req.query['descriptionSuffix'] !== undefined &&
        req.query['descriptionSuffix'] !== ''
          ? String(req.query['descriptionSuffix']).slice(0, 64)
          : undefined;
      // Stage 375
      const excludeDescriptionContains =
        req.query['excludeDescriptionContains'] !== undefined &&
        req.query['excludeDescriptionContains'] !== ''
          ? String(req.query['excludeDescriptionContains']).slice(0, 64)
          : undefined;
      // Stage 395
      const excludeDescriptionPrefix =
        !descriptionPrefix &&
        req.query['excludeDescriptionPrefix'] !== undefined &&
        req.query['excludeDescriptionPrefix'] !== ''
          ? String(req.query['excludeDescriptionPrefix']).slice(0, 64)
          : undefined;
      const excludeDescriptionSuffix =
        !descriptionPrefix &&
        !descriptionSuffix &&
        !excludeDescriptionPrefix &&
        req.query['excludeDescriptionSuffix'] !== undefined &&
        req.query['excludeDescriptionSuffix'] !== ''
          ? String(req.query['excludeDescriptionSuffix']).slice(0, 64)
          : undefined;
      // Stage 415
      const keyContains =
        !key &&
        !keyPrefix &&
        !keySuffix &&
        req.query['keyContains'] !== undefined &&
        req.query['keyContains'] !== ''
          ? String(req.query['keyContains']).slice(0, 64)
          : undefined;
      // Stage 435
      const descriptionContains =
        !descriptionPrefix &&
        !descriptionSuffix &&
        req.query['descriptionContains'] !== undefined &&
        req.query['descriptionContains'] !== ''
          ? String(req.query['descriptionContains']).slice(0, 64)
          : undefined;
      // Stage 455
      const description =
        !descriptionPrefix &&
        !descriptionSuffix &&
        !descriptionContains &&
        req.query['description'] !== undefined &&
        req.query['description'] !== ''
          ? String(req.query['description']).slice(0, 128)
          : undefined;
      // Stage 516
      const excludeDescription =
        !description &&
        req.query['excludeDescription'] !== undefined &&
        req.query['excludeDescription'] !== ''
          ? String(req.query['excludeDescription']).slice(0, 128)
          : undefined;
      res.json(
        await service.listFlags(deps, {
          enabled,
          q,
          descriptionPrefix,
          descriptionSuffix,
          limit,
          offset,
          killSwitch,
          sort,
          keyPrefix,
          keySuffix,
          key,
          excludeKey,
          excludeKeyPrefix,
          excludeKeySuffix,
          excludeKeyContains,
          excludeDescriptionContains,
          excludeDescriptionPrefix,
          excludeDescriptionSuffix,
          keyContains,
          descriptionContains,
          description,
        }),
      );
    }),
  );

  configRoutes.get(
    '/flags/:key',
    requireAuth,
    asyncHandler(async (req, res) => {
      const key = req.params['key'] as string;
      if (!key?.trim()) throw badRequest('key required');
      res.json(await service.getFlag(key, deps));
    }),
  );

  /** Admin-only: hot-update a city's Redis overlay (effective immediately). */
  configRoutes.patch(
    '/cities/:slug',
    requireAuth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const slug = req.params['slug'] as string;
      if (!slug?.trim()) throw badRequest('slug required');
      const patch = parseCityPatch(req.body);
      res.json(await service.updateCity(slug, patch, deps));
    }),
  );

  /** Admin-only: write Redis overlay for a known flag key. */
  configRoutes.patch(
    '/flags/:key',
    requireAuth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const key = req.params['key'] as string;
      if (!key?.trim()) throw badRequest('key required');
      const patch = parseFlagPatch(req.body);
      res.json(await service.updateFlag(key, patch, deps));
    }),
  );

  return configRoutes;
}

export const configRoutes: ReturnType<typeof Router> = createConfigRoutes();
