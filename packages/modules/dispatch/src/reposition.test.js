import { describe, expect, it, vi, beforeEach } from 'vitest';
vi.mock('@faltu/db', () => {
    const order = { findMany: vi.fn(), findUnique: vi.fn() };
    const dispatchAssignment = { upsert: vi.fn(), findMany: vi.fn(), findUnique: vi.fn() };
    const dispatchOffer = { findMany: vi.fn(), update: vi.fn(), updateMany: vi.fn() };
    return { prisma: { order, dispatchAssignment, dispatchOffer } };
});
import { prisma } from '@faltu/db';
import { latLngToCell, cellToLatLng } from 'h3-js';
import { suggestRepositioning, DEFAULT_STORE_ANCHOR } from './service.js';
import { saveRiderLocation } from './location.js';
import { h3IndexUpsert, H3_DISPATCH_RESOLUTION } from './h3-index.js';
import { memGeoBucketKv } from './geo-index.js';
const SURGE_ZONE_RES = 7;
function memLocationKv() {
    const m = new Map();
    return {
        get: async (k) => m.get(k) ?? null,
        set: async (k, v) => {
            m.set(k, v);
        },
    };
}
function loc(riderId, lat, lng, updatedAt = Date.now()) {
    return { riderId, lat, lng, updatedAt: new Date(updatedAt).toISOString() };
}
const RIDER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const RIDER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const RIDER_C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const MUMBAI = { lat: 19.076, lng: 72.8777 };
async function seedRider(riderId, at, locationKv, h3Kv) {
    await saveRiderLocation(riderId, at.lat, at.lng, locationKv);
    await h3IndexUpsert(loc(riderId, at.lat, at.lng), h3Kv);
}
beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-03T15:30:00Z')); // 21:00 IST = dinner band
    vi.mocked(prisma.dispatchAssignment.findMany).mockResolvedValue([]);
});
describe('suggestRepositioning', () => {
    it('no hot zones → empty lists', async () => {
        vi.mocked(prisma.order.findMany).mockResolvedValue([]);
        const out = await suggestRepositioning({ riderPool: [RIDER_A] });
        expect(out.hotZones).toEqual([]);
        expect(out.repositionTargets).toEqual([]);
    });
    it('hot zone with idle rider nearby → hotZones with ridersNear', async () => {
        vi.mocked(prisma.order.findMany).mockResolvedValue([
            { storeId: 's-gurgaon' },
            { storeId: 's-gurgaon' },
            { storeId: 's-gurgaon' },
        ]);
        const cell = latLngToCell(DEFAULT_STORE_ANCHOR.lat, DEFAULT_STORE_ANCHOR.lng, SURGE_ZONE_RES);
        const [cLat, cLng] = cellToLatLng(cell);
        const locationKv = memLocationKv();
        const h3Kv = memGeoBucketKv();
        await seedRider(RIDER_A, { lat: cLat, lng: cLng }, locationKv, h3Kv);
        const out = await suggestRepositioning({
            riderPool: [RIDER_A],
            locationKv,
            h3IndexKv: h3Kv,
            getStoreLocation: async () => DEFAULT_STORE_ANCHOR,
        });
        expect(out.hotZones).toHaveLength(1);
        expect(out.hotZones[0].cell).toBe(cell);
        expect(out.hotZones[0].multiplier).toBe(3.0);
        expect(out.hotZones[0].demandScore).toBe(3);
        expect(out.hotZones[0].ridersNear).toHaveLength(1);
        expect(out.hotZones[0].ridersNear[0].riderId).toBe(RIDER_A);
        expect(out.hotZones[0].ridersNear[0].distanceKm).toBeLessThan(1);
        expect(out.hotZones[0].ridersNear[0].currentCell).toBeTypeOf('string');
        expect(out.repositionTargets).toEqual([]);
    });
    it('hot zone without riders → repositionTargets with centroidCell', async () => {
        vi.mocked(prisma.order.findMany).mockResolvedValue([
            { storeId: 's-gurgaon' },
            { storeId: 's-gurgaon' },
        ]);
        const out = await suggestRepositioning({
            riderPool: [RIDER_A],
            getStoreLocation: async () => DEFAULT_STORE_ANCHOR,
        });
        const cell = latLngToCell(DEFAULT_STORE_ANCHOR.lat, DEFAULT_STORE_ANCHOR.lng, SURGE_ZONE_RES);
        expect(out.hotZones).toEqual([]);
        expect(out.repositionTargets).toHaveLength(1);
        expect(out.repositionTargets[0].cell).toBe(cell);
        const [cLat, cLng] = cellToLatLng(cell);
        expect(out.repositionTargets[0].centroidCell).toBe(latLngToCell(cLat, cLng, H3_DISPATCH_RESOLUTION));
    });
    it('minDemandMultiplier filters weaker zones', async () => {
        vi.mocked(prisma.order.findMany).mockResolvedValue([
            { storeId: 's-gurgaon' },
            { storeId: 's-gurgaon' },
            { storeId: 's-mumbai' },
        ]);
        const locationKv = memLocationKv();
        const h3Kv = memGeoBucketKv();
        const gurgaonCell = latLngToCell(DEFAULT_STORE_ANCHOR.lat, DEFAULT_STORE_ANCHOR.lng, SURGE_ZONE_RES);
        const mumbaiCell = latLngToCell(MUMBAI.lat, MUMBAI.lng, SURGE_ZONE_RES);
        const [gLat, gLng] = cellToLatLng(gurgaonCell);
        const [mLat, mLng] = cellToLatLng(mumbaiCell);
        await seedRider(RIDER_A, { lat: gLat, lng: gLng }, locationKv, h3Kv);
        await seedRider(RIDER_B, { lat: mLat, lng: mLng }, locationKv, h3Kv);
        await seedRider(RIDER_C, { lat: mLat, lng: mLng }, locationKv, h3Kv);
        const deps = {
            riderPool: [RIDER_A, RIDER_B, RIDER_C],
            locationKv,
            h3IndexKv: h3Kv,
            getStoreLocation: async (storeId) => storeId === 's-gurgaon' ? DEFAULT_STORE_ANCHOR : MUMBAI,
        };
        // gurgaon 2/1 × 1.5 → 3.0; mumbai 1/2 × 1.5 → 0.75 → clamped 1.0
        const strict = await suggestRepositioning(deps, { minDemandMultiplier: 1.5 });
        expect(strict.hotZones.map((z) => z.cell)).toEqual([gurgaonCell]);
        const relaxed = await suggestRepositioning(deps, { minDemandMultiplier: 1.0 });
        expect(relaxed.hotZones.map((z) => z.cell)).toEqual([gurgaonCell, mumbaiCell]);
    });
});
//# sourceMappingURL=reposition.test.js.map