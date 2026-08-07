/**
 * @faltu/feature-flags — client-side flag SDK (FEATURE_FLAGS.md).
 *
 * Fetches the flag list from the monolith (`/config/flags`), caches it, and
 * evaluates flags locally with the same semantics as the server
 * `evaluateFlag`: killSwitch → afterDate → userIds → cohorts → devices →
 * geoAreas → rolloutPercentage → enabled.
 */

export interface FlagGeoArea {
  lat: number;
  lng: number;
  radiusKm: number;
}

export interface FlagState {
  key: string;
  description: string;
  enabled: boolean;
  killSwitch: boolean;
  rolloutPercentage?: number;
  userIds?: string[];
  cohorts?: string[];
  devices?: string[];
  geoAreas?: FlagGeoArea[];
  afterDate?: string;
}

export interface FlagEvalContext {
  userId?: string;
  cohorts?: string[];
  device?: string;
  geo?: { lat: number; lng: number };
}

export interface FeatureFlagClientOptions {
  /** Base URL of the monolith, e.g. https://api.example.com. */
  baseUrl: string;
  /** Custom fetch impl (tests / SSR). Defaults to global fetch. */
  fetchImpl?: typeof fetch;
  /** List cache TTL (ms). Default 60_000. */
  cacheMs?: number;
  /** Extra headers (e.g. Authorization for admin patch). */
  headers?: Record<string, string>;
}

export interface FlagPatch {
  enabled?: boolean;
  killSwitch?: boolean;
  rolloutPercentage?: number;
  userIds?: string[];
  cohorts?: string[];
  devices?: string[];
  geoAreas?: FlagGeoArea[];
  afterDate?: string;
}

/** Deterministic 32-bit FNV-1a — must match the server's bucketing. */
function fnv1a(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function haversineKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Mirror of the server-side evaluation (service.ts `evaluateFlag`). */
export function evaluateFlag(flag: FlagState, ctx: FlagEvalContext = {}): boolean {
  if (flag.killSwitch) return false;
  if (flag.afterDate && Date.now() >= Date.parse(flag.afterDate)) return true;
  if (flag.userIds?.includes(ctx.userId ?? '')) return true;
  if (ctx.cohorts?.some((c) => flag.cohorts?.includes(c))) return true;
  if (flag.devices?.includes(ctx.device ?? '')) return true;
  const geo = ctx.geo;
  if (
    geo &&
    flag.geoAreas?.some((a) => haversineKm(geo, { lat: a.lat, lng: a.lng }) <= a.radiusKm)
  ) {
    return true;
  }
  const pct = flag.rolloutPercentage ?? 100;
  if (pct >= 100) return flag.enabled;
  if (pct <= 0 || !ctx.userId) return false;
  return flag.enabled && fnv1a(`${flag.key}:${ctx.userId}`) % 100 < pct;
}

export interface FeatureFlagClient {
  /** Evaluate a flag locally (cache + optional refresh). Unknown flags → false. */
  isEnabled(key: string, ctx?: FlagEvalContext): Promise<boolean>;
  /** Full cached flag state, or null when unknown/not loaded. */
  flag(key: string): Promise<FlagState | null>;
  /** Raw cached flag list. */
  flags(): Promise<FlagState[]>;
  /** Force re-fetch of the flag list. */
  refresh(): Promise<FlagState[]>;
  /** Admin write; invalidates the cache. Throws on HTTP error. */
  patch(key: string, body: FlagPatch): Promise<FlagState>;
}

export function createFeatureFlagClient(options: FeatureFlagClientOptions): FeatureFlagClient {
  const fetchImpl = options.fetchImpl ?? fetch;
  const cacheMs = options.cacheMs ?? 60_000;
  let cache: { at: number; flags: FlagState[] } | null = null;

  async function load(): Promise<FlagState[]> {
    const res = await fetchImpl(`${options.baseUrl}/config/flags`, {
      headers: { Accept: 'application/json', ...options.headers },
    });
    if (!res.ok) {
      throw new Error(`feature-flags: GET /config/flags → ${res.status}`);
    }
    const data = (await res.json()) as unknown;
    if (!Array.isArray(data)) {
      throw new Error('feature-flags: unexpected flags payload');
    }
    cache = { at: Date.now(), flags: data as FlagState[] };
    return cache.flags;
  }

  async function flags(): Promise<FlagState[]> {
    if (cache && Date.now() - cache.at < cacheMs) return cache.flags;
    try {
      return await load();
    } catch {
      // stale cache still beats failing (fail-open on refresh errors)
      return cache?.flags ?? [];
    }
  }

  return {
    async isEnabled(key, ctx) {
      const list = await flags();
      const flag = list.find((f) => f.key === key);
      return flag ? evaluateFlag(flag, ctx) : false;
    },
    async flag(key) {
      const list = await flags();
      return list.find((f) => f.key === key) ?? null;
    },
    flags,
    async refresh() {
      return load();
    },
    async patch(key, body) {
      const res = await fetchImpl(`${options.baseUrl}/config/flags/${encodeURIComponent(key)}`, {
        method: 'PATCH',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          ...options.headers,
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        throw new Error(`feature-flags: PATCH /config/flags/${key} → ${res.status}`);
      }
      const flag = (await res.json()) as FlagState;
      // merge into cache so subsequent isEnabled sees the write immediately
      cache = {
        at: Date.now(),
        flags: [...(cache?.flags ?? []).filter((f) => f.key !== flag.key), flag],
      };
      return flag;
    },
  };
}
