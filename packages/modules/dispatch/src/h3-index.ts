/**
 * H3 Geo-Indexing (GEO_INDEXING.md): hexagonal-grid rider membership at
 * resolution 9 (~170m hexes) for nearest-rider kRing queries. Coarse
 * geohash buckets (geo-index.ts) keep serving wide radius pool scans —
 * a 25km query against res-9 hexes would fan out ~14k cells. Same plain
 * hash-KV surface so the monolith wires one Redis adapter for both.
 */

import { latLngToCell, gridDiskDistances } from 'h3-js';
import { haversineKm, type RiderLocation } from './location.js';
import { STALE_MS, type GeoBucketKv } from './geo-index.js';

/** GEO_INDEXING.md: dispatch nearest-rider resolution. Hex edge ≈ 170m. */
export const H3_DISPATCH_RESOLUTION = 9;
/** kRing bound per LOCATION_INGESTION.md (k_ring ≤ 4) → ≤61 cells. */
export const H3_MAX_K_RING = 4;
const BUCKET_TTL_SEC = 86_400;

const bucketKey = (cell: string) => `werone:h3:${cell}`;
const trackKey = (riderId: string) => `werone:h3:idx:${riderId}`;

/** Insert/refresh a rider's H3 hex membership (moves buckets on drift). */
export async function h3IndexUpsert(loc: RiderLocation, kv: GeoBucketKv): Promise<void> {
  const cell = latLngToCell(loc.lat, loc.lng, H3_DISPATCH_RESOLUTION);
  const prev = await kv.get(trackKey(loc.riderId));
  if (prev && prev !== cell) {
    await kv.hdel(bucketKey(prev), loc.riderId);
  }
  await kv.hset(bucketKey(cell), loc.riderId, JSON.stringify(loc));
  await kv.set(trackKey(loc.riderId), cell, BUCKET_TTL_SEC);
  await kv.expire?.(bucketKey(cell), BUCKET_TTL_SEC);
}

/**
 * Riders in the `kRing` hexagonal rings around a point, ranked nearest-first.
 * Freshness + exact haversine filter applied like the geohash index.
 */
export async function findNearestRidersH3(
  anchor: { lat: number; lng: number },
  kRing: number,
  kv: GeoBucketKv,
  limit = 5,
): Promise<RiderLocation[]> {
  const center = latLngToCell(anchor.lat, anchor.lng, H3_DISPATCH_RESOLUTION);
  const cells = gridDiskDistances(center, kRing).flat();
  const out: RiderLocation[] = [];
  const now = Date.now();
  for (const cell of cells) {
    const entries = await kv.hgetall(bucketKey(cell));
    for (const raw of Object.values(entries)) {
      try {
        const loc = JSON.parse(raw) as RiderLocation;
        if (now - new Date(loc.updatedAt).getTime() > STALE_MS) continue;
        out.push(loc);
      } catch {
        // skip corrupt entry
      }
    }
  }
  return out.sort(
    (a, b) => haversineKm(anchor, a) - haversineKm(anchor, b),
  ).slice(0, limit);
}
