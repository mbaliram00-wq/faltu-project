/** Stage 2 lite location helpers — no H3 / map-match. */

import { AppError } from '@faltu/utils/error';

export interface LatLng { lat: number; lng: number }

export interface RiderLocation {
  riderId: string;
  lat: number;
  lng: number;
  updatedAt: string;
  /** Phase 2: vehicle type (bike, scooter, ev-bike, ev-scooter, car, ev-car). */
  vehicleType?: string;
  /** Client-reported GPS speed, km/h. */
  speed?: number;
  /** Degrees clockwise from north. */
  heading?: number;
  /** GPS accuracy radius, meters. */
  accuracy?: number;
  /** Device battery percent. */
  batteryLevel?: number;
}

/** Optional telemetry a ping can carry beyond lat/lng (LOCATION_INGESTION.md). */
export type LocationExtra = Pick<
  RiderLocation,
  'speed' | 'heading' | 'accuracy' | 'batteryLevel'
>;

/** Fraud ceiling (LOCATION_INGESTION.md): above this a ping is GPS spoof/teleport. */
export const MAX_RIDER_SPEED_KMH = 250;

const LOC_KEY = (riderId: string) => `werone:rider:loc:${riderId}`;
// ponytail: TTL is the off-shift sweeper — rider app pings every 15s, so any
// 60s with no ping means offline; drop them, never let a 23h-old fix rank "near"
const LOC_TTL_SEC = 60;

/** In-process fallback when Redis KV not injected. */
const mem = new Map<string, RiderLocation>();

/** LOCATION_INGESTION.md: 1 ping / 5s per rider, burst 1. */
export const LOCATION_PING_MIN_INTERVAL_SEC = 5;
/** LOCATION_INGESTION.md: batch ingest 1 / 10s per rider (analytics replay). */
export const LOCATION_BATCH_MIN_INTERVAL_SEC = 10;
const RATE_KEY = (riderId: string) => `werone:loc:rate:${riderId}`;

/**
 * Throttle guard for GPS pings — 429 RATE_LIMITED + Retry-After when the last
 * ping is < interval old. Key presence is the gate (TTL clears it in Redis).
 */
export async function assertPingAllowed(
  kv: LocationKv,
  riderId: string,
  intervalSec: number = LOCATION_PING_MIN_INTERVAL_SEC,
): Promise<void> {
  if (await kv.get(RATE_KEY(riderId))) {
    throw new AppError(
      429,
      'RATE_LIMITED',
      `Location pings limited to 1 per ${intervalSec} seconds`,
      undefined,
      { 'Retry-After': String(intervalSec) },
    );
  }
  await kv.set(RATE_KEY(riderId), '1', intervalSec);
}

export interface LocationKv {
  get: (key: string) => Promise<string | null>;
  set: (key: string, value: string, ttlSec: number) => Promise<void>;
}

/** Great-circle distance in km (WGS84 sphere). */
export function haversineKm(a: LatLng, b: LatLng): number {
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

/**
 * Score for auto-assign: load primary, distance secondary when known.
 * Missing location → large distance penalty so known-near riders win ties.
 */
export function scoreRider(opts: {
  load: number;
  distanceKm: number | null;
}): number {
  const dist = opts.distanceKm == null ? 50 : opts.distanceKm;
  return opts.load * 10 + dist;
}

/**
 * Pick best rider: lowest score; ties keep earlier pool entry.
 */
export function pickBestRider(
  pool: string[],
  loadByRider: Record<string, number>,
  distanceByRider: Record<string, number | null>,
): string {
  if (pool.length === 0) throw new Error('rider pool empty');
  let best = pool[0]!;
  let bestScore = scoreRider({
    load: loadByRider[best] ?? 0,
    distanceKm: distanceByRider[best] ?? null,
  });
  for (let i = 1; i < pool.length; i++) {
    const id = pool[i]!;
    const s = scoreRider({
      load: loadByRider[id] ?? 0,
      distanceKm: distanceByRider[id] ?? null,
    });
    if (s < bestScore) {
      best = id;
      bestScore = s;
    }
  }
  return best;
}

export async function saveRiderLocation(
  riderId: string,
  lat: number,
  lng: number,
  kv?: LocationKv,
  vehicleType?: string,
  extra?: LocationExtra,
): Promise<RiderLocation> {
  const loc: RiderLocation = {
    riderId,
    lat,
    lng,
    updatedAt: new Date().toISOString(),
    vehicleType,
    ...extra,
  };
  const raw = JSON.stringify(loc);
  if (kv) {
    try {
      await kv.set(LOC_KEY(riderId), raw, LOC_TTL_SEC);
    } catch {
      mem.set(riderId, loc);
    }
  } else {
    mem.set(riderId, loc);
  }
  return loc;
}

export async function readRiderLocation(
  riderId: string,
  kv?: LocationKv,
): Promise<RiderLocation | null> {
  if (kv) {
    try {
      const raw = await kv.get(LOC_KEY(riderId));
      if (raw) return JSON.parse(raw) as RiderLocation;
    } catch {
      /* fall through to mem */
    }
  }
  return mem.get(riderId) ?? null;
}

export async function readRiderLocations(
  riderIds: string[],
  kv?: LocationKv,
): Promise<RiderLocation[]> {
  const out: RiderLocation[] = [];
  for (const id of riderIds) {
    const loc = await readRiderLocation(id, kv);
    if (loc) out.push(loc);
  }
  return out;
}

/** Test helper — clear in-memory locations. */
export function clearMemoryLocations(): void {
  mem.clear();
}
