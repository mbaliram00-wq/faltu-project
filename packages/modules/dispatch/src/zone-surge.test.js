import { describe, expect, it, vi, beforeEach } from 'vitest';
vi.mock('@faltu/db', () => {
    const order = { findMany: vi.fn(), findUnique: vi.fn() };
    const dispatchAssignment = { upsert: vi.fn(), findMany: vi.fn(), findUnique: vi.fn() };
    const dispatchOffer = { findMany: vi.fn(), update: vi.fn(), updateMany: vi.fn() };
    return { prisma: { order, dispatchAssignment, dispatchOffer } };
});
import { prisma } from '@faltu/db';
import { zoneSurgeStatus, DEFAULT_STORE_ANCHOR } from './service.js';
import { saveRiderLocation } from './location.js';
import { latLngToCell } from 'h3-js';
function memLocationKv() {
    const m = new Map();
    return {
        get: async (k) => m.get(k) ?? null,
        set: async (k, v) => {
            m.set(k, v);
        },
    };
}
const RIDER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const RIDER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const RIDER_C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-03T15:30:00Z')); // 21:00 IST = dinner band
});
describe('zoneSurgeStatus', () => {
    it('buckets idle supply and per-store demand into zones, sorted by intensity', async () => {
        const locationKv = memLocationKv();
        // A idle at store anchor, B idle far away (different res-7 cell)
        await saveRiderLocation(RIDER_A, DEFAULT_STORE_ANCHOR.lat, DEFAULT_STORE_ANCHOR.lng, locationKv);
        await saveRiderLocation(RIDER_B, 19.076, 72.8777, locationKv); // Mumbai
        await saveRiderLocation(RIDER_C, 19.076, 72.8777, locationKv); // Mumbai, idle
        vi.mocked(prisma.dispatchAssignment.findMany).mockResolvedValue([]);
        vi.mocked(prisma.order.findMany).mockResolvedValue([
            { storeId: 's-gurgaon' },
            { storeId: 's-gurgaon' },
            { storeId: 's-gurgaon' },
            { storeId: 's-mumbai' },
        ]);
        const out = await zoneSurgeStatus({
            riderPool: [RIDER_A, RIDER_B, RIDER_C],
            locationKv,
            timeZone: 'Asia/Kolkata', // pin city TZ — server-local hour is CI-flaky (UTC vs IST)
            getStoreLocation: async (storeId) => storeId === 's-gurgaon'
                ? DEFAULT_STORE_ANCHOR
                : storeId === 's-mumbai'
                    ? { lat: 19.076, lng: 72.8777 }
                    : null,
        });
        expect(out.anchorCell).toBeTypeOf('string');
        const gurgaon = out.zones.find((z) => z.demand === 3);
        const mumbai = out.zones.find((z) => z.demand === 1);
        expect(gurgaon?.supply).toBe(1);
        expect(mumbai?.supply).toBe(2);
        // dinner hour (20:00): 3/1 × 1.5 → 4.5 → capped 3.0; 1/2 × 1.5 → 0.75 → 1.0
        expect(gurgaon?.multiplier).toBe(3.0);
        expect(mumbai?.multiplier).toBe(1.0);
        expect(out.zones[0].cell).toBe(gurgaon?.cell);
    });
    it('skips stores without coords; empty demand → no zones', async () => {
        vi.mocked(prisma.order.findMany).mockResolvedValue([
            { storeId: 's-unknown' },
        ]);
        const out = await zoneSurgeStatus({
            riderPool: [RIDER_A],
            getStoreLocation: async () => null,
        });
        expect(out.zones).toEqual([]);
    });
    it('no locationKv → all supply zero, surge at cap when demand high', async () => {
        vi.mocked(prisma.order.findMany).mockResolvedValue([
            { storeId: 's-gurgaon' },
            { storeId: 's-gurgaon' },
        ]);
        const out = await zoneSurgeStatus({
            riderPool: [RIDER_A],
            timeZone: 'Asia/Kolkata',
            getStoreLocation: async () => DEFAULT_STORE_ANCHOR,
        });
        expect(out.zones[0]?.supply).toBe(0);
        expect(out.zones[0]?.multiplier).toBe(3.0);
    });
});
describe('zoneSurgeStatus peakBandsForCell', () => {
    it('applies city-specific bands per zone cell; other cells keep defaults', async () => {
        vi.setSystemTime(new Date('2026-08-03T10:00:00Z')); // 15:30 IST — off-peak (1.0)
        const locationKv = memLocationKv();
        await saveRiderLocation(RIDER_A, DEFAULT_STORE_ANCHOR.lat, DEFAULT_STORE_ANCHOR.lng, locationKv);
        await saveRiderLocation(RIDER_B, DEFAULT_STORE_ANCHOR.lat, DEFAULT_STORE_ANCHOR.lng, locationKv);
        vi.mocked(prisma.dispatchAssignment.findMany).mockResolvedValue([]);
        vi.mocked(prisma.order.findMany).mockResolvedValue([
            { storeId: 's-gurgaon' },
            { storeId: 's-gurgaon' },
        ]);
        const gurgaonCell = latLngToCell(DEFAULT_STORE_ANCHOR.lat, DEFAULT_STORE_ANCHOR.lng, 7);
        const seenCells = [];
        const out = await zoneSurgeStatus({
            riderPool: [RIDER_A, RIDER_B],
            locationKv,
            getStoreLocation: async () => DEFAULT_STORE_ANCHOR,
            peakBandsForCell: async (cell) => {
                seenCells.push(cell);
                return cell === gurgaonCell ? [{ startHour: 0, endHour: 24, multiplier: 2 }] : null;
            },
        });
        // ratio 2/2 = 1 × custom 2.0 → 2.0 (default off-peak would be 1.0)
        expect(out.zones[0]?.multiplier).toBe(2);
        expect(seenCells).toContain(gurgaonCell);
    });
});
//# sourceMappingURL=zone-surge.test.js.map