import { describe, it, expect, vi } from 'vitest';
import { tracePayload, snapShapes, matchSummary, MatchWindow, MapMatchService, memMapMatchKv, } from './index.js';
describe('trace payload (Valhalla /trace_route)', () => {
    it('builds map_snap body from fixes', () => {
        const points = [
            { lat: 28.45, lng: 77.02, time: 1000, accuracy: 5 },
            { lat: 28.46, lng: 77.03, time: 1500 },
        ];
        const body = tracePayload(points);
        expect(body.shape_match).toBe('map_snap');
        expect(body.costing).toBe('auto');
        expect(body.shape).toHaveLength(2);
        expect(body.shape[0]).toEqual({ lat: 28.45, lon: 77.02, time: 1000, accuracy: 5 });
    });
    it('snaps duplicate fixes within 15m into one point', () => {
        const a = { lat: 28.45, lng: 77.02 };
        const b = { lat: 28.45002, lng: 77.02001 }; // ~2.4m away → merged
        const c = { lat: 28.4502, lng: 77.02 }; // ~22m away → new cluster
        expect(snapShapes([a, b, b, c])).toHaveLength(2);
    });
});
describe('match summary (Valhalla response)', () => {
    it('parses trip summary into km + minutes', () => {
        const s = matchSummary({ trip: { summary: { length: 2.4, time: 480 } } });
        expect(s.distanceKm).toBe(2.4);
        expect(s.durationMin).toBe(8);
    });
});
describe('MatchWindow (per-rider fix accumulator)', () => {
    it('is ready after 4 fixes and drains in time order', async () => {
        const kv = memMapMatchKv();
        const w = new MatchWindow(kv);
        const f = (riderId, i) => ({ riderId, lat: 28.45 + i * 0.001, lng: 77.02, updatedAt: `2026-08-14T00:00:0${i}Z` });
        await w.push(f('r1', 1));
        expect(await w.isReady('r1')).toBe(false);
        await w.push(f('r1', 2));
        await w.push(f('r1', 3));
        await w.push(f('r1', 4));
        expect(await w.isReady('r1')).toBe(true);
        const drained = await w.drain('r1');
        expect(drained).toHaveLength(4);
        expect(drained[0].updatedAt).toBe('2026-08-14T00:00:01Z');
        expect(await w.isReady('r1')).toBe(false); // cleared
    });
});
describe('MapMatchService', () => {
    const fakeValhalla = vi.fn(async () => ({ trip: { summary: { length: 1.8, time: 300 } } }));
    it('matches a track through the injected Valhalla seam and stores it', async () => {
        const svc = new MapMatchService({ kv: memMapMatchKv(), viaValhalla: fakeValhalla });
        const points = [
            { lat: 28.45, lng: 77.02, time: 1000, accuracy: 5 },
            { lat: 28.451, lng: 77.021, time: 1500, accuracy: 5 },
            { lat: 28.452, lng: 77.022, time: 2000, accuracy: 5 },
            { lat: 28.453, lng: 77.023, time: 2500, accuracy: 5 },
        ];
        const res = await svc.matchTrack('r1', points);
        expect(res.matched).toBe(true);
        expect(res.distanceKm).toBe(1.8);
        expect(res.durationMin).toBe(5);
        expect(fakeValhalla).toHaveBeenCalledOnce();
        const tracks = await svc.latestTracks('r1');
        expect(tracks).toHaveLength(1);
        expect((await svc.getTrack(res.trackId))?.distanceKm).toBe(1.8);
    });
    it('fails open without a Valhalla seam (no road network available)', async () => {
        const svc = new MapMatchService({ kv: memMapMatchKv() });
        const res = await svc.matchTrack('r1', [{ lat: 28.45, lng: 77.02 }]);
        expect(res.matched).toBe(false);
        expect(res.reason).toBe('no-valhalla');
        expect(await svc.latestTracks('r1')).toHaveLength(0);
    });
    it('fails open when Valhalla rejects (no tiles / edges) — nothing stored', async () => {
        const svc = new MapMatchService({
            kv: memMapMatchKv(),
            viaValhalla: vi.fn(async () => {
                throw new Error('trace_route rejected (171)');
            }),
        });
        const res = await svc.matchTrack('r1', [
            { lat: 28.45, lng: 77.02 },
            { lat: 28.451, lng: 77.021 },
        ]);
        expect(res.matched).toBe(false);
        expect(res.reason).toBe('no-valhalla');
        expect(await svc.latestTracks('r1')).toHaveLength(0);
    });
    it('returns summary with matched points = snapped count (garbage points rejected by Valhalla)', async () => {
        const svc = new MapMatchService({ kv: memMapMatchKv(), viaValhalla: fakeValhalla });
        const res = await svc.matchTrack('r1', [
            { lat: 28.45, lng: 77.02 },
            { lat: 28.45001, lng: 77.02001 }, // snapped away
        ]);
        expect(res.pointsMatched).toBe(1);
    });
});
describe('fix-window TTL', () => {
    it('push writes the window key with a TTL so stalled riders do not leak keys', async () => {
        const sets = [];
        const win = new MatchWindow({
            get: async () => null,
            set: async (key, value, ttlSec) => {
                sets.push({ key, value, ttlSec });
            },
        });
        await win.push({ riderId: 'r-ttl', lat: 28.45, lng: 77.02 });
        const entry = sets.find((s) => s.key.includes('window'));
        expect(entry?.ttlSec).toBeGreaterThan(0);
    });
    it('window TTL is configurable via opts', async () => {
        const sets = [];
        const win = new MatchWindow({
            get: async () => null,
            set: async (key, value, ttlSec) => {
                sets.push({ ttlSec });
            },
        }, { windowTtlSec: 30 });
        await win.push({ riderId: 'r-ttl2', lat: 28.45, lng: 77.02 });
        expect(sets[0]?.ttlSec).toBe(30);
    });
});
//# sourceMappingURL=map-match.test.js.map