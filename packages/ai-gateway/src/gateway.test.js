import { describe, it, expect } from 'vitest';
import { AiGateway, BudgetExceededError } from './index.js';
import { MockProvider } from './providers.js';
const mockCache = () => {
    const m = new Map();
    return {
        get: async (k) => m.get(k) ?? null,
        set: async (k, v, ttl) => {
            void ttl;
            m.set(k, v);
        },
    };
};
describe('ai-gateway', () => {
    it('routes by feature to cheap vs frontier providers', async () => {
        const cheap = new MockProvider('cheap', (m) => `cheap:${m.length}`);
        const frontier = new MockProvider('frontier', (m) => `frontier:${m.length}`);
        const g = new AiGateway({
            providers: [cheap, frontier],
            routing: { reorder: 'cheap', assistant: 'frontier' },
            defaultProviderId: 'cheap',
        });
        expect(g.providerFor('reorder').id).toBe('cheap');
        expect(g.providerFor('assistant').id).toBe('frontier');
        expect(g.providerFor('unknown').id).toBe('cheap');
        const r = await g.generate({
            feature: 'assistant',
            messages: [{ role: 'user', content: 'hi' }],
        });
        expect(r.provider).toBe('frontier');
        expect(r.text).toBe('frontier:1');
    });
    it('semantic cache returns cached result without calling provider', async () => {
        let calls = 0;
        const p = new MockProvider('mock', (m) => {
            calls += 1;
            return `call-${calls}:${m[0].content}`;
        });
        const g = new AiGateway({ providers: [p], cacheKv: mockCache() });
        const msg = [{ role: 'user', content: '  Milk  price  ' }];
        const a = await g.generate({ feature: 'f', messages: msg });
        const b = await g.generate({
            feature: 'f',
            messages: [{ role: 'user', content: 'Milk price' }],
        });
        expect(calls).toBe(1);
        expect(b.cached).toBe(true);
        expect(b.text).toBe(a.text);
        // normalized key ignores whitespace differences
        expect(AiGateway.normalizeCacheKey('f', msg)).toBe(AiGateway.normalizeCacheKey('f', [{ role: 'user', content: 'Milk price' }]));
    });
    it('hard budget throws BudgetExceededError and tracks spend', async () => {
        const p = new MockProvider('mock', () => 'x', 10);
        const g = new AiGateway({
            providers: [p],
            budgetPaisa: { reorder: 1 },
        });
        const a = await g.generate({
            feature: 'reorder',
            messages: [{ role: 'user', content: '1' }],
        });
        expect(a.costPaisa).toBe(1);
        expect(g.spend('reorder')).toBe(1);
        await expect(g.generate({ feature: 'reorder', messages: [{ role: 'user', content: '2' }] })).rejects.toBeInstanceOf(BudgetExceededError);
    });
    it('unknown provider id throws', () => {
        const g = new AiGateway({
            providers: [new MockProvider('a')],
            defaultProviderId: 'missing',
        });
        expect(() => g.providerFor('x')).toThrow(/not registered/);
    });
});
//# sourceMappingURL=gateway.test.js.map