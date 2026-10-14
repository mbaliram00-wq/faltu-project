import { describe, it, expect, vi, beforeEach } from 'vitest';
vi.mock('@faltu/db', () => {
    const order = { count: vi.fn(), findMany: vi.fn() };
    const dispatchAssignment = { findMany: vi.fn() };
    return { prisma: { order, dispatchAssignment } };
});
import { prisma } from '@faltu/db';
import { computeSurgeMultiplier, peakHourMultiplier, SURGE_CAP } from './surge.js';
import { currentSurgeStatus, zoneSurgeStatus } from './service.js';
describe('peakHourMultiplier', () => {
    it('matches the doc bands', () => {
        expect(peakHourMultiplier(13)).toBe(1.2); // lunch
        expect(peakHourMultiplier(20)).toBe(1.5); // dinner
        expect(peakHourMultiplier(2)).toBe(1.3); // late night
        expect(peakHourMultiplier(15)).toBe(1.0); // off-peak
    });
});
describe('computeSurgeMultiplier', () => {
    it('is 1.0 when supply meets demand', () => {
        expect(computeSurgeMultiplier({ activeOrders: 2, availableRiders: 4, hour: 15 })).toBe(1);
    });
    it('rises with demand/supply ratio', () => {
        expect(computeSurgeMultiplier({ activeOrders: 8, availableRiders: 4, hour: 15 })).toBe(2);
    });
    it('never divides by zero riders', () => {
        expect(computeSurgeMultiplier({ activeOrders: 3, availableRiders: 0, hour: 15 })).toBe(3);
    });
    it('amplifies during dinner peak', () => {
        expect(computeSurgeMultiplier({ activeOrders: 2, availableRiders: 2, hour: 20 })).toBe(1.5);
    });
    it('applies the rain factor above 10mm', () => {
        expect(computeSurgeMultiplier({ activeOrders: 2, availableRiders: 2, hour: 15, rainMm: 12 })).toBe(1.3);
        expect(computeSurgeMultiplier({ activeOrders: 2, availableRiders: 2, hour: 15, rainMm: 5 })).toBe(1);
    });
    it('hard-caps at SURGE_CAP (buyer outrage guard)', () => {
        expect(computeSurgeMultiplier({ activeOrders: 100, availableRiders: 1, hour: 20 })).toBe(SURGE_CAP);
    });
    it('never drops below 1.0', () => {
        expect(computeSurgeMultiplier({ activeOrders: 0, availableRiders: 9, hour: 15 })).toBe(1);
    });
});
describe('currentSurgeStatus', () => {
    it('counts idle pool riders as supply and active orders as demand', async () => {
        // r1 busy (1 active job), r2 idle
        vi.mocked(prisma.dispatchAssignment.findMany).mockResolvedValue([
            { riderId: 'r1' },
        ]);
        vi.mocked(prisma.order.count).mockResolvedValue(2);
        const status = await currentSurgeStatus({ riderPool: ['r1', 'r2'] }, new Date('2026-08-03T15:00:00'));
        expect(status.availableRiders).toBe(1);
        expect(status.activeOrders).toBe(2);
        expect(status.multiplier).toBe(2); // 2 orders / 1 idle rider
        expect(prisma.order.count).toHaveBeenCalledWith({
            where: { status: { in: ['PACKED', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'] } },
        });
    });
});
describe('peakHourMultiplier custom bands', () => {
    const bands = [
        { startHour: 2, endHour: 5, multiplier: 2 },
        { startHour: 22, endHour: 1, multiplier: 1.8 }, // wraps midnight
    ];
    it('uses injected bands instead of the defaults', () => {
        expect(peakHourMultiplier(3, bands)).toBe(2);
        expect(peakHourMultiplier(12, bands)).toBe(1); // no default-band leak
    });
    it('supports midnight-wrapping bands', () => {
        expect(peakHourMultiplier(23, bands)).toBe(1.8);
        expect(peakHourMultiplier(0, bands)).toBe(1.8);
        expect(peakHourMultiplier(1, bands)).toBe(1); // end exclusive
    });
});
describe('computeSurgeMultiplier peakBands pass-through', () => {
    it('honors injected bands', () => {
        expect(computeSurgeMultiplier({
            activeOrders: 2,
            availableRiders: 2,
            hour: 3,
            peakBands: [{ startHour: 2, endHour: 5, multiplier: 2 }],
        })).toBe(2);
    });
});
describe('currentSurgeStatus timeZone', () => {
    it('resolves the peak hour in the city timezone, not UTC', async () => {
        vi.mocked(prisma.dispatchAssignment.findMany).mockResolvedValue([]);
        vi.mocked(prisma.order.count).mockResolvedValue(1);
        // 13:30 UTC = 19:00 IST → dinner band 1.5; UTC hour 13 would give lunch 1.2
        const s = await currentSurgeStatus({ riderPool: ['r1'], timeZone: 'Asia/Kolkata' }, new Date('2026-08-02T13:30:00Z'));
        expect(s.multiplier).toBe(1.5);
    });
});
describe('surge weather feed (DYNAMIC_PRICING.md weather_factor)', () => {
    beforeEach(() => {
        vi.mocked(prisma.dispatchAssignment.findMany).mockResolvedValue([{ riderId: 'r1' }]);
        vi.mocked(prisma.order.count).mockResolvedValue(2);
    });
    it('currentSurgeStatus applies the rain factor from weatherAt', async () => {
        const s = await currentSurgeStatus({ riderPool: ['r1', 'r2'], weatherAt: async () => ({ rainMm: 20 }) }, new Date('2026-08-03T15:00:00'));
        expect(s.multiplier).toBe(2.6);
    });
    it('fails open: null or rejected weather reads stay dry', async () => {
        for (const weatherAt of [async () => null, async () => { throw new Error('wx down'); }]) {
            const s = await currentSurgeStatus({ riderPool: ['r1', 'r2'], weatherAt }, new Date('2026-08-03T15:00:00'));
            expect(s.multiplier).toBe(2); // dry ratio only
        }
    });
    it('zoneSurgeStatus applies the anchor-city rain reading to all zones', async () => {
        vi.mocked(prisma.dispatchAssignment.findMany).mockResolvedValue([]);
        vi.mocked(prisma.order.findMany).mockResolvedValue([{ storeId: 's1' }]);
        const deps = {
            riderPool: ['r1'],
            getStoreLocation: async () => ({ lat: 28.46, lng: 77.03 }),
        };
        const dry = await zoneSurgeStatus(deps, new Date('2026-08-03T15:00:00'));
        expect(dry.zones[0].multiplier).toBe(1); // demand 1 / supply 1, no rain
        const wet = await zoneSurgeStatus({ ...deps, weatherAt: async () => ({ rainMm: 15 }) }, new Date('2026-08-03T15:00:00'));
        expect(wet.zones[0].multiplier).toBe(1.3);
    });
});
//# sourceMappingURL=surge.test.js.map