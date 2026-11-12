/**
 * Store serviceability coverage index (SERVICEABILITY.md target): GeoHash
 * tile → storeIds, resolution 7 (~0.3km cells) with resolution 6 (~0.9km)
 * sparse fallback. Plain Redis HASH buckets (same surface as the dispatch
 * geo index). Pure — kv injected; monolith wires Redis, tests use memStoreGeoKv.
 *
 * Coverage = BFS of cells whose CENTER is within radius + half-diagonal of the
 * store (cell-intersects-circle approximation). Lookup = point's cell + 8
 * neighbors — a point inside the radius always hits a covered cell, so no
 * boundary-snap misses (the lattice-sampling approach geohashCells gives
 * drops edge cells; this one cannot).
 */
import { geohashDecode, geohashEncode, geohashNeighbors, haversineKm } from '@faltu/utils/geo';
import type { HashStringKv } from '@faltu/utils/kv';

/** Default tile resolution (doc default 7). */
export const STORE_GEO_PRECISION = 7;
/** Sparse-area fallback when the default resolution has no coverage. */
export const STORE_GEO_FALLBACK_PRECISION = 6;

const KM_PER_DEG = 111.32;

/** Half cell diagonal (km) — edge-dilation so edge points never miss. */
export function storeGeoHalfDiagKm(precision: number): number {
  const latSpan = 180 / 2 ** Math.ceil((precision * 5) / 2);
  const lngSpan = 360 / 2 ** Math.floor((precision * 5) / 2);
  return 0.5 * Math.sqrt((latSpan * KM_PER_DEG) ** 2 + (lngSpan * KM_PER_DEG) ** 2);
}

export interface StoreCoverage {
  storeId: string;
  lat: number;
  lng: number;
  radiusKm: number;
}

/** Plain hash-KV surface (Redis HASH in monolith). `expire` optional TTL refresh. */
export type StoreGeoKv = HashStringKv;

const bucketKey = (cell: string) => `faltu:geo:store:${cell}`;
const BUCKET_TTL_SEC = 86_400; // 24h

/** Cells intersecting a coverage circle (center within radius + half-diag). */
export function coveringCells(
  lat: number,
  lng: number,
  radiusKm: number,
  precision: number,
): string[] {
  const limit = radiusKm + storeGeoHalfDiagKm(precision);
  const start = geohashEncode(lat, lng, precision);
  const visited = new Set<string>([start]);
  const frontier = [start];
  const out: string[] = [];
  while (frontier.length > 0) {
    const cell = frontier.pop() as string;
    const center = geohashDecode(cell);
    if (haversineKm({ lat, lng }, center) <= limit) {
      out.push(cell);
      for (const n of geohashNeighbors(cell)) {
        if (!visited.has(n)) {
          visited.add(n);
          frontier.push(n);
        }
      }
    }
  }
  return out;
}

/**
 * Index one coverage circle into the GeoHash tiles it intersects.
 * Over-inclusion at edges is fine — callers verify exact distance.
 */
export async function geoIndexStoreCoverage(
  coverage: StoreCoverage,
  kv: StoreGeoKv,
  precision = STORE_GEO_PRECISION,
): Promise<string[]> {
  const cells = coveringCells(coverage.lat, coverage.lng, coverage.radiusKm, precision);
  for (const cell of cells) {
    await kv.hset(bucketKey(cell), coverage.storeId, '1');
    await kv.expire?.(bucketKey(cell), BUCKET_TTL_SEC);
  }
  return cells;
}

/** Index a list of coverages (rebuild). Returns tiles written. */
export async function geoIndexStoreCoverages(
  coverages: StoreCoverage[],
  kv: StoreGeoKv,
  precision = STORE_GEO_PRECISION,
): Promise<number> {
  const tiles = new Set<string>();
  for (const c of coverages) {
    for (const cell of await geoIndexStoreCoverage(c, kv, precision)) {
      tiles.add(cell);
    }
  }
  return tiles.size;
}

/** Clear one coverage from the index (store removed / radius shrunk). */
export async function geoRemoveStoreCoverage(
  coverage: StoreCoverage,
  kv: StoreGeoKv,
  precision = STORE_GEO_PRECISION,
): Promise<void> {
  for (const cell of coveringCells(coverage.lat, coverage.lng, coverage.radiusKm, precision)) {
    await kv.hdel(bucketKey(cell), coverage.storeId);
  }
}

/**
 * Replace one store's indexed coverage without dropping cells shared by the
 * old and new shapes. New cells are written first; only old-only cells are
 * removed. Exact serviceability remains the authority for every candidate.
 */
export async function geoReplaceStoreCoverage(
  previous: StoreCoverage | null,
  next: StoreCoverage,
  kv: StoreGeoKv,
  precision = STORE_GEO_PRECISION,
): Promise<void> {
  const nextCells = new Set(coveringCells(next.lat, next.lng, next.radiusKm, precision));
  const previousCells = previous
    ? coveringCells(previous.lat, previous.lng, previous.radiusKm, precision)
    : [];
  await geoIndexStoreCoverage(next, kv, precision);
  for (const cell of previousCells) {
    if (!nextCells.has(cell)) await kv.hdel(bucketKey(cell), next.storeId);
  }
}

/**
 * Candidate storeIds whose coverage contains the point: point's cell + 8
 * neighbors (boundary-safe), falling back to the coarser resolution when the
 * default returns nothing.
 */
export async function findCoveredStoreIds(
  kv: StoreGeoKv,
  point: { lat: number; lng: number },
  opts: { precision?: number; fallbackPrecision?: number } = {},
): Promise<string[]> {
  const precision = opts.precision ?? STORE_GEO_PRECISION;
  const fallback = opts.fallbackPrecision ?? STORE_GEO_FALLBACK_PRECISION;
  const collect = async (p: number): Promise<string[]> => {
    const ids = new Set<string>();
    const cells = [
      geohashEncode(point.lat, point.lng, p),
      ...geohashNeighbors(geohashEncode(point.lat, point.lng, p)),
    ];
    for (const cell of cells) {
      const entries = await kv.hgetall(bucketKey(cell));
      for (const id of Object.keys(entries)) ids.add(id);
    }
    return [...ids];
  };
  const hits = await collect(precision);
  if (hits.length > 0) return hits;
  return collect(fallback);
}

/** In-memory bucket KV (tests + monolith fallback). */
export function memStoreGeoKv(): StoreGeoKv {
  const hashes = new Map<string, Record<string, string>>();
  const plain = new Map<string, string>();
  return {
    async hgetall(key) {
      return hashes.get(key) ?? {};
    },
    async hset(key, field, value) {
      const map = hashes.get(key) ?? {};
      map[field] = value;
      hashes.set(key, map);
    },
    async hdel(key, field) {
      const map = hashes.get(key);
      if (map) {
        delete map[field];
        if (Object.keys(map).length === 0) hashes.delete(key);
      }
    },
    async get(key) {
      return plain.get(key) ?? null;
    },
    async set(key, value, _ttlSec) {
      plain.set(key, value);
    },
  };
}
