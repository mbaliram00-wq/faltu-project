/**
 * H3 Geo-Indexing (GEO_INDEXING.md): hexagonal-grid rider membership at
 * resolution 9 (~170m hexes) for nearest-rider kRing queries. Coarse
 * geohash buckets (geo-index.ts) keep serving wide radius pool scans —
 * a 25km query against res-9 hexes would fan out ~14k cells. Same plain
 * hash-KV surface so the monolith wires one Redis adapter for both.
 */

import { latLngToCell, gridDiskDistances } from 'h3-js';
import { haversineKm } from '@faltu/utils/geo';
import type { RiderLocation } from './location.js';
import { STALE_MS, type GeoBucketKv } from './geo-index.js';

/** GEO_INDEXING.md: dispatch nearest-rider resolution. Hex edge ≈ 170m. */
export const H3_DISPATCH_RESOLUTION = 9;
/** kRing bound per LOCATION_INGESTION.md (k_ring ≤ 4) → ≤61 cells. */
export const H3_MAX_K_RING = 4;
const BUCKET_TTL_SEC = 86_400;

const bucketKey = (cell: string) => `faltu:h3:${cell}`;
const trackKey = (riderId: string) => `faltu:h3:idx:${riderId}`;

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

/**
 * Find nearest riders with automatic kRing widening + haversine fallback (B2.2).
 * Strategy:
 * 1. Try requested kRing (default 2)
 * 2. If empty, widen to kRing=3, then kRing=4
 * 3. If still empty, fall back to geo-index haversine scan (GEO_NEAR_RADIUS_KM)
 * Never returns 500 on empty geo — always returns empty array or haversine results.
 */
export async function findNearestRidersH3WithFallback(
  anchor: { lat: number; lng: number },
  kv: GeoBucketKv,
  deps: {
    geoIndexKv?: GeoBucketKv;
    locationKv?: import('./location.js').LocationKv;
    geoNearRadiusKm?: number;
    riderPool?: string[];
  },
  options: {
    initialKRing?: number;
    limit?: number;
  } = {},
): Promise<RiderLocation[]> {
  const { initialKRing = 2, limit = 5 } = options;
  const maxKRing = H3_MAX_K_RING;

  // Try widening kRing
  for (let k = initialKRing; k <= maxKRing; k++) {
    const riders = await findNearestRidersH3(anchor, k, kv, limit);
    if (riders.length > 0) {
      return riders;
    }
  }

  // Fallback to geo-index haversine scan (geo-index.ts)
  if (deps.geoIndexKv) {
    const { findNearbyRiders } = await import('./geo-index.js');
    const pool = deps.riderPool ?? [];
    if (pool.length > 0) {
      const near = await findNearbyRiders(
        anchor,
        deps.geoNearRadiusKm ?? 25,
        deps.geoIndexKv,
        pool.length * 2,
      );
      // Ensure freshness filter
      const now = Date.now();
      const fresh = near.filter(
        (r) => now - new Date(r.updatedAt).getTime() <= STALE_MS,
      );
      if (fresh.length > 0) {
        return fresh
          .sort((a, b) => haversineKm(anchor, a) - haversineKm(anchor, b))
          .slice(0, limit);
      }
    }
  }

  // Last resort: read all rider locations directly and haversine sort
  if (deps.locationKv && deps.riderPool) {
    const { readRiderLocations } = await import('./location.js');
    const locs = await readRiderLocations(deps.riderPool, deps.locationKv);
    const now = Date.now();
    const fresh = locs.filter(
      (r) => now - new Date(r.updatedAt).getTime() <= STALE_MS,
    );
    if (fresh.length > 0) {
      return fresh
        .sort((a, b) => haversineKm(anchor, a) - haversineKm(anchor, b))
        .slice(0, limit);
    }
  }

  return [];
}
