/**
 * Geospatial Indexing (Roadmap Phase 2): geohash-bucket index over a plain
 * hash KV (Redis in monolith; memory Map in tests). Sub-100ms neighbor ranking
 * without PostGIS/Redis-Geo — dispatch hot path stops scanning every rider key.
 */
import { haversineKm } from '@faltu/utils/geo';
import { geohashCells, geohashEncode } from '@faltu/utils/geo';
export const GEO_CELL_PRECISION = 4; // ~19km × 39km cells — 25km query → ≤9 buckets
// ponytail: read-time freshness filter — TTL alone can't drop stale riders from a
// busy cell (one ping refreshes the whole bucket TTL). 90s hard cap: beyond that a
// fix is noise for nearest-rider queries. Revisit when trip history exists.
export const STALE_MS = 90_000;
const BUCKET_TTL_SEC = 86_400; // 24h
const TRACK_TTL_SEC = 86_400;
const bucketKey = (cell) => `faltu:geo:${cell}`;
const trackKey = (riderId) => `faltu:geo:idx:${riderId}`;
/** Insert/refresh a rider location in the geohash buckets (moves cells on drift). */
export async function geoIndexUpsert(loc, kv) {
    const cell = await geohashCellFor(loc, kv);
    await kv.hset(bucketKey(cell), loc.riderId, JSON.stringify(loc));
    await kv.set(trackKey(loc.riderId), cell, TRACK_TTL_SEC);
    await kv.expire?.(bucketKey(cell), BUCKET_TTL_SEC);
}
async function geohashCellFor(loc, kv) {
    const cell = geohashEncode(loc.lat, loc.lng, GEO_CELL_PRECISION);
    const prev = await kv.get(trackKey(loc.riderId));
    if (prev && prev !== cell) {
        await kv.hdel(bucketKey(prev), loc.riderId);
    }
    return cell;
}
/**
 * Riders within `radiusKm` of a point, ranked nearest-first. Only GPS-known
 * riders appear. Exact distance filter applied on stored coordinates.
 */
export async function findNearbyRiders(anchor, radiusKm, kv, limit = 20) {
    const out = [];
    for (const cell of geohashCells(anchor.lat, anchor.lng, radiusKm, GEO_CELL_PRECISION)) {
        const entries = await kv.hgetall(bucketKey(cell));
        const now = Date.now();
        for (const raw of Object.values(entries)) {
            try {
                const loc = JSON.parse(raw);
                if (now - new Date(loc.updatedAt).getTime() > STALE_MS)
                    continue;
                if (haversineKm(anchor, loc) <= radiusKm)
                    out.push(loc);
            }
            catch {
                // skip corrupt entry
            }
        }
    }
    return out.sort((a, b) => haversineKm(anchor, a) - haversineKm(anchor, b)).slice(0, limit);
}
/** In-memory bucket KV for tests (monolith wires Redis HASH). */
export function memGeoBucketKv() {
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
//# sourceMappingURL=geo-index.js.map