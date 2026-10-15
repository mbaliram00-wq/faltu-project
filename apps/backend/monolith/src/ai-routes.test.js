import { describe, expect, it } from 'vitest';
import { deterministicPlan, enforcePlan } from './ai-routes.js';
const products = [
    { id: 'p1', name: 'Amul Milk 1L', pricePaisa: 6000 },
    { id: 'p2', name: 'Brown Bread', pricePaisa: 4500 },
    { id: 'p3', name: 'Chicken Biryani Kit', pricePaisa: 19900 },
    { id: 'p4', name: 'Eggs 6 pack', pricePaisa: 6600 },
];
describe('deterministicPlan', () => {
    it('takes products in order at qty 1 until the budget runs out', () => {
        const plan = deterministicPlan(products, 12000);
        expect(plan.lines).toEqual([
            { productId: 'p1', quantity: 1 },
            { productId: 'p2', quantity: 1 },
        ]);
        expect(plan.totalPaisa).toBe(10500);
    });
    it('nil budget = no price gate, stops at MAX_PLAN_LINES', () => {
        const many = Array.from({ length: 20 }, (_, i) => ({ id: `x${i}`, name: `Item ${i}`, pricePaisa: 100 }));
        const plan = deterministicPlan(many, null);
        expect(plan.lines).toHaveLength(12);
        expect(plan.totalPaisa).toBe(1200);
    });
    it('vegOnly drops non-veg when veg flag is explicitly false', () => {
        const productsWithVeg = [
            { id: 'p1', name: 'Amul Milk 1L', pricePaisa: 6000, veg: true },
            { id: 'p2', name: 'Brown Bread', pricePaisa: 4500, veg: true },
            { id: 'p3', name: 'Chicken Biryani Kit', pricePaisa: 19900, veg: false },
            { id: 'p4', name: 'Eggs 6 pack', pricePaisa: 6600, veg: false },
        ];
        const plan = deterministicPlan(productsWithVeg, null, { vegOnly: true, excludeIds: new Set(['p1']) });
        expect(plan.lines.map((l) => l.productId)).toEqual(['p2']);
    });
    it('vegOnly honors explicit veg flag', () => {
        const flagged = [
            { id: 'f1', name: 'Soup', pricePaisa: 100, veg: false },
            { id: 'f2', name: 'Fruit Salad', pricePaisa: 100, veg: true },
            { id: 'f3', name: 'Dal Fry', pricePaisa: 100 },
        ];
        const plan = deterministicPlan(flagged, null, { vegOnly: true });
        expect(plan.lines.map((l) => l.productId)).toEqual(['f2']);
    });
});
describe('enforcePlan', () => {
    it('rejects garbage: non-object, empty/missing lines, unknown shape', () => {
        expect(enforcePlan(null, products, null)).toBeNull();
        expect(enforcePlan('{"lines":[]}', products, null)).toBeNull();
        expect(enforcePlan({ lines: [] }, products, null)).toBeNull();
        expect(enforcePlan({ lines: [{ nope: 1 }] }, products, null)).toBeNull();
    });
    it('drops hallucinated productIds, clamps quantity to [1, 99]', () => {
        const plan = enforcePlan({ lines: [{ productId: 'ghost', quantity: 1 }, { productId: 'p1', quantity: 0 }, { productId: 'p2', quantity: 1000 }] }, products, null);
        expect(plan).not.toBeNull();
        expect(plan.lines).toEqual([
            { productId: 'p1', quantity: 1 },
            { productId: 'p2', quantity: 99 },
        ]);
    });
    it('trims to budget and caps at 12 lines', () => {
        const plan = enforcePlan({ lines: products.map((p) => ({ productId: p.id, quantity: 1 })) }, products, 12000);
        expect(plan.lines.map((l) => l.productId)).toEqual(['p1', 'p2']);
        expect(plan.totalPaisa).toBe(10500);
        const many = Array.from({ length: 15 }, (_, i) => ({ id: `y${i}`, name: `Y${i}`, pricePaisa: 100 }));
        const capped = enforcePlan({ lines: many.map((m) => ({ productId: m.id, quantity: 1 })) }, many, null);
        expect(capped.lines).toHaveLength(12);
    });
    it('null budget ignores price', () => {
        const plan = enforcePlan({ lines: products.map((p) => ({ productId: p.id, quantity: 1 })) }, products, null);
        expect(plan.totalPaisa).toBe(6000 + 4500 + 19900 + 6600);
    });
});
//# sourceMappingURL=ai-routes.test.js.map