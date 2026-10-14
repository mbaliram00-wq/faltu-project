/** Stage 2 lite location helpers — no H3 / map-match. */
import { AppError } from '@faltu/utils/error';
/** Fraud ceiling (LOCATION_INGESTION.md): above this a ping is GPS spoof/teleport. */
export const MAX_RIDER_SPEED_KMH = 250;
const LOC_KEY = (riderId) => `faltu:rider:loc:${riderId}`;
// ponytail: TTL is the off-shift sweeper — rider app pings every 15s, so any
// 60s with no ping means offline; drop them, never let a 23h-old fix rank "near"
const LOC_TTL_SEC = 60;
/** In-process fallback when Redis KV not injected. */
const mem = new Map();
/** LOCATION_INGESTION.md: 1 ping / 5s per rider, burst 1. */
export const LOCATION_PING_MIN_INTERVAL_SEC = 5;
/** LOCATION_INGESTION.md: batch ingest 1 / 10s per rider (analytics replay). */
export const LOCATION_BATCH_MIN_INTERVAL_SEC = 10;
const RATE_KEY = (riderId) => `faltu:loc:rate:${riderId}`;
/**
 * Throttle guard for GPS pings — 429 RATE_LIMITED + Retry-After when the last
 * ping is < interval old. Key presence is the gate (TTL clears it in Redis).
 */
export async function assertPingAllowed(kv, riderId, intervalSec = LOCATION_PING_MIN_INTERVAL_SEC) {
    if (await kv.get(RATE_KEY(riderId))) {
        throw new AppError(429, 'RATE_LIMITED', `Location pings limited to 1 per ${intervalSec} seconds`, undefined, { 'Retry-After': String(intervalSec) });
    }
    await kv.set(RATE_KEY(riderId), '1', intervalSec);
}
/**
 * Score for auto-assign: load primary, distance secondary when known.
 * Missing location → large distance penalty so known-near riders win ties.
 */
export function scoreRider(opts) {
    const dist = opts.distanceKm == null ? 50 : opts.distanceKm;
    return opts.load * 10 + dist;
}
/**
 * Pick best rider: lowest score; ties keep earlier pool entry.
 */
export function pickBestRider(pool, loadByRider, distanceByRider) {
    if (pool.length === 0)
        throw new Error('rider pool empty');
    let best = pool[0];
    let bestScore = scoreRider({
        load: loadByRider[best] ?? 0,
        distanceKm: distanceByRider[best] ?? null,
    });
    for (let i = 1; i < pool.length; i++) {
        const id = pool[i];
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
export async function saveRiderLocation(riderId, lat, lng, kv, vehicleType, extra) {
    const loc = {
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
        }
        catch {
            mem.set(riderId, loc);
        }
    }
    else {
        mem.set(riderId, loc);
    }
    return loc;
}
export async function readRiderLocation(riderId, kv) {
    if (kv) {
        try {
            const raw = await kv.get(LOC_KEY(riderId));
            if (raw)
                return JSON.parse(raw);
        }
        catch {
            /* fall through to mem */
        }
    }
    return mem.get(riderId) ?? null;
}
export async function readRiderLocations(riderIds, kv) {
    const out = [];
    for (const id of riderIds) {
        const loc = await readRiderLocation(id, kv);
        if (loc)
            out.push(loc);
    }
    return out;
}
/** Test helper — clear in-memory locations. */
export function clearMemoryLocations() {
    mem.clear();
}
//# sourceMappingURL=location.js.map