import { describe, it, expect, vi, beforeEach } from 'vitest';
import { prisma } from '@faltu/db';
import { accrueDelivery, getWelfareSummary, listAccruals, markFilingDeposited, vehicleClassFor, quarterFor, WELFARE_FEE_PAISA, } from './service.js';
vi.mock('@faltu/db', () => ({
    prisma: {
        welfareAccrual: { upsert: vi.fn(), findMany: vi.fn() },
        welfareFiling: { findUnique: vi.fn(), upsert: vi.fn() },
    },
}));
const row = {
    id: 'a1',
    orderId: 'o1',
    riderId: 'r1',
    state: 'KARNATAKA',
    quarter: '2026-Q3',
    vehicleClass: '2W',
    feePaisa: 50,
    createdAt: new Date('2026-07-31T00:00:00Z'),
};
describe('vehicleClassFor', () => {
    it('maps bikes and scooters to 2W', () => {
        expect(vehicleClassFor('ev-bike')).toBe('2W');
        expect(vehicleClassFor('scooter')).toBe('2W');
        expect(vehicleClassFor('BIKE')).toBe('2W');
    });
    it('maps autos to 3W', () => {
        expect(vehicleClassFor('auto')).toBe('3W');
    });
    it('maps cars to 4W', () => {
        expect(vehicleClassFor('ev-car')).toBe('4W');
        expect(vehicleClassFor('car')).toBe('4W');
    });
    it('defaults missing vehicleType to 2W', () => {
        expect(vehicleClassFor(undefined)).toBe('2W');
        expect(vehicleClassFor(null)).toBe('2W');
    });
});
describe('quarterFor', () => {
    it('computes quarter from UTC date', () => {
        expect(quarterFor(new Date('2026-07-31T00:00:00Z'))).toBe('2026-Q3');
        expect(quarterFor(new Date('2026-01-01T00:00:00Z'))).toBe('2026-Q1');
        expect(quarterFor(new Date('2026-04-01T00:00:00Z'))).toBe('2026-Q2');
        expect(quarterFor(new Date('2026-10-01T00:00:00Z'))).toBe('2026-Q4');
    });
});
describe('accrueDelivery', () => {
    beforeEach(() => vi.clearAllMocks());
    it('creates accrual with fee by vehicle class', async () => {
        vi.mocked(prisma.welfareAccrual.upsert).mockResolvedValue({
            ...row,
            vehicleClass: '4W',
            feePaisa: 100,
        });
        const out = await accrueDelivery({
            orderId: 'o1',
            riderId: 'r1',
            state: 'KARNATAKA',
            vehicleType: 'ev-car',
            at: new Date('2026-07-31T00:00:00Z'),
        });
        expect(out?.vehicleClass).toBe('4W');
        expect(out?.feePaisa).toBe(100);
        expect(out?.quarter).toBe('2026-Q3');
    });
    it('skips re-accrual on duplicate order (upsert no-op)', async () => {
        vi.mocked(prisma.welfareAccrual.upsert).mockResolvedValue({ ...row });
        await accrueDelivery({ orderId: 'o1', riderId: 'r1', state: 'KARNATAKA' });
        expect(prisma.welfareAccrual.upsert).toHaveBeenCalledTimes(1);
    });
    it('fee table matches Karnataka act rates', () => {
        expect(WELFARE_FEE_PAISA).toEqual({ '2W': 50, '3W': 75, '4W': 100 });
    });
});
describe('getWelfareSummary', () => {
    beforeEach(() => vi.clearAllMocks());
    it('aggregates rides and fee, merges filing', async () => {
        vi.mocked(prisma.welfareAccrual.findMany).mockResolvedValue([
            { ...row, vehicleClass: '2W', feePaisa: 50 },
            { ...row, vehicleClass: '2W', feePaisa: 50 },
            { ...row, vehicleClass: '4W', feePaisa: 100 },
        ]);
        vi.mocked(prisma.welfareFiling.findUnique).mockResolvedValue({
            id: 'f1',
            state: 'KARNATAKA',
            quarter: '2026-Q3',
            deposited: true,
            depositDate: new Date('2026-07-31T00:00:00Z'),
            receiptUrl: 'https://receipt.example/x',
            createdAt: new Date(),
            updatedAt: new Date(),
        });
        const s = await getWelfareSummary('KARNATAKA', '2026-Q3');
        expect(s.rides2W).toBe(2);
        expect(s.rides4W).toBe(1);
        expect(s.feePaisa).toBe(200);
        expect(s.filing?.deposited).toBe(true);
        expect(s.filing?.receiptUrl).toBe('https://receipt.example/x');
    });
    it('filing null when never deposited', async () => {
        vi.mocked(prisma.welfareAccrual.findMany).mockResolvedValue([]);
        vi.mocked(prisma.welfareFiling.findUnique).mockResolvedValue(null);
        const s = await getWelfareSummary('KARNATAKA', '2026-Q3');
        expect(s.feePaisa).toBe(0);
        expect(s.filing).toBeNull();
    });
});
describe('listAccruals / markFilingDeposited', () => {
    beforeEach(() => vi.clearAllMocks());
    it('filters by rider and caps limit', async () => {
        vi.mocked(prisma.welfareAccrual.findMany).mockResolvedValue([{ ...row }]);
        await listAccruals({ riderId: 'r1', limit: 10 });
        expect(prisma.welfareAccrual.findMany).toHaveBeenCalledWith(expect.objectContaining({
            where: { riderId: 'r1' },
            take: 10,
        }));
    });
    it('marks filing deposited with default date', async () => {
        vi.mocked(prisma.welfareFiling.upsert).mockResolvedValue({
            id: 'f1',
            state: 'KARNATAKA',
            quarter: '2026-Q3',
            deposited: true,
            depositDate: new Date('2026-07-31T00:00:00Z'),
            receiptUrl: null,
            createdAt: new Date(),
            updatedAt: new Date(),
        });
        const f = await markFilingDeposited('KARNATAKA', '2026-Q3', {});
        expect(f.deposited).toBe(true);
        expect(f.depositDate).not.toBeNull();
    });
});
//# sourceMappingURL=compliance.test.js.map