import { describe, it, expect } from 'vitest';
import { frequentlyBoughtTogether } from './frequently-bought-together.js';
describe('frequentlyBoughtTogether', () => {
    it('returns top N by score', () => {
        const out = frequentlyBoughtTogether(10000, [
            { productId: 'a', name: 'A', unitPaisa: 5000, coOccurrence: 15 },
            { productId: 'b', name: 'B', unitPaisa: 8000, coOccurrence: 8 },
            { productId: 'c', name: 'C', unitPaisa: 2000, coOccurrence: 4 },
        ], { max: 2 });
        expect(out.length).toBe(2);
        expect(out[0].productId).toBe('a');
    });
    it('filters by minCoOccurrence', () => {
        const out = frequentlyBoughtTogether(10000, [
            { productId: 'a', name: 'A', unitPaisa: 5000, coOccurrence: 1 },
        ], { minCoOccurrence: 2 });
        expect(out).toEqual([]);
    });
    it('uses natural reason text for high co-occurrence', () => {
        const out = frequentlyBoughtTogether(10000, [
            { productId: 'a', name: 'A', unitPaisa: 5000, coOccurrence: 12 },
        ]);
        expect(out[0].reason).toMatch(/bought together/i);
    });
    it('uses short reason for low co-occurrence', () => {
        const out = frequentlyBoughtTogether(10000, [
            { productId: 'a', name: 'A', unitPaisa: 5000, coOccurrence: 3 },
        ]);
        expect(out[0].reason).toMatch(/goes with/i);
    });
    it('returns empty for empty input', () => {
        expect(frequentlyBoughtTogether(10000, [])).toEqual([]);
    });
    it('penalizes extreme price ratios', () => {
        const out = frequentlyBoughtTogether(100, [
            { productId: 'cheap', name: 'Cheap', unitPaisa: 10, coOccurrence: 10 },
            { productId: 'pricey', name: 'Pricey', unitPaisa: 100000, coOccurrence: 10 },
        ]);
        expect(out.length).toBe(2);
    });
});
//# sourceMappingURL=frequently-bought-together.test.js.map