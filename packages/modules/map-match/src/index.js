/**
 * Map-match daemon (DELIVERY_MATCHING.md, roadmap 126): rider GPS tracks
 * matched to the road network via Valhalla /trace_route. Consumes
 * location.ping fixes, accumulates per-rider windows, snaps duplicates,
 * matches when ready, stores + emits location.matched. Fail-open without
 * VALHALLA_URL (straight-line reality, no road network).
 */
import { haversineKm } from '@faltu/utils/geo';
const TRACK_KEY = (id) => `faltu:mm:track:${id}`;
const RIDER_INDEX = (riderId) => `faltu:mm:rider:${riderId}`;
const WINDOW_KEY = (riderId) => `faltu:mm:window:${riderId}`;
/** Fixes under 15m apart are the same location — merge before matching. */
export const SNAP_MIN_DISTANCE_M = 15;
export const WINDOW_MIN_FIXES = 4;
// ponytail: haversineKm × 1000 — no need to reimplement the formula
const haversineM = (a, b) => haversineKm(a, b) * 1000;
/** MapPoint → Valhalla /trace_route shape entry (lon, not lng). */
function toShape(p) {
    const s = { lat: p.lat, lon: p.lng };
    if (p.time !== undefined)
        s.time = p.time;
    if (p.accuracy !== undefined)
        s.accuracy = p.accuracy;
    return s;
}
/** /trace_route body: map_snap matching, auto costing (bike/scooter fleet). */
export function tracePayload(points, costing = 'auto') {
    return { shape: points.map(toShape), costing, shape_match: 'map_snap' };
}
/** Drop consecutive fixes within SNAP_MIN_DISTANCE_M (Valhalla rejects dirty traces). */
export function snapShapes(points, minDistanceM = SNAP_MIN_DISTANCE_M) {
    const out = [];
    for (const p of points) {
        const last = out[out.length - 1];
        if (last && haversineM(last, p) < minDistanceM)
            continue;
        out.push(p);
    }
    return out;
}
/** Parse /trace_route trip summary (length km, time seconds). */
export function matchSummary(raw) {
    const len = raw.trip?.summary?.length ?? 0;
    const sec = raw.trip?.summary?.time ?? 0;
    return { distanceKm: len, durationMin: Math.round(sec / 60) };
}
export class MapMatchService {
    kv;
    viaValhalla;
    constructor(deps) {
        this.kv = deps.kv;
        this.viaValhalla = deps.viaValhalla;
    }
    async matchTrack(riderId, points) {
        if (!this.viaValhalla) {
            return { trackId: '', riderId, matched: false, reason: 'no-valhalla', pointsMatched: 0, matchedAt: new Date().toISOString() };
        }
        const snapped = snapShapes(points);
        let summary;
        try {
            summary = matchSummary((await this.viaValhalla(tracePayload(snapped))));
        }
        catch {
            // Valhalla down / no tiles / edges missing — fail open, no track stored.
            return { trackId: '', riderId, matched: false, reason: 'no-valhalla', pointsMatched: 0, matchedAt: new Date().toISOString() };
        }
        const result = {
            trackId: `mm_${crypto.randomUUID().slice(0, 8)}`,
            riderId,
            matched: true,
            pointsMatched: snapped.length,
            distanceKm: summary.distanceKm,
            durationMin: summary.durationMin,
            matchedAt: new Date().toISOString(),
            points: snapped,
        };
        await this.kv.set(TRACK_KEY(result.trackId), JSON.stringify(result));
        const idx = JSON.parse((await this.kv.get(RIDER_INDEX(riderId))) ?? '[]');
        idx.push(result.trackId);
        await this.kv.set(RIDER_INDEX(riderId), JSON.stringify(idx));
        return result;
    }
    async getTrack(trackId) {
        const raw = await this.kv.get(TRACK_KEY(trackId));
        return raw ? JSON.parse(raw) : null;
    }
    async latestTracks(riderId, limit = 10) {
        const ids = JSON.parse((await this.kv.get(RIDER_INDEX(riderId))) ?? '[]');
        const out = [];
        for (const id of ids.slice(-limit)) {
            const raw = await this.kv.get(TRACK_KEY(id));
            if (raw)
                out.push(JSON.parse(raw));
        }
        return out;
    }
}
/** Per-rider fix window: push location.ping fixes; drain when ≥ 4 ready. */
export class MatchWindow {
    kv;
    /** Window keys expire so a rider stalling under 4 fixes cannot leak them. */
    windowTtlSec;
    constructor(kv, opts = {}) {
        this.kv = kv;
        this.windowTtlSec = opts.windowTtlSec ?? 600;
    }
    async push(fix) {
        const buf = JSON.parse((await this.kv.get(WINDOW_KEY(fix.riderId))) ?? '[]');
        buf.push(fix);
        await this.kv.set(WINDOW_KEY(fix.riderId), JSON.stringify(buf), this.windowTtlSec);
    }
    async fixes(riderId) {
        return JSON.parse((await this.kv.get(WINDOW_KEY(riderId))) ?? '[]');
    }
    async isReady(riderId) {
        return (await this.fixes(riderId)).length >= WINDOW_MIN_FIXES;
    }
    /** Returns fixes sorted by time and clears the window. */
    async drain(riderId) {
        const fixes = await this.fixes(riderId);
        const t = (p) => p.time ?? (p.updatedAt ? Date.parse(p.updatedAt) / 1000 : 0);
        fixes.sort((a, b) => t(a) - t(b));
        await this.kv.set(WINDOW_KEY(riderId), '[]');
        return fixes;
    }
}
/** In-memory KV for tests/dev. */
export function memMapMatchKv() {
    const store = new Map();
    return {
        async get(key) {
            return store.get(key) ?? null;
        },
        async set(key, value) {
            store.set(key, value);
        },
    };
}
export { mapMatchRoutes } from './routes.js';
//# sourceMappingURL=index.js.map