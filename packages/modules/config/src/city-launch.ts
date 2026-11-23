import { badRequest, conflict, notFound } from '@faltu/utils/error';
import { DEFAULT_CITIES } from './defaults.js';

/**
 * A proposal is not an active CityConfig. Only explicitly supplied operator
 * inputs are stored; no Gurgaon or Bengaluru fee/hours/coordinate fallback.
 */
export interface CityLaunchDraftInput {
  slug: string;
  name: string;
  proposedConfig: Record<string, string | number>;
}

export interface CityLaunchDraftRow extends CityLaunchDraftInput {
  state: string;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface CityLaunchDraftDb {
  cityLaunchDraft?: {
    create: unknown;
    findUnique: unknown;
  };
}

export interface CityLaunchReadiness {
  /** Configuration completeness is not permission to serve traffic. */
  configComplete: boolean;
  missingFields: string[];
  validationIssues: string[];
  /** Publication is deliberately unavailable until approval/state transitions exist. */
  publishAllowed: false;
  blockers: string[];
}

/**
 * Deterministic read-only triage of an operator proposal. This does not
 * approve or activate a city: the existing CityLaunchDraft table is DRAFT-only
 * and operating capacity / legal approval have no authoritative records yet.
 */
export function assessCityLaunchReadiness(draft: CityLaunchDraftRow): CityLaunchReadiness {
  const requiredFields = [
    'timezone', 'lat', 'lng', 'radiusKm', 'deliveryFeePaisa',
    'freeDeliveryAbovePaisa', 'slaMinutes', 'openLocal', 'closeLocal',
  ];
  const config = draft.proposedConfig;
  const safeConfig: Record<string, unknown> = config && typeof config === 'object' && !Array.isArray(config)
    ? config
    : {};
  const missingFields = requiredFields.filter((field) =>
    !Object.prototype.hasOwnProperty.call(safeConfig, field) ||
    safeConfig[field] === null || safeConfig[field] === undefined,
  );
  const validationIssues: string[] = [];
  try {
    // Recheck durable JSON: a historical or out-of-band write can bypass the
    // request parser. Never turn malformed stored values into default fees.
    parseCityLaunchDraft({ ...safeConfig, slug: draft.slug, name: draft.name });
  } catch {
    validationIssues.push('PROPOSED_CITY_CONFIG_INVALID');
  }
  if (draft.state !== 'DRAFT') {
    validationIssues.push('UNEXPECTED_CITY_DRAFT_STATE');
  }
  const configComplete = missingFields.length === 0 && validationIssues.length === 0;
  return {
    configComplete,
    missingFields,
    validationIssues,
    publishAllowed: false,
    blockers: [
      ...(!configComplete ? ['CITY_CONFIG_INCOMPLETE_OR_INVALID'] : []),
      'OPERATIONS_OUTLET_AND_RIDER_CAPACITY_NOT_VERIFIED',
      'LEGAL_AND_FINANCE_APPROVAL_NOT_RECORDED',
      'CITY_PUBLICATION_WORKFLOW_NOT_IMPLEMENTED',
    ],
  };
}


const allowed = new Set([
  'slug', 'name', 'timezone', 'lat', 'lng', 'radiusKm',
  'deliveryFeePaisa', 'freeDeliveryAbovePaisa', 'slaMinutes',
  'openLocal', 'closeLocal',
]);
const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_PG_INT = 2_147_483_647;

export function parseCityLaunchDraft(body: unknown): CityLaunchDraftInput {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw badRequest('JSON object required');
  }
  const input = body as Record<string, unknown>;
  if (Object.keys(input).some((key) => !allowed.has(key))) {
    throw badRequest('Unsupported city draft field');
  }
  const slug = input['slug'];
  const name = input['name'];
  if (typeof slug !== 'string' || slug.length < 2 || slug.length > 48 ||
    !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(slug)) {
    throw badRequest('slug must be a lowercase city identifier (2–48 chars)');
  }
  if (DEFAULT_CITIES.some((city) => city.slug === slug)) {
    throw conflict('City already exists in the active legacy registry', {
      code: 'CITY_ALREADY_CONFIGURED',
    });
  }
  if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 80) {
    throw badRequest('name must contain 2–80 characters');
  }

  const proposedConfig: Record<string, string | number> = {};
  for (const field of ['deliveryFeePaisa', 'freeDeliveryAbovePaisa'] as const) {
    if (field in input) {
      const value = input[field];
      if (typeof value !== 'number' || !Number.isSafeInteger(value) ||
          value < 0 || value > MAX_PG_INT) {
        throw badRequest(`${field} must be a non-negative 32-bit integer (paisa)`);
      }
      proposedConfig[field] = value;
    }
  }
  if ('slaMinutes' in input) {
    const value = input['slaMinutes'];
    if (typeof value !== 'number' || !Number.isSafeInteger(value) ||
        value < 1 || value > MAX_PG_INT) {
      throw badRequest('slaMinutes must be a positive integer');
    }
    proposedConfig['slaMinutes'] = value;
  }
  if ('radiusKm' in input) {
    const value = input['radiusKm'];
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > 100) {
      throw badRequest('radiusKm must be > 0 and ≤ 100');
    }
    proposedConfig['radiusKm'] = value;
  }

  // Coordinates and hours are atomic pairs; never infer the missing half
  // from a legacy city, approximate address, or client device.
  if (('lat' in input) !== ('lng' in input)) {
    throw badRequest('lat and lng must be provided together');
  }
  if ('lat' in input) {
    const lat = input['lat'];
    const lng = input['lng'];
    if (typeof lat !== 'number' || !Number.isFinite(lat) || lat < -90 || lat > 90 ||
        typeof lng !== 'number' || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      throw badRequest('lat/lng must be valid coordinates');
    }
    proposedConfig['lat'] = lat;
    proposedConfig['lng'] = lng;
  }
  if (('openLocal' in input) !== ('closeLocal' in input)) {
    throw badRequest('openLocal and closeLocal must be provided together');
  }
  for (const field of ['openLocal', 'closeLocal'] as const) {
    if (field in input) {
      const value = input[field];
      if (typeof value !== 'string' || !hhmm.test(value)) {
        throw badRequest(`${field} must be HH:MM (24h)`);
      }
      proposedConfig[field] = value;
    }
  }
  if ('timezone' in input) {
    const timezone = input['timezone'];
    if (typeof timezone !== 'string' || !timezone ||
        timezone.length > 80) {
      throw badRequest('timezone must be an explicit IANA time zone');
    }
    try {
      new Intl.DateTimeFormat('en', { timeZone: timezone });
    } catch {
      throw badRequest('timezone must be an explicit IANA time zone');
    }
    proposedConfig['timezone'] = timezone;
  }
  return { slug, name: name.trim(), proposedConfig };
}

