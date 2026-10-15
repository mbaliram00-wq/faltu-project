import { describe, it, expect } from 'vitest';
import { listGoals, findGoal, suggestBasket, basketTotal } from './basket-goal.js';
describe('listGoals', () => {
    it('returns all built-in goals', () => {
        const goals = listGoals();
        expect(goals.length).toBeGreaterThanOrEqual(5);
        expect(goals.map((g) => g.id)).toContain('movie-night');
        expect(goals.map((g) => g.id)).toContain('monthly-groceries');
    });
});
describe('findGoal', () => {
    it('matches by id', () => {
        expect(findGoal('movie-night')?.label).toBe('Movie night');
    });
    it('matches by full label', () => {
        expect(findGoal('Movie night')?.id).toBe('movie-night');
    });
    it('matches by partial label', () => {
        expect(findGoal('breakfast')?.id).toBe('weekly-breakfast');
    });
    it('returns null for unknown', () => {
        expect(findGoal('xyz unknown goal')).toBeNull();
    });
});
describe('suggestBasket', () => {
    it('returns one item per category', () => {
        const goal = listGoals().find((g) => g.id === 'movie-night');
        const basket = suggestBasket(goal, 2);
        expect(basket.length).toBe(goal.categories.length);
    });
    it('scales quantity for more people', () => {
        const goal = listGoals().find((g) => g.id === 'dinner-for-4');
        const small = suggestBasket(goal, 2);
        const large = suggestBasket(goal, 8);
        expect(large[0].quantity).toBeGreaterThan(small[0].quantity);
    });
    it('scales down for fewer people', () => {
        const goal = listGoals().find((g) => g.id === 'dinner-for-4');
        const basket = suggestBasket(goal, 1);
        expect(basket[0].quantity).toBe(1);
    });
    it('flags scaled baskets in note', () => {
        const goal = listGoals().find((g) => g.id === 'dinner-for-4');
        const basket = suggestBasket(goal, 8);
        expect(basket[0].note).toMatch(/scaled/i);
    });
});
describe('basketTotal', () => {
    it('sums price * quantity', () => {
        const t = basketTotal([
            { category: 'rice', name: 'Rice 5kg', unitPaisa: 50000, quantity: 1 },
            { category: 'dal', name: 'Dal 1kg', unitPaisa: 15000, quantity: 2 },
        ], null);
        expect(t.totalPaisa).toBe(80000);
        expect(t.itemCount).toBe(3);
        expect(t.perPersonPaisa).toBeNull();
    });
    it('computes per-person split', () => {
        const t = basketTotal([{ category: 'cake', name: 'Cake', unitPaisa: 50000, quantity: 1 }], 4);
        expect(t.perPersonPaisa).toBe(12500);
    });
});
//# sourceMappingURL=basket-goal.test.js.map