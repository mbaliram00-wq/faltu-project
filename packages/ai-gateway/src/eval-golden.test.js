import { describe, it, expect } from 'vitest';
import { AiGateway } from './index.js';
import { MockProvider } from './providers.js';
import { DEGRADED_OUTPUTS } from './degraded.js';
/**
 * Golden eval harness (offline): locks the live consumer features'
 * fail-open behavior — every feature that the monolith wires into the
 * gateway must return a deterministic, consumer-parseable degraded output
 * when the provider is down. LLM-as-judge evals (ADR-021, gated on the
 * 50K-order corpus) extend this file later; this baseline must stay green.
 */
const LIVE_FEATURES = [
    'fraud-advisory',
    'subst-rerank',
    'cx-reply',
    'reply-suggestions',
    'reorder',
    'substitution',
    'support-reply',
    'moderation',
];
const downProvider = () => new MockProvider('down', () => {
    throw new Error('provider down');
});
const memCache = () => {
    const m = new Map();
    return {
        get: async (k) => m.get(k) ?? null,
        set: async (k, v, ttl) => {
            void ttl;
            m.set(k, v);
        },
    };
};
describe('ai-gateway golden eval (offline degraded baseline)', () => {
    it.each(LIVE_FEATURES)('feature %s fails open to its exact degraded output', async (feature) => {
        const g = new AiGateway({ providers: [downProvider()] });
        const res = await g.generate({ feature, messages: [{ role: 'user', content: 'x' }] });
        expect(res.text).toBe(DEGRADED_OUTPUTS[feature]);
    });
    it('degraded outputs stay parseable through their consumer parsers', () => {
        expect(JSON.parse(DEGRADED_OUTPUTS['subst-rerank'])).toEqual([]);
        expect(JSON.parse(DEGRADED_OUTPUTS['reply-suggestions'])).toEqual([]);
        expect(DEGRADED_OUTPUTS['fraud-advisory']).toMatch(/confidence: \d+/);
    });
    it('live feature budgets are recorded and enforced', async () => {
        const ok = new MockProvider('ok', () => 'y', 10);
        const g = new AiGateway({
            providers: [ok],
            budgetPaisa: { 'subst-rerank': 1 },
        });
        const a = await g.generate({ feature: 'subst-rerank', messages: [{ role: 'user', content: '1' }] });
        expect(a.costPaisa).toBe(1);
        expect(g.spend('subst-rerank')).toBe(1);
        await expect(g.generate({ feature: 'subst-rerank', messages: [{ role: 'user', content: '2' }] })).rejects.toThrow(/budget|Budget/i);
    });
    it('cache key is stable across whitespace variants for live features', () => {
        for (const feature of LIVE_FEATURES) {
            expect(AiGateway.normalizeCacheKey(feature, [{ role: 'user', content: '  Milk  price  ' }])).toBe(AiGateway.normalizeCacheKey(feature, [{ role: 'user', content: 'Milk price' }]));
        }
    });
});
//# sourceMappingURL=eval-golden.test.js.map