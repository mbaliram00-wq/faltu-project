import { describe, it, expect, vi, beforeEach } from 'vitest';
vi.mock('@faltu/db', () => {
    const orderItem = { findMany: vi.fn(), groupBy: vi.fn() };
    const product = { findMany: vi.fn() };
    return { prisma: { orderItem, product } };
});
import { prisma } from '@faltu/db';
import { listRecommendations } from './recommendations.js';
const STORE = '11111111-1111-4111-8111-111111111111';
const P_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const P_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const P_C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
function productRow(id) {
    return {
        id,
        storeId: STORE,
        name: `Product ${id.slice(0, 4)}`,
        description: null,
        pricePaisa: 1000,
        category: 'dairy',
        imageUrl: null,
    };
}
beforeEach(() => {
    vi.clearAllMocks();
});
describe('listRecommendations — popularity (no productId)', () => {
    it('returns products ranked by units sold', async () => {
        vi.mocked(prisma.orderItem.groupBy).mockResolvedValue([
            { productId: P_B, _sum: { quantity: 40 } },
            { productId: P_C, _sum: { quantity: 12 } },
        ]);
        vi.mocked(prisma.product.findMany).mockResolvedValue([
            productRow(P_B),
            productRow(P_C),
        ]);
        const out = await listRecommendations(STORE, { limit: 5 });
        expect(out.map((p) => p.id)).toEqual([P_B, P_C]);
        expect(prisma.orderItem.groupBy).toHaveBeenCalledWith(expect.objectContaining({
            by: ['productId'],
            where: { order: { storeId: STORE } },
            take: 5,
        }));
    });
    it('returns [] when the store has no order history', async () => {
        vi.mocked(prisma.orderItem.groupBy).mockResolvedValue([]);
        expect(await listRecommendations(STORE)).toEqual([]);
        expect(prisma.product.findMany).not.toHaveBeenCalled();
    });
});
describe('listRecommendations — co-purchase (productId given)', () => {
    it('ranks co-bought products first, popularity backfills the shelf', async () => {
        vi.mocked(prisma.orderItem.findMany).mockResolvedValue([
            { orderId: 'o1' },
            { orderId: 'o2' },
        ]);
        // co-purchase: B bought with A; popularity backfill: C
        vi.mocked(prisma.orderItem.groupBy)
            .mockResolvedValueOnce([{ productId: P_B, _sum: { quantity: 6 } }])
            .mockResolvedValueOnce([{ productId: P_C, _sum: { quantity: 30 } }]);
        vi.mocked(prisma.product.findMany).mockResolvedValue([
            productRow(P_B),
            productRow(P_C),
        ]);
        const out = await listRecommendations(STORE, { productId: P_A, limit: 2 });
        expect(out.map((p) => p.id)).toEqual([P_B, P_C]);
        // seed orders bounded scan, scoped to store
        expect(prisma.orderItem.findMany).toHaveBeenCalledWith(expect.objectContaining({
            where: { productId: P_A, order: { storeId: STORE } },
            take: 200,
        }));
        // backfill excludes the seed product and co-purchase winners
        expect(vi.mocked(prisma.orderItem.groupBy).mock.calls[1][0]).toMatchObject({
            where: { order: { storeId: STORE }, productId: { notIn: [P_A, P_B] } },
        });
    });
    it('falls back to pure popularity when the product was never ordered', async () => {
        vi.mocked(prisma.orderItem.findMany).mockResolvedValue([]);
        vi.mocked(prisma.orderItem.groupBy).mockResolvedValue([
            { productId: P_C, _sum: { quantity: 9 } },
        ]);
        vi.mocked(prisma.product.findMany).mockResolvedValue([productRow(P_C)]);
        const out = await listRecommendations(STORE, { productId: P_A });
        expect(out.map((p) => p.id)).toEqual([P_C]);
    });
});
//# sourceMappingURL=recommendations.test.js.map