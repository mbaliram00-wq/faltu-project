import { describe, it, expect, beforeEach } from 'vitest';
import { latLngToCell } from 'h3-js';
import { h3IndexUpsert, findNearestRidersH3, findNearestRidersH3WithFallback, H3_DISPATCH_RESOLUTION, } from './h3-index.js';
import { memGeoBucketKv, geoIndexUpsert } from './geo-index.js';
function loc(riderId, lat, lng, updatedAt = Date.now()) {
    return { riderId, lat, lng, updatedAt: new Date(updatedAt).toISOString() };
}
const ANCHOR = { lat: 28.4595, lng: 77.0266 }; // Gurgaon Sector 29
describe('h3-index', () => {
    let kv;
    beforeEach(() => {
        kv = memGeoBucketKv();
    });
    it('membership lives in the res-9 hex bucket of the point', async () => {
        await h3IndexUpsert(loc('r1', ANCHOR.lat, ANCHOR.lng), kv);
        const cell = latLngToCell(ANCHOR.lat, ANCHOR.lng, H3_DISPATCH_RESOLUTION);
        expect(await kv.hgetall(`faltu:h3:${cell}`)).toHaveProperty('r1');
    });
    it('k_ring 0 finds only same-hex riders', async () => {
        // ~300m NE — crosses into a neighboring hex at res 9
        const nearbyHex = { lat: 28.462, lng: 77.029 };
        await h3IndexUpsert(loc('r-same', ANCHOR.lat, ANCHOR.lng), kv);
        await h3IndexUpsert(loc('r-next', nearbyHex.lat, nearbyHex.lng), kv);
        const found = await findNearestRidersH3(ANCHOR, 0, kv);
        expect(found.map((r) => r.riderId)).toEqual(['r-same']);
    });
    it('k_ring 2 ranks nearest-first and honors limit', async () => {
        await h3IndexUpsert(loc('r-far', 28.466, 77.035), kv); // ring 3, ~0.9km
        await h3IndexUpsert(loc('r-close', 28.461, 77.0275), kv);
        await h3IndexUpsert(loc('r-mid', 28.463, 77.031), kv); // ring 2, ~0.5km
        const found = await findNearestRidersH3(ANCHOR, 2, kv, 2);
        expect(found.map((r) => r.riderId)).toEqual(['r-close', 'r-mid']);
        const all = await findNearestRidersH3(ANCHOR, 3, kv);
        expect(all.map((r) => r.riderId)).toEqual(['r-close', 'r-mid', 'r-far']);
    });
    it('stale riders are excluded', async () => {
        await h3IndexUpsert(loc('r-stale', ANCHOR.lat, ANCHOR.lng, Date.now() - 120_000), kv);
        await h3IndexUpsert(loc('r-fresh', ANCHOR.lat, ANCHOR.lng), kv);
        const found = await findNearestRidersH3(ANCHOR, 0, kv);
        expect(found.map((r) => r.riderId)).toEqual(['r-fresh']);
    });
    it('moves buckets on drift (no duplicate membership)', async () => {
        const spot = { lat: 28.5, lng: 77.05 };
        const cellA = latLngToCell(ANCHOR.lat, ANCHOR.lng, H3_DISPATCH_RESOLUTION);
        const cellB = latLngToCell(spot.lat, spot.lng, H3_DISPATCH_RESOLUTION);
        await h3IndexUpsert(loc('r-drift', ANCHOR.lat, ANCHOR.lng), kv);
        await h3IndexUpsert(loc('r-drift', spot.lat, spot.lng), kv);
        expect(await kv.hgetall(`faltu:h3:${cellA}`)).not.toHaveProperty('r-drift');
        expect(await kv.hgetall(`faltu:h3:${cellB}`)).toHaveProperty('r-drift');
    });
    it('fallback widens kRing when the initial ring is empty', async () => {
        // r-far sits in ring 3 — invisible to initialKRing 1, found after widening
        await h3IndexUpsert(loc('r-far', 28.466, 77.035), kv);
        const found = await findNearestRidersH3WithFallback(ANCHOR, kv, {}, {
            initialKRing: 1,
            limit: 5,
        });
        expect(found.map((r) => r.riderId)).toEqual(['r-far']);
    });
    it('fallback hits the geo index when H3 has no members', async () => {
        const geoKv = memGeoBucketKv();
        await geoIndexUpsert(loc('r-geo', 28.461, 77.0275), geoKv);
        const found = await findNearestRidersH3WithFallback(ANCHOR, kv, {
            geoIndexKv: geoKv,
            riderPool: ['r-geo'],
        }, { limit: 5 });
        expect(found.map((r) => r.riderId)).toEqual(['r-geo']);
    });
    it('fallback reads locations directly when geo index is also empty', async () => {
        const locationKv = {
            get: async (key) => key === 'faltu:rider:loc:r-last'
                ? JSON.stringify(loc('r-last', 28.4615, 77.0278))
                : null,
            set: async () => { },
        };
        const found = await findNearestRidersH3WithFallback(ANCHOR, kv, {
            locationKv,
            riderPool: ['r-last', 'r-missing'],
        }, { limit: 5 });
        expect(found.map((r) => r.riderId)).toEqual(['r-last']);
    });
    it('fallback returns [] when every layer is empty', async () => {
        const found = await findNearestRidersH3WithFallback(ANCHOR, kv, {
            riderPool: ['r-none'],
        }, { limit: 5 });
        expect(found).toEqual([]);
    });
    it('fallback excludes stale riders at every layer', async () => {
        const geoKv = memGeoBucketKv();
        await geoIndexUpsert(loc('r-stale', 28.461, 77.0275, Date.now() - 120_000), geoKv);
        const found = await findNearestRidersH3WithFallback(ANCHOR, kv, {
            geoIndexKv: geoKv,
            riderPool: ['r-stale'],
        }, { limit: 5 });
        expect(found).toEqual([]);
    });
});
//# sourceMappingURL=h3-index.test.js.map