import { describe, it, expect } from 'vitest';
import { rankCampaigns, relevanceOf, RELEVANCE_CAP } from './service.js';
const CAMPAIGNS = [
    { id: 'c-high-bid', productId: 'p1', bidPaisa: 500_000 },
    { id: 'c-low-bid', productId: 'p2', bidPaisa: 50_000 },
];
describe('relevanceOf', () => {
    it('is the click share of impressions', () => {
        expect(relevanceOf({ impression: 100, click: 10 })).toBeCloseTo(0.1);
    });
    it('is zero with no impressions', () => {
        expect(relevanceOf({ impression: 0, click: 0 })).toBe(0);
        expect(relevanceOf(undefined)).toBe(0);
    });
    it('never exceeds the cap', () => {
        expect(relevanceOf({ impression: 10, click: 50 })).toBe(RELEVANCE_CAP);
    });
});
describe('rankCampaigns', () => {
    it('a zero-relevance campaign scores 0 even at the top bid', () => {
        const ranked = rankCampaigns(CAMPAIGNS, {
            storeId: 's1',
            counts: { 'c-high-bid': { impression: 1000, click: 0 }, 'c-low-bid': { impression: 10, click: 5 } },
        });
        expect(ranked[0]?.campaignId).toBe('c-low-bid');
        expect(ranked[1]?.score).toBe(0);
    });
    it('a higher bid wins at equal relevance', () => {
        const ranked = rankCampaigns(CAMPAIGNS, {
            storeId: 's1',
            counts: { 'c-high-bid': { impression: 10, click: 5 }, 'c-low-bid': { impression: 10, click: 5 } },
        });
        expect(ranked.map((r) => r.campaignId)).toEqual(['c-high-bid', 'c-low-bid']);
        expect(ranked[0]?.score).toBe(250_000);
    });
    it('Redis down (no counters) still returns a bid-ordered list', () => {
        const ranked = rankCampaigns(CAMPAIGNS, { storeId: 's1' });
        expect(ranked.map((r) => r.campaignId)).toEqual(['c-high-bid', 'c-low-bid']);
        expect(ranked.every((r) => r.score === 0)).toBe(true);
    });
});
//# sourceMappingURL=ads.test.js.map