import { describe, it, expect } from 'vitest';
import { reorderSuggestions } from './reorder-suggestions.js';
const NOW = '2026-09-06T12:00:00Z';
function iso(daysAgo, hour = 12) {
    const d = new Date(NOW);
    d.setUTCDate(d.getUTCDate() - daysAgo);
    d.setUTCHours(hour);
    return d.toISOString();
}
describe('reorderSuggestions', () => {
    it('returns last order as primary', () => {
        const orders = [
            { id: 'o1', placedAt: iso(1), storeId: 's1', storeName: 'A', totalPaisa: 50000, items: [{ productId: 'p1', quantity: 2 }] },
            { id: 'o2', placedAt: iso(10), storeId: 's2', storeName: 'B', totalPaisa: 30000, items: [{ productId: 'p2', quantity: 1 }] },
        ];
        const out = reorderSuggestions(orders, NOW);
        expect(out[0].kind).toBe('last');
        expect(out[0].storeId).toBe('s1');
    });
    it('includes same-weekday suggestion when within 14 days', () => {
        const lastWeek = iso(7);
        const orders = [
            { id: 'o1', placedAt: iso(1), storeId: 's1', storeName: 'A', totalPaisa: 100, items: [{ productId: 'p1', quantity: 1 }] },
            { id: 'o2', placedAt: lastWeek, storeId: 's2', storeName: 'B', totalPaisa: 200, items: [{ productId: 'p2', quantity: 1 }] },
        ];
        const out = reorderSuggestions(orders, NOW);
        expect(out.find((s) => s.kind === 'same-weekday')).toBeTruthy();
    });
    it('surfaces frequent items after 3+ orders', () => {
        const orders = [
            { id: 'o1', placedAt: iso(1), storeId: 's1', totalPaisa: 100, items: [{ productId: 'milk', quantity: 1 }] },
            { id: 'o2', placedAt: iso(3), storeId: 's1', totalPaisa: 100, items: [{ productId: 'milk', quantity: 1 }, { productId: 'bread', quantity: 1 }] },
            { id: 'o3', placedAt: iso(5), storeId: 's1', totalPaisa: 100, items: [{ productId: 'milk', quantity: 1 }, { productId: 'eggs', quantity: 1 }] },
        ];
        const out = reorderSuggestions(orders, NOW);
        const frequent = out.find((s) => s.kind === 'frequent');
        expect(frequent).toBeTruthy();
        expect(frequent.items.find((i) => i.productId === 'milk')).toBeTruthy();
    });
    it('caps frequent item quantity at 6', () => {
        const orders = Array.from({ length: 10 }, (_, i) => ({
            id: `o${i}`,
            placedAt: iso(i + 1),
            storeId: 's1',
            totalPaisa: 100,
            items: [{ productId: 'milk', quantity: 1 }],
        }));
        const out = reorderSuggestions(orders, NOW);
        const f = out.find((s) => s.kind === 'frequent');
        expect(f.items[0].quantity).toBeLessThanOrEqual(6);
    });
    it('returns empty for no orders', () => {
        expect(reorderSuggestions([], NOW)).toEqual([]);
    });
    it('respects preferredStoreId ordering when multiple suggestions', () => {
        const orders = [
            { id: 'o1', placedAt: iso(1), storeId: 's1', totalPaisa: 100, items: [{ productId: 'p1', quantity: 1 }, { productId: 'milk', quantity: 1 }] },
            { id: 'o2', placedAt: iso(3), storeId: 's2', totalPaisa: 100, items: [{ productId: 'p2', quantity: 1 }, { productId: 'milk', quantity: 1 }] },
            { id: 'o3', placedAt: iso(5), storeId: 's2', totalPaisa: 100, items: [{ productId: 'milk', quantity: 1 }] },
            { id: 'o4', placedAt: iso(7), storeId: 's2', totalPaisa: 100, items: [{ productId: 'milk', quantity: 1 }] },
        ];
        const out = reorderSuggestions(orders, NOW, { preferredStoreId: 's2' });
        const s2Entries = out.filter((s) => s.storeId === 's2');
        expect(s2Entries.length).toBeGreaterThan(0);
        expect(out[0].storeId).toBe('s2');
    });
});
//# sourceMappingURL=reorder-suggestions.test.js.map