import { describe, it, expect } from 'vitest';
import { stockBadge } from './stock-badge.js';
describe('stockBadge', () => {
    it('in-stock for plenty', () => {
        expect(stockBadge(10).state).toBe('in-stock');
    });
    it('low for ≤3', () => {
        expect(stockBadge(2).state).toBe('low');
        expect(stockBadge(2).label).toBe('Only 2 left');
        expect(stockBadge(3).state).toBe('low');
        expect(stockBadge(3).label).toBe('Only 3 left');
    });
    it('oos for zero', () => {
        expect(stockBadge(0).state).toBe('oos');
        expect(stockBadge(0).label).toBe('Unavailable');
    });
    it('back-soon when restock eta given', () => {
        expect(stockBadge(0, 'tomorrow').state).toBe('back-soon');
    });
    it('aria label has count when low', () => {
        expect(stockBadge(1).ariaLabel).toMatch(/1 left/);
    });
});
//# sourceMappingURL=stock-badge.test.js.map