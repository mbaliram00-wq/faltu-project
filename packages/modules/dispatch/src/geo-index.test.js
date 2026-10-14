import { describe, it, expect, vi, beforeEach } from 'vitest';
import { geohashEncode, geohashDecode, geohashCells } from '@faltu/utils/geo';
import { geoIndexUpsert, findNearbyRiders, memGeoBucketKv, GEO_CELL_PRECISION } from './geo-index.js';
import { haversineKm } from '@faltu/utils/geo';
describe('geohash', () => {
    it('round-trips a known cell (Gurgaon Sector 29)', () => {
        const cell = geohashEncode(28.4595, 77.0266, 6);
        expect(cell).toBe('ttncbu');
        const { lat, lng } = geohashDecode(cell);
        expect(haversineKm({ lat, lng }, { lat: 28.4595, lng: 77.0266 })).toBeLessThan(1.5);
    });
    it('cells covering a radius contain a point near center', () => {
        const anchor = { lat: 28.4595, lng: 77.0266 };
        const cells = geohashCells(anchor.lat, anchor.lng, 3, GEO_CELL_PRECISION);
        expect(cells.length).toBeGreaterThanOrEqual(1);
        expect(cells.length).toBeLessThanOrEqual(25);
        expect(cells).toContain(geohashEncode(anchor.lat, anchor.lng, GEO_CELL_PRECISION));
    });
});
describe('geo index', () => {
    let kv;
    beforeEach(() => {
        kv = memGeoBucketKv();
    });
    function loc(riderId, lat, lng, offsetMin = 0) {
        return {
            riderId,
            lat,
            lng,
            updatedAt: new Date(Date.now() + offsetMin * 60_000).toISOString(),
        };
    }
    it('upserts and finds nearby riders ranked by distance', async () => {
        const anchor = { lat: 28.4595, lng: 77.0266 };
        await geoIndexUpsert(loc('r-near', 28.4595, 77.0266), kv);
        await geoIndexUpsert(loc('r-mid', 28.47, 77.04), kv);
        await geoIndexUpsert(loc('r-far', 28.6, 77.2), kv);
        const near = await findNearbyRiders(anchor, 3, kv);
        expect(near.map((r) => r.riderId)).toEqual(['r-near', 'r-mid']);
        expect(near[0].riderId).toBe('r-near');
    });
    it('moves riders between cells when they drift', async () => {
        const anchor = { lat: 28.4595, lng: 77.0266 };
        const farSpot = { lat: 28.7, lng: 77.3 }; // ~27km — different p4 cell
        await geoIndexUpsert(loc('r-drift', anchor.lat, anchor.lng), kv);
        await geoIndexUpsert(loc('r-drift', farSpot.lat, farSpot.lng), kv);
        expect(await findNearbyRiders(anchor, 3, kv)).toHaveLength(0);
        expect(await findNearbyRiders(farSpot, 3, kv)).toHaveLength(1);
    });
    it('drops riders whose fix is older than the freshness window', async () => {
        const anchor = { lat: 28.4595, lng: 77.0266 };
        await geoIndexUpsert(loc('r-stale', anchor.lat, anchor.lng, -10), kv); // 10 min old
        await geoIndexUpsert(loc('r-fresh', anchor.lat, anchor.lng), kv);
        const near = await findNearbyRiders(anchor, 3, kv);
        expect(near.map((r) => r.riderId)).toEqual(['r-fresh']);
    });
});
//# sourceMappingURL=geo-index.test.js.map