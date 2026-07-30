/** Stage 2 lite location helpers — no H3 / map-match. */

export type LatLng = { lat: number; lng: number };

export type RiderLocation = {
  riderId: string;
  lat: number;
  lng: number;
  updatedAt: string;
  /** Phase 2: vehicle type (bike, scooter, ev-bike, ev-scooter, car, ev-car). */
  vehicleType?: string;
};

const LOC_KEY = (riderId: string) => `werone:rider:loc:${riderId}`;
const LOC_TTL_SEC = 86_400; // 24h

/** In-process fallback when Redis KV not injected. */
const mem = new Map<string, RiderLocation>();

export type LocationKv = {
  get: (key: string) => Promise<string | null>;
  set: (key: string, value: string, ttlSec: number) => Promise<void>;
};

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
): Promise<RiderLocation> {
  const loc: RiderLocation = {
    riderId,
    lat,
    lng,
    updatedAt: new Date().toISOString(),
    vehicleType,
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
