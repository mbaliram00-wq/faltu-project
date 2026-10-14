import { describe, it, expect } from 'vitest';
import { substitutionScore, substitutionCard } from './substitution-card.js';
describe('B.1 — deterministic substitution scoring (0.6·cosine + 0.3·price + 0.1·brand)', () => {
    const item = { productId: 'orig', name: 'Amul Butter 500g', quantity: 1, unitPaisa: 575 };
    it('scores an identical product highest', () => {
        const s = substitutionScore(item, { productId: 's', name: 'Amul Butter 500g', unitPaisa: 575 });
        expect(s).toBeCloseTo(1, 5);
    });
    it('rank: same brand+size > same size+other brand > unrelated', () => {
        const sameBrand = substitutionScore(item, { productId: 's1', name: 'Amul Butter 200g', unitPaisa: 260 });
        const otherBrand = substitutionScore(item, { productId: 's2', name: 'Nandini Butter 500g', unitPaisa: 540 });
        const unrelated = substitutionScore(item, { productId: 's3', name: 'Bread 400g', unitPaisa: 45 });
        expect(sameBrand).toBeGreaterThan(otherBrand);
        expect(otherBrand).toBeGreaterThan(unrelated);
    });
    it('weights exactly per the plan formula (cosine 1 after size-strip)', () => {
        const s = substitutionScore(item, { productId: 's1', name: 'Amul Butter 200g', unitPaisa: 260 });
        expect(s).toBeCloseTo(0.6 * 1 + 0.3 * 0.452 + 0.1 * 1, 3);
    });
    it('selection prefers the same-brand pack', () => {
        const card = substitutionCard(item, [
            { productId: 's1', name: 'Amul Butter 200g', unitPaisa: 260 },
            { productId: 's2', name: 'Nandini Butter 500g', unitPaisa: 540 },
            { productId: 's3', name: 'Bread 400g', unitPaisa: 45 },
        ]);
        expect(card.productId).toBe('s1');
    });
});
//# sourceMappingURL=stage3.test.js.map