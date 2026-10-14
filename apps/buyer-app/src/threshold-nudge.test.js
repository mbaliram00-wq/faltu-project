import { describe, it, expect } from 'vitest';
import { thresholdNudge } from './threshold-nudge.js';
const OFFERS = [
    { kind: 'free-delivery', thresholdPaisa: 19900, reward: 'Free delivery' },
    { kind: 'discount', thresholdPaisa: 50000, reward: '15% off' },
];
describe('thresholdNudge', () => {
    it('returns null with no offers', () => {
        expect(thresholdNudge(10000, [])).toBeNull();
    });
    it('shows free-delivery nudge when below first threshold', () => {
        const v = thresholdNudge(10000, OFFERS);
        expect(v.unlocked).toBe(false);
        expect(v.shortByPaisa).toBe(9900);
        expect(v.message).toBe('Add ₹99 more for free delivery');
        expect(v.progress).toBeCloseTo(0.5, 1);
    });
    it('shows discount nudge when between thresholds', () => {
        const v = thresholdNudge(30000, OFFERS);
        expect(v.unlocked).toBe(false);
        expect(v.message).toBe('Add ₹200 more to unlock 15% off');
    });
    it('marks all unlocked when past last threshold', () => {
        const v = thresholdNudge(60000, OFFERS);
        expect(v.unlocked).toBe(true);
        expect(v.message).toBe('All offers unlocked');
    });
    it('rounds short-by paisa up to next rupee', () => {
        const v = thresholdNudge(19750, OFFERS);
        expect(v.message).toBe('Add ₹2 more for free delivery');
    });
    it('handles freebie kind', () => {
        const v = thresholdNudge(100, [
            { kind: 'freebie', thresholdPaisa: 1000, reward: 'a free dessert' },
        ]);
        expect(v.message).toBe('Add ₹9 more to get a free dessert');
    });
});
//# sourceMappingURL=threshold-nudge.test.js.map