/**
 * Draft-only repository dependency; the monolith injects Prisma at the
 * composition root. The database itself CHECKs state='DRAFT'.
 */
export async function createCityLaunchDraft(
  input: CityLaunchDraftInput,
  actorId: string,
  db: CityLaunchDraftDb | undefined,
): Promise<CityLaunchDraftRow> {
  if (!db?.cityLaunchDraft?.create) {
    throw conflict('City launch draft storage is not configured', { code: 'CITY_DRAFT_STORAGE_UNAVAILABLE' });
  }
  if (!actorId) throw badRequest('Authenticated actor required');
  // The service must revalidate in case a future caller skips the HTTP parser.
  const checked = parseCityLaunchDraft({
    ...(input.proposedConfig ?? {}),
    slug: input.slug,
    name: input.name,
  });
  try {
    return await (db.cityLaunchDraft.create as (args: {
      data: { slug: string; name: string; proposedConfig: Record<string, string | number>; state: 'DRAFT'; createdBy: string };
    }) => Promise<CityLaunchDraftRow>)({
      data: { ...checked, state: 'DRAFT', createdBy: actorId },
    });
  } catch (error) {
    if ((error as { code?: string } | null)?.code === 'P2002') {
      throw conflict('City launch draft slug already exists', { code: 'CITY_DRAFT_ALREADY_EXISTS' });
    }
    throw error;
  }
}

export async function getCityLaunchDraft(
  slug: string,
  db: CityLaunchDraftDb | undefined,
): Promise<CityLaunchDraftRow> {
  if (!db?.cityLaunchDraft?.findUnique) {
    throw conflict('City launch draft storage is not configured', { code: 'CITY_DRAFT_STORAGE_UNAVAILABLE' });
  }
  if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 48) {
    throw badRequest('Invalid city draft slug');
  }
  const row = await (db.cityLaunchDraft.findUnique as (
    args: { where: { slug: string } },
  ) => Promise<CityLaunchDraftRow | null>)({ where: { slug } });
  if (!row) throw notFound('City launch draft');
  return row;
}
