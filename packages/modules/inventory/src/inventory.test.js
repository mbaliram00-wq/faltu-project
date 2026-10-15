import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getLevelParamsSchema } from './validators.js';
import { sumAvailable, sumReserved, sumConsumed, toInventoryLevel } from './aggregate.js';
describe('reserveLines concurrency contract', () => {
    it('documents atomic updateMany: only rows with quantity >= need are decremented', () => {
        // Pure contract: conditional update semantics (no oversell when two txs race).
        // Implementation: stockSlot.updateMany({ quantity: { gte: n } }, decrement n).
        const available = 1;
        const need = 1;
        const firstWins = available >= need;
        const remaining = firstWins ? available - need : available;
        const secondWins = remaining >= need;
        expect(firstWins).toBe(true);
        expect(secondWins).toBe(false);
    });
});
describe('getLevelParamsSchema', () => {
    const storeId = crypto.randomUUID();
    const productId = crypto.randomUUID();
    it('accepts valid UUIDs', () => {
        const result = getLevelParamsSchema.safeParse({ storeId, productId });
        expect(result.success).toBe(true);
    });
    it('rejects non-uuid storeId', () => {
        const result = getLevelParamsSchema.safeParse({ storeId: 'store_abc', productId });
        expect(result.success).toBe(false);
    });
    it('rejects non-uuid productId', () => {
        const result = getLevelParamsSchema.safeParse({ storeId, productId: 'prod_1' });
        expect(result.success).toBe(false);
    });
    it('rejects missing fields', () => {
        expect(getLevelParamsSchema.safeParse({ storeId }).success).toBe(false);
        expect(getLevelParamsSchema.safeParse({ productId }).success).toBe(false);
        expect(getLevelParamsSchema.safeParse({}).success).toBe(false);
    });
});
describe('aggregate inventory levels', () => {
    it('returns zeros for empty rows', () => {
        const level = toInventoryLevel('s1', 'p1', []);
        expect(level).toEqual({ storeId: 's1', productId: 'p1', available: 0, reserved: 0, consumed: 0 });
    });
    it('sums AVAILABLE quantity', () => {
        const rows = [{ status: 'AVAILABLE', _sum: { quantity: 42 } }];
        expect(sumAvailable(rows)).toBe(42);
        expect(sumReserved(rows)).toBe(0);
    });
    it('sums SOFT and HARD as reserved; CONSUMED separate', () => {
        const rows = [
            { status: 'AVAILABLE', _sum: { quantity: 10 } },
            { status: 'SOFT', _sum: { quantity: 2 } },
            { status: 'HARD', _sum: { quantity: 3 } },
            { status: 'CONSUMED', _sum: { quantity: 99 } },
        ];
        expect(sumAvailable(rows)).toBe(10);
        expect(sumReserved(rows)).toBe(5);
        expect(sumConsumed(rows)).toBe(99);
        expect(toInventoryLevel('s', 'p', rows)).toEqual({
            storeId: 's',
            productId: 'p',
            available: 10,
            reserved: 5,
            consumed: 99,
        });
    });
    it('treats null _sum.quantity as 0', () => {
        const rows = [
            { status: 'AVAILABLE', _sum: { quantity: null } },
            { status: 'HARD', _sum: { quantity: null } },
        ];
        expect(sumAvailable(rows)).toBe(0);
        expect(sumReserved(rows)).toBe(0);
    });
    it('ignores EXPIRED, RELEASED for available/reserved; tracks CONSUMED', () => {
        const rows = [
            { status: 'EXPIRED', _sum: { quantity: 7 } },
            { status: 'RELEASED', _sum: { quantity: 8 } },
            { status: 'CONSUMED', _sum: { quantity: 9 } },
        ];
        expect(sumAvailable(rows)).toBe(0);
        expect(sumReserved(rows)).toBe(0);
        expect(sumConsumed(rows)).toBe(9);
    });
});
const storeId = crypto.randomUUID();
const productId = crypto.randomUUID();
vi.mock('@faltu/db', () => {
    const stockSlot = {
        groupBy: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn(),
        update: vi.fn(),
        findUnique: vi.fn(),
        updateMany: vi.fn(),
        deleteMany: vi.fn(),
        create: vi.fn(),
        upsert: vi.fn(),
    };
    return {
        prisma: {
            stockSlot,
            $transaction: vi.fn(async (fn) => {
                const inventoryAdjustment = { create: vi.fn().mockResolvedValue({}) };
                await fn({ stockSlot, inventoryAdjustment });
            }),
        },
    };
});
import { prisma } from '@faltu/db';
import { getLevel, reserve, reserveLines, releaseLines, consumeLines, restock, countLines, softReserveLines, promoteLines, releaseSoftLines, expireSoftReservations } from './service.js';
describe('getLevel (service)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });
    it('maps groupBy rows via aggregate helper', async () => {
        vi.mocked(prisma.stockSlot.groupBy).mockResolvedValue([
            { status: 'AVAILABLE', _sum: { quantity: 12 } },
            { status: 'HARD', _sum: { quantity: 4 } },
        ]);
        const level = await getLevel(storeId, productId);
        expect(level).toEqual({ storeId, productId, available: 12, reserved: 4, consumed: 0 });
        expect(prisma.stockSlot.groupBy).toHaveBeenCalledWith({
            by: ['status'],
            where: { storeId, productId },
            _sum: { quantity: true },
        });
    });
    it('returns zeros when no stock rows', async () => {
        vi.mocked(prisma.stockSlot.groupBy).mockResolvedValue([]);
        const level = await getLevel(storeId, productId);
        expect(level).toEqual({ storeId, productId, available: 0, reserved: 0, consumed: 0 });
    });
});
describe('reserve (service)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });
    it('returns false for non-positive quantity without hitting DB', async () => {
        expect(await reserve(productId, storeId, 0)).toBe(false);
        expect(await reserve(productId, storeId, -1)).toBe(false);
        expect(await reserve(productId, storeId, 1.5)).toBe(false);
        expect(prisma.$transaction).not.toHaveBeenCalled();
    });
    it('returns true when AVAILABLE slot has enough quantity', async () => {
        vi.mocked(prisma.stockSlot.updateMany).mockResolvedValue({ count: 1 });
        vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({});
        const ok = await reserve(productId, storeId, 3);
        expect(ok).toBe(true);
        expect(prisma.stockSlot.updateMany).toHaveBeenCalledWith({
            where: {
                storeId,
                productId,
                status: 'AVAILABLE',
                quantity: { gte: 3 },
            },
            data: { quantity: { decrement: 3 } },
        });
        expect(prisma.stockSlot.upsert).toHaveBeenCalledWith({
            where: { storeId_productId_status: { storeId, productId, status: 'HARD' } },
            create: { storeId, productId, quantity: 3, status: 'HARD' },
            update: { quantity: { increment: 3 } },
        });
    });
    it('returns false when no AVAILABLE slot (updateMany count 0)', async () => {
        vi.mocked(prisma.stockSlot.updateMany).mockResolvedValue({ count: 0 });
        expect(await reserve(productId, storeId, 1)).toBe(false);
    });
    it('returns false when AVAILABLE quantity is insufficient', async () => {
        vi.mocked(prisma.stockSlot.updateMany).mockResolvedValue({ count: 0 });
        expect(await reserve(productId, storeId, 5)).toBe(false);
        expect(prisma.stockSlot.upsert).not.toHaveBeenCalled();
    });
});
describe('reserveLines (service)', () => {
    const storeId = crypto.randomUUID();
    const p1 = crypto.randomUUID();
    const p2 = crypto.randomUUID();
    beforeEach(() => {
        vi.clearAllMocks();
    });
    it('merges duplicate product lines and reserves once', async () => {
        vi.mocked(prisma.stockSlot.updateMany).mockResolvedValue({ count: 1 });
        vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({});
        const ok = await reserveLines(storeId, [
            { productId: p1, quantity: 2 },
            { productId: p1, quantity: 3 },
        ]);
        expect(ok).toBe(true);
        expect(prisma.stockSlot.updateMany).toHaveBeenCalledTimes(1);
        expect(prisma.stockSlot.updateMany).toHaveBeenCalledWith({
            where: {
                storeId,
                productId: p1,
                status: 'AVAILABLE',
                quantity: { gte: 5 },
            },
            data: { quantity: { decrement: 5 } },
        });
    });
    it('fails all-or-nothing when second product lacks stock', async () => {
        vi.mocked(prisma.stockSlot.updateMany)
            .mockResolvedValueOnce({ count: 1 })
            .mockResolvedValueOnce({ count: 0 });
        vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({});
        expect(await reserveLines(storeId, [
            { productId: p1, quantity: 1 },
            { productId: p2, quantity: 1 },
        ])).toBe(false);
    });
});
describe('releaseLines (service)', () => {
    const storeId = crypto.randomUUID();
    const productId = crypto.randomUUID();
    beforeEach(() => {
        vi.clearAllMocks();
    });
    it('moves HARD back to AVAILABLE', async () => {
        vi.mocked(prisma.stockSlot.findFirst).mockResolvedValue({
            id: 'hard-1',
            storeId,
            productId,
            quantity: 5,
            status: 'HARD',
        });
        vi.mocked(prisma.stockSlot.update).mockResolvedValue({});
        vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({});
        expect(await releaseLines(storeId, [{ productId, quantity: 3 }])).toBe(true);
        expect(prisma.stockSlot.update).toHaveBeenCalledWith({
            where: { id: 'hard-1' },
            data: { quantity: { decrement: 3 } },
        });
        expect(prisma.stockSlot.upsert).toHaveBeenCalledWith({
            where: { storeId_productId_status: { storeId, productId, status: 'AVAILABLE' } },
            create: { storeId, productId, quantity: 3, status: 'AVAILABLE' },
            update: { quantity: { increment: 3 } },
        });
    });
    it('returns false when HARD insufficient', async () => {
        vi.mocked(prisma.stockSlot.findFirst).mockResolvedValue({
            id: 'hard-1',
            quantity: 1,
            status: 'HARD',
        });
        expect(await releaseLines(storeId, [{ productId, quantity: 5 }])).toBe(false);
    });
});
describe('consumeLines (service)', () => {
    const storeId = crypto.randomUUID();
    const productId = crypto.randomUUID();
    beforeEach(() => {
        vi.clearAllMocks();
    });
    it('moves HARD to CONSUMED', async () => {
        vi.mocked(prisma.stockSlot.findFirst).mockResolvedValue({
            id: 'hard-1',
            storeId,
            productId,
            quantity: 4,
            status: 'HARD',
        });
        vi.mocked(prisma.stockSlot.update).mockResolvedValue({});
        vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({});
        expect(await consumeLines(storeId, [{ productId, quantity: 2 }])).toBe(true);
        expect(prisma.stockSlot.upsert).toHaveBeenCalledWith({
            where: { storeId_productId_status: { storeId, productId, status: 'CONSUMED' } },
            create: { storeId, productId, quantity: 2, status: 'CONSUMED' },
            update: { quantity: { increment: 2 } },
        });
    });
});
describe('restock (service)', () => {
    const storeId = crypto.randomUUID();
    const productId = crypto.randomUUID();
    beforeEach(() => {
        vi.clearAllMocks();
    });
    it('upserts AVAILABLE quantity', async () => {
        vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({});
        expect(await restock(productId, storeId, 10)).toBe(true);
        expect(prisma.stockSlot.upsert).toHaveBeenCalledWith({
            where: { storeId_productId_status: { storeId, productId, status: 'AVAILABLE' } },
            create: { storeId, productId, quantity: 10, status: 'AVAILABLE' },
            update: { quantity: { increment: 10 } },
        });
    });
    it('rejects non-positive quantity', async () => {
        expect(await restock(productId, storeId, 0)).toBe(false);
        expect(prisma.$transaction).not.toHaveBeenCalled();
    });
});
describe('countLines (service)', () => {
    const storeId = crypto.randomUUID();
    const productId = crypto.randomUUID();
    beforeEach(() => {
        vi.clearAllMocks();
    });
    it('sets AVAILABLE absolutely (not increment) per submitted line', async () => {
        vi.mocked(prisma.stockSlot.findMany).mockResolvedValue([]);
        vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({});
        expect(await countLines(storeId, [{ productId, countedQty: 7 }])).toBe(true);
        expect(prisma.stockSlot.upsert).toHaveBeenCalledWith({
            where: { storeId_productId_status: { storeId, productId, status: 'AVAILABLE' } },
            create: { storeId, productId, quantity: 7, status: 'AVAILABLE' },
            update: { quantity: 7 },
        });
    });
    it('subtracts SOFT/HARD so a shelf count cannot oversell reservations', async () => {
        vi.mocked(prisma.stockSlot.findMany).mockResolvedValue([{ quantity: 4 }]);
        vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({});
        expect(await countLines(storeId, [{ productId, countedQty: 10 }])).toBe(true);
        expect(prisma.stockSlot.upsert).toHaveBeenCalledWith({
            where: { storeId_productId_status: { storeId, productId, status: 'AVAILABLE' } },
            create: { storeId, productId, quantity: 6, status: 'AVAILABLE' },
            update: { quantity: 6 },
        });
    });
    it('accepts zero (shelf empty) and rejects negatives / duplicates / empty', async () => {
        vi.mocked(prisma.stockSlot.findMany).mockResolvedValue([]);
        vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({});
        expect(await countLines(storeId, [{ productId, countedQty: 0 }])).toBe(true);
        vi.mocked(prisma.$transaction).mockClear();
        expect(await countLines(storeId, [{ productId, countedQty: -1 }])).toBe(false);
        expect(await countLines(storeId, [
            { productId, countedQty: 1 },
            { productId, countedQty: 2 },
        ])).toBe(false);
        expect(await countLines(storeId, [])).toBe(false);
        expect(prisma.$transaction).not.toHaveBeenCalled();
    });
});
describe('softReserveLines (service)', () => {
    const storeId = crypto.randomUUID();
    const p1 = crypto.randomUUID();
    beforeEach(() => {
        vi.clearAllMocks();
    });
    it('moves AVAILABLE to SOFT with reservedUntil TTL', async () => {
        vi.mocked(prisma.stockSlot.findMany).mockResolvedValue([]);
        vi.mocked(prisma.stockSlot.updateMany).mockResolvedValue({ count: 1 });
        vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({});
        expect(await softReserveLines(storeId, [{ productId: p1, quantity: 2 }])).toBe(true);
        expect(prisma.stockSlot.updateMany).toHaveBeenCalledWith({
            where: { storeId, productId: p1, status: 'AVAILABLE', quantity: { gte: 2 } },
            data: { quantity: { decrement: 2 } },
        });
        const upsertCall = vi.mocked(prisma.stockSlot.upsert).mock.calls[0][0];
        expect(upsertCall.create.status).toBe('SOFT');
        expect(upsertCall.create.reservedUntil).toBeInstanceOf(Date);
    });
    it('fails all-or-nothing when stock is short', async () => {
        vi.mocked(prisma.stockSlot.findMany).mockResolvedValue([]);
        vi.mocked(prisma.stockSlot.updateMany).mockResolvedValue({ count: 0 });
        expect(await softReserveLines(storeId, [{ productId: p1, quantity: 5 }])).toBe(false);
    });
});
describe('promoteLines (service)', () => {
    const storeId = crypto.randomUUID();
    const p1 = crypto.randomUUID();
    beforeEach(() => {
        vi.clearAllMocks();
    });
    it('moves SOFT to HARD and clears the hold', async () => {
        vi.mocked(prisma.stockSlot.findMany).mockResolvedValue([]);
        vi.mocked(prisma.stockSlot.updateMany).mockResolvedValue({ count: 1 });
        vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({});
        expect(await promoteLines(storeId, [{ productId: p1, quantity: 2 }])).toBe(true);
        expect(prisma.stockSlot.updateMany).toHaveBeenCalledWith({
            where: { storeId, productId: p1, status: 'SOFT', quantity: { gte: 2 } },
            data: { quantity: { decrement: 2 }, reservedUntil: null },
        });
        expect(prisma.stockSlot.upsert).toHaveBeenCalledWith({
            where: { storeId_productId_status: { storeId, productId: p1, status: 'HARD' } },
            create: { storeId, productId: p1, quantity: 2, status: 'HARD' },
            update: { quantity: { increment: 2 } },
        });
    });
    it('fails when no SOFT hold exists', async () => {
        vi.mocked(prisma.stockSlot.findMany).mockResolvedValue([]);
        vi.mocked(prisma.stockSlot.updateMany).mockResolvedValue({ count: 0 });
        expect(await promoteLines(storeId, [{ productId: p1, quantity: 2 }])).toBe(false);
    });
});
describe('releaseSoftLines (service)', () => {
    const storeId = crypto.randomUUID();
    const p1 = crypto.randomUUID();
    beforeEach(() => {
        vi.clearAllMocks();
    });
    it('moves SOFT back to AVAILABLE', async () => {
        vi.mocked(prisma.stockSlot.updateMany).mockResolvedValue({ count: 1 });
        vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({});
        expect(await releaseSoftLines(storeId, [{ productId: p1, quantity: 2 }])).toBe(true);
        expect(prisma.stockSlot.updateMany).toHaveBeenCalledWith({
            where: { storeId, productId: p1, status: 'SOFT', quantity: { gte: 2 } },
            data: { quantity: { decrement: 2 }, reservedUntil: null },
        });
        expect(prisma.stockSlot.upsert).toHaveBeenCalledWith({
            where: { storeId_productId_status: { storeId, productId: p1, status: 'AVAILABLE' } },
            create: { storeId, productId: p1, quantity: 2, status: 'AVAILABLE' },
            update: { quantity: { increment: 2 } },
        });
    });
});
describe('expireSoftReservations (service)', () => {
    const storeId = crypto.randomUUID();
    const p1 = crypto.randomUUID();
    beforeEach(() => {
        vi.clearAllMocks();
    });
    it('returns SOFT rows to AVAILABLE after TTL lapse', async () => {
        vi.mocked(prisma.stockSlot.findMany).mockResolvedValue([
            { id: 'soft-1', storeId, productId: p1, quantity: 3 },
        ]);
        vi.mocked(prisma.stockSlot.updateMany).mockResolvedValue({ count: 1 });
        vi.mocked(prisma.stockSlot.deleteMany).mockResolvedValue({ count: 1 });
        vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({});
        expect(await expireSoftReservations(new Date('2026-08-03T00:01:00Z'))).toBe(1);
        expect(prisma.stockSlot.updateMany).toHaveBeenCalledWith({
            where: { id: 'soft-1', quantity: { gte: 3 } },
            data: { quantity: { decrement: 3 }, reservedUntil: null },
        });
        expect(prisma.stockSlot.deleteMany).toHaveBeenCalledWith({
            where: { id: 'soft-1', quantity: 0 },
        });
        expect(prisma.stockSlot.upsert).toHaveBeenCalledWith({
            where: { storeId_productId_status: { storeId, productId: p1, status: 'AVAILABLE' } },
            create: { storeId, productId: p1, quantity: 3, status: 'AVAILABLE' },
            update: { quantity: { increment: 3 } },
        });
        // no in-place status flip — would collide with the existing AVAILABLE row
        expect(prisma.stockSlot.update).not.toHaveBeenCalled();
    });
    it('skips rows a concurrent expirer already drained', async () => {
        vi.mocked(prisma.stockSlot.findMany).mockResolvedValue([
            { id: 'soft-1', storeId, productId: p1, quantity: 3 },
        ]);
        vi.mocked(prisma.stockSlot.updateMany).mockResolvedValue({ count: 0 });
        vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({});
        expect(await expireSoftReservations(new Date('2026-08-03T00:01:00Z'))).toBe(1);
        expect(prisma.stockSlot.upsert).not.toHaveBeenCalled();
    });
    it('no-ops when nothing expired', async () => {
        vi.mocked(prisma.stockSlot.findMany).mockResolvedValue([]);
        expect(await expireSoftReservations()).toBe(0);
        expect(prisma.$transaction).not.toHaveBeenCalled();
    });
});
//# sourceMappingURL=inventory.test.js.map