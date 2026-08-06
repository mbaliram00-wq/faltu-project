/**
 * ETA estimation (DELIVERY_MATCHING.md): Valhalla routing engine client with
 * haversine fallback. The dispatch offer path consumes `etaProvider` via
 * `createEtaProvider` — real road ETA when VALHALLA_URL is configured,
 * straight-line otherwise (fail-open, matching the injected-seam design).
 */

export interface LatLng {
  lat: number;
  lng: number;
}

export type EtaProvider = (from: LatLng, to: LatLng) => Promise<number>;

export interface ValhallaClientOpts {
  /** Base URL, e.g. `http://localhost:8002` */
  baseUrl: string;
  /** Costing model (default `auto`). */
  costing?: string;
  timeoutMs?: number;
  /** Injectable fetch (tests). */
  fetchImpl?: typeof fetch;
}

const DEFAULT_TIMEOUT_MS = 1500;

/**
 * Valhalla matrix API (`POST /sources_to_targets`). Returns travel time in
 * minutes. Throws on any non-2xx / parse failure — callers fail open.
 */
export async function valhallaEtaMin(
  from: LatLng,
  to: LatLng,
  opts: ValhallaClientOpts,
): Promise<number> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${opts.baseUrl.replace(/\/$/, '')}/sources_to_targets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sources: [{ lat: from.lat, lng: from.lng }],
        targets: [{ lat: to.lat, lng: to.lng }],
        costing: opts.costing ?? 'auto',
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      throw new Error(`valhalla ${res.status}: ${await res.text()}`);
    }
    const body = (await res.json()) as {
      sources_to_targets?: { time?: number }[][];
    };
    const timeSec = body.sources_to_targets?.[0]?.[0]?.time;
    if (typeof timeSec !== 'number' || !Number.isFinite(timeSec)) {
      throw new Error(`valhalla response missing time: ${JSON.stringify(body)}`);
    }
    return timeSec / 60;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Provider factory — road ETA via Valhalla when `valhallaUrl` is set,
 * otherwise haversine straight-line (km → minutes at city speed).
 */
export function createEtaProvider(opts: {
  valhallaUrl?: string;
  citySpeedKmh?: number;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): EtaProvider {
  const citySpeedKmh = opts.citySpeedKmh ?? 24;
  if (opts.valhallaUrl) {
    const clientOpts: ValhallaClientOpts = {
      baseUrl: opts.valhallaUrl,
      fetchImpl: opts.fetchImpl,
      timeoutMs: opts.timeoutMs,
    };
    return async (from, to) => {
      try {
        return await valhallaEtaMin(from, to, clientOpts);
      } catch {
        // Fail-open: routing engine down → straight-line estimate.
        return haversineKm(from, to) / citySpeedKmh * 60;
      }
    };
  }
  return async (from, to) => (haversineKm(from, to) / citySpeedKmh) * 60;
}

/** Great-circle distance (km), Earth radius 6371. */
export function haversineKm(a: LatLng, b: LatLng): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}
