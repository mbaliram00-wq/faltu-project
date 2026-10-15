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
/** Default tile resolution (doc default 7). */
export const STORE_GEO_PRECISION = 7;
/** Sparse-area fallback when the default resolution has no coverage. */
export const STORE_GEO_FALLBACK_PRECISION = 6;
const KM_PER_DEG = 111.32;
/** Half cell diagonal (km) — edge-dilation so edge points never miss. */
export function storeGeoHalfDiagKm(precision) {
    const latSpan = 180 / 2 ** Math.ceil((precision * 5) / 2);
    const lngSpan = 360 / 2 ** Math.floor((precision * 5) / 2);
    return 0.5 * Math.sqrt((latSpan * KM_PER_DEG) ** 2 + (lngSpan * KM_PER_DEG) ** 2);
}
const bucketKey = (cell) => `faltu:geo:store:${cell}`;
const BUCKET_TTL_SEC = 86_400; // 24h
/** Cells intersecting a coverage circle (center within radius + half-diag). */
export function coveringCells(lat, lng, radiusKm, precision) {
    const limit = radiusKm + storeGeoHalfDiagKm(precision);
    const start = geohashEncode(lat, lng, precision);
    const visited = new Set([start]);
    const frontier = [start];
    const out = [];
    while (frontier.length > 0) {
        const cell = frontier.pop();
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
export async function geoIndexStoreCoverage(coverage, kv, precision = STORE_GEO_PRECISION) {
    const cells = coveringCells(coverage.lat, coverage.lng, coverage.radiusKm, precision);
    for (const cell of cells) {
        await kv.hset(bucketKey(cell), coverage.storeId, '1');
        await kv.expire?.(bucketKey(cell), BUCKET_TTL_SEC);
    }
    return cells;
}
/** Index a list of coverages (rebuild). Returns tiles written. */
export async function geoIndexStoreCoverages(coverages, kv, precision = STORE_GEO_PRECISION) {
    const tiles = new Set();
    for (const c of coverages) {
        for (const cell of await geoIndexStoreCoverage(c, kv, precision)) {
            tiles.add(cell);
        }
    }
    return tiles.size;
}
/** Clear one coverage from the index (store removed / radius shrunk). */
export async function geoRemoveStoreCoverage(coverage, kv, precision = STORE_GEO_PRECISION) {
    for (const cell of coveringCells(coverage.lat, coverage.lng, coverage.radiusKm, precision)) {
        await kv.hdel(bucketKey(cell), coverage.storeId);
    }
}
/**
 * Candidate storeIds whose coverage contains the point: point's cell + 8
 * neighbors (boundary-safe), falling back to the coarser resolution when the
 * default returns nothing.
 */
export async function findCoveredStoreIds(kv, point, opts = {}) {
    const precision = opts.precision ?? STORE_GEO_PRECISION;
    const fallback = opts.fallbackPrecision ?? STORE_GEO_FALLBACK_PRECISION;
    const collect = async (p) => {
        const ids = new Set();
        const cells = [
            geohashEncode(point.lat, point.lng, p),
            ...geohashNeighbors(geohashEncode(point.lat, point.lng, p)),
        ];
        for (const cell of cells) {
            const entries = await kv.hgetall(bucketKey(cell));
            for (const id of Object.keys(entries))
                ids.add(id);
        }
        return [...ids];
    };
    const hits = await collect(precision);
    if (hits.length > 0)
        return hits;
    return collect(fallback);
}
/** In-memory bucket KV (tests + monolith fallback). */
export function memStoreGeoKv() {
    const hashes = new Map();
    const plain = new Map();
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
                if (Object.keys(map).length === 0)
                    hashes.delete(key);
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
//# sourceMappingURL=store-geo.js.map