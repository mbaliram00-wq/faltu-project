/**
 * ETA estimation (DELIVERY_MATCHING.md): Valhalla routing engine client with
 * haversine fallback. The dispatch offer path consumes `etaProvider` via
 * `createEtaProvider` — real road ETA when VALHALLA_URL is configured,
 * straight-line otherwise (fail-open, matching the injected-seam design).
 */

import { haversineKm } from '@faltu/utils/geo';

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
    // Zero is a real route (same origin and destination); a negative or
    // non-finite duration is a malformed answer and must fail open instead of
    // producing a negative ETA.
    if (typeof timeSec !== 'number' || !Number.isFinite(timeSec) || timeSec < 0) {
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

/** How a travel-time number was produced. */
export type EtaMode = 'road' | 'straight-line';

/** A travel-time answer plus how it was produced. */
export interface EtaAnswer {
  minutes: number;
  mode: EtaMode;
}

/**
 * Detailed provider — same numbers as {@link createEtaProvider}, but each
 * answer carries the mode it was produced with. A road ETA that failed open
 * to haversine reports 'straight-line', so a consumer never presents a
 * straight-line estimate as a road ETA.
 */
export function createDetailedEtaProvider(opts: {
  valhallaUrl?: string;
  citySpeedKmh?: number;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): (from: LatLng, to: LatLng) => Promise<EtaAnswer> {
  const citySpeedKmh = opts.citySpeedKmh ?? 24;
  const straight = (from: LatLng, to: LatLng): EtaAnswer => ({
    minutes: (haversineKm(from, to) / citySpeedKmh) * 60,
    mode: 'straight-line',
  });
  if (!opts.valhallaUrl) {
    return async (from, to) => straight(from, to);
  }
  const clientOpts: ValhallaClientOpts = {
    baseUrl: opts.valhallaUrl,
    fetchImpl: opts.fetchImpl,
    timeoutMs: opts.timeoutMs,
  };
  return async (from, to) => {
    try {
      return { minutes: await valhallaEtaMin(from, to, clientOpts), mode: 'road' };
    } catch {
      // Fail-open: routing engine down → straight-line estimate, labelled.
      return straight(from, to);
    }
  };
}

export * from './baseline.js';
