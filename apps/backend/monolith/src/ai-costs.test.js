import { describe, it, expect, beforeEach } from 'vitest';
import { recordAiCall, aiCostSnapshot, resetAiCosts } from './ai-costs.js';
const call = (overrides = {}) => ({
    feature: 'reorder',
    provider: 'mock',
    tokens: 10,
    latencyMs: 5,
    cached: false,
    degraded: false,
    costPaisa: 1,
    ...overrides,
});
beforeEach(() => {
    resetAiCosts();
});
describe('ai-costs registry', () => {
    it('aggregates calls per feature and averages latency', () => {
        recordAiCall(call({ feature: 'reorder', costPaisa: 2, tokens: 20, latencyMs: 10 }));
        recordAiCall(call({ feature: 'reorder', costPaisa: 4, tokens: 40, latencyMs: 30 }));
        recordAiCall(call({ feature: 'subst-rerank', costPaisa: 1, tokens: 5, latencyMs: 7 }));
        const snap = aiCostSnapshot();
        expect(snap).toHaveLength(2);
        const reorder = snap.find((r) => r.feature === 'reorder');
        expect(reorder).toMatchObject({ calls: 2, costPaisa: 6, tokens: 60, latencyMs: 20 });
        // sorts by cost desc
        expect(snap[0].feature).toBe('reorder');
    });
    it('counts cached and degraded calls', () => {
        recordAiCall(call({ cached: true, costPaisa: 0 }));
        recordAiCall(call({ degraded: true, costPaisa: 0 }));
        const row = aiCostSnapshot()[0];
        expect(row.cached).toBe(1);
        expect(row.degraded).toBe(1);
        expect(row.calls).toBe(2);
    });
});
//# sourceMappingURL=ai-costs.test.js.map