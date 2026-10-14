/**
 * getHomeFeed store mapping — cuisine/imageUrl provenance, city-SLA ETA default.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
vi.mock('@faltu/db', () => {
    const store = { findMany: vi.fn() };
    const order = { findMany: vi.fn() };
    return { prisma: { store, order } };
});
import { prisma } from '@faltu/db';
import { getHomeFeed } from './feed.js';
const RESTAURANT = '61000000-0000-4000-8000-000000000001';
const GROCERY = '22222222-2222-4222-8222-222222222222';
function row(id, cuisine, imageUrl) {
    return {
        id,
        name: id === GROCERY ? 'Faltu Demo Store' : 'Spice Route Biryani',
        location: 'Gurgaon',
        cuisine,
        imageUrl,
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-02'),
    };
}
beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.store.findMany).mockResolvedValue([
        row(RESTAURANT, 'Biryani', `/images/${RESTAURANT}`),
        row(GROCERY, null, null),
    ]);
});
describe('getHomeFeed', () => {
    it('maps cuisine + imageUrl; never surfaces location as cuisine', async () => {
        const feed = await getHomeFeed();
        const items = feed.sections.flatMap((s) => s.items);
        const biryani = items.find((i) => i.id === RESTAURANT);
        expect(biryani?.cuisine).toBe('Biryani');
        expect(biryani?.imageUrl).toBe(`/images/${RESTAURANT}`);
        expect(biryani?.cuisine).not.toBe('Gurgaon');
        const demo = items.find((i) => i.id === GROCERY);
        expect(demo?.cuisine).toBeNull();
        expect(demo?.imageUrl).toBeNull();
    });
    it('defaults etaMinutes to the city SLA (10), not a per-store lie', async () => {
        const feed = await getHomeFeed();
        const items = feed.sections.flatMap((s) => s.items);
        expect(items.length).toBeGreaterThan(0);
        expect(items.every((i) => i.etaMinutes === 10)).toBe(true);
    });
    it('uses the city-anchor ETA from getStoreFulfillment when wired', async () => {
        const feed = await getHomeFeed({
            getStoreFulfillment: async (id) => ({
                etaMinutes: id === GROCERY ? 8 : 22,
                openNow: true,
                openLocal: '07:00',
                closeLocal: '23:30',
                timezone: 'Asia/Kolkata',
                deliveryFeePaisa: 2900,
                freeDeliveryAbovePaisa: 19900,
            }),
        });
        const items = feed.sections.flatMap((s) => s.items);
        expect(items.find((i) => i.id === GROCERY)?.etaMinutes).toBe(8);
        expect(items.find((i) => i.id === RESTAURANT)?.etaMinutes).toBe(22);
    });
    it('hook failure falls back to the city SLA default', async () => {
        const feed = await getHomeFeed({
            getStoreFulfillment: async () => {
                throw new Error('boom');
            },
        });
        const items = feed.sections.flatMap((s) => s.items);
        expect(items.every((i) => i.etaMinutes === 10)).toBe(true);
    });
});
//# sourceMappingURL=feed.test.js.map