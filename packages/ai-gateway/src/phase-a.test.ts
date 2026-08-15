import { describe, it, expect, vi } from 'vitest';
import { AiGateway, BudgetExceededError, RateLimitError, DEGRADED_OUTPUTS, type CallInfo } from './index.js';
import { MockProvider } from './providers.js';
import { pickReorderOrder, parseVoiceIntent } from './degraded.js';

const mockCache = () => {
  const m = new Map<string, string>();
  return {
    get: async (k: string) => m.get(k) ?? null,
    set: async (k: string, v: string, ttl: number) => {
      void ttl;
      m.set(k, v);
    },
  };
};

const MSG = [{ role: 'user' as const, content: 'hi' }];

describe('A.1 — hard timeout fails open to degraded output', () => {
  it('returns the degraded output for the feature when the provider times out', async () => {
    const slow = {
      id: 'slow',
      complete: async () => {
        await new Promise((r) => setTimeout(r, 200));
        return { text: 'late', usage: { inputTokens: 1, outputTokens: 1 } };
      },
    };
    const g = new AiGateway({ providers: [slow], defaultTimeoutMs: 20 });
    const r = await g.generate({ feature: 'voice', messages: MSG });
    expect(r.degraded).toBe(true);
    expect(r.provider).toBe('degraded');
    expect(r.text).toContain(DEGRADED_OUTPUTS.voice);
  });

  it('a timeout counts as a provider failure for the breaker', async () => {
    const slow = {
      id: 'slow',
      complete: async () => {
        await new Promise((r) => setTimeout(r, 100));
        return { text: 'late', usage: { inputTokens: 1, outputTokens: 1 } };
      },
    };
    const g = new AiGateway({ providers: [slow], defaultTimeoutMs: 10, breaker: { failThreshold: 3, cooldownMs: 60_000 } });
    for (let i = 0; i < 3; i++) await g.generate({ feature: 'voice', messages: MSG });
    expect(g.breakerState('slow')).toBe('OPEN');
  });
});

describe('A.1 — circuit breaker', () => {
  it('opens after the failure threshold and skips the provider', async () => {
    const failing = { id: 'flaky', complete: async () => { throw new Error('llm down'); } };
    const g = new AiGateway({
      providers: [failing],
      breaker: { failThreshold: 2, cooldownMs: 60_000 },
    });
    for (let i = 0; i < 2; i++) await g.generate({ feature: 'search', messages: MSG });
    expect(g.breakerState('flaky')).toBe('OPEN');
    const r = await g.generate({ feature: 'search', messages: MSG });
    expect(r.provider).toBe('degraded');
  });

  it('half-open probe succeeds and closes the breaker', async () => {
    let fail = true;
    const p = {
      id: 'flaky2',
      complete: async () => {
        if (fail) throw new Error('llm down');
        return { text: 'ok', usage: { inputTokens: 1, outputTokens: 1 } };
      },
    };
    const g = new AiGateway({ providers: [p], breaker: { failThreshold: 1, cooldownMs: 20 } });
    await g.generate({ feature: 'search', messages: MSG });
    expect(g.breakerState('flaky2')).toBe('OPEN');
    await new Promise((r) => setTimeout(r, 30));
    expect(g.breakerState('flaky2')).toBe('HALF_OPEN');
    fail = false;
    const r = await g.generate({ feature: 'search', messages: MSG });
    expect(r.provider).toBe('flaky2');
    expect(g.breakerState('flaky2')).toBe('CLOSED');
  });
});

describe('A.1 — fallback chain: provider fail → cache → degraded', () => {
  it('returns a cached result when the provider fails (no degraded)', async () => {
    const cache = mockCache();
    await cache.set('search:user:hi', JSON.stringify({ text: 'cached', provider: 'p', costPaisa: 1, cached: false, degraded: false, usage: { inputTokens: 1, outputTokens: 1 } }), 60);
    const failing = { id: 'boom', complete: async () => { throw new Error('down'); } };
    const g = new AiGateway({ providers: [failing], cacheKv: cache });
    const r = await g.generate({
      feature: 'search',
      messages: MSG,
      cacheKey: 'search:user:hi',
    });
    expect(r.cached).toBe(true);
    expect(r.degraded).toBe(false);
  });

  it('degraded output is per-feature and deterministic', () => {
    expect(DEGRADED_OUTPUTS.reorder).toContain('most recent');
    expect(DEGRADED_OUTPUTS.search).toContain('BM25');
    expect(DEGRADED_OUTPUTS.voice).toContain('keyword');
    expect(DEGRADED_OUTPUTS.moderation).toContain('allow');
  });
});

describe('A.1 — per-feature+user rate limiting', () => {
  it('throws RateLimitError when the bucket is exhausted', async () => {
    const p = new MockProvider('p', () => 'x');
    const g = new AiGateway({ providers: [p], rateLimit: { capacity: 2, refillPerSec: 0.01 } });
    await g.generate({ feature: 'voice', messages: MSG, user: { id: 'u1' } });
    await g.generate({ feature: 'voice', messages: MSG, user: { id: 'u1' } });
    await expect(
      g.generate({ feature: 'voice', messages: MSG, user: { id: 'u1' } }),
    ).rejects.toThrow(RateLimitError);
  });

  it('different users have independent buckets', async () => {
    const p = new MockProvider('p', () => 'x');
    const g = new AiGateway({ providers: [p], rateLimit: { capacity: 1, refillPerSec: 0.01 } });
    await g.generate({ feature: 'voice', messages: MSG, user: { id: 'u1' } });
    await expect(g.generate({ feature: 'voice', messages: MSG, user: { id: 'u2' } })).resolves.toMatchObject({ provider: 'p' });
  });
});

describe('A.1 — observability hook', () => {
  it('reports per-call cost/latency/cache/degraded', async () => {
    const calls: CallInfo[] = [];
    const p = new MockProvider('p', () => 'x', 20);
    const g = new AiGateway({ providers: [p], onCall: (i) => calls.push(i) });
    await g.generate({ feature: 'search', messages: MSG });
    expect(calls).toHaveLength(1);
    expect(calls[0]!).toMatchObject({ feature: 'search', provider: 'p', costPaisa: 2, cached: false, degraded: false });
    expect(typeof calls[0]!.latencyMs).toBe('number');
  });
});

describe('A.3 — deterministic reorder fallback (degraded reorder)', () => {
  const orders = [
    { orderId: 'o1', status: 'DELIVERED', placedAt: '2026-08-01T09:00:00Z', items: [{ productId: 'p1', inStock: true }, { productId: 'p2', inStock: false }] },
    { orderId: 'o2', status: 'DELIVERED', placedAt: '2026-08-10T18:00:00Z', items: [{ productId: 'p3', inStock: true }, { productId: 'p4', inStock: true }] },
    { orderId: 'o3', status: 'CANCELLED', placedAt: '2026-08-12T09:00:00Z', items: [] },
  ];

  it('picks the most recent successful order by default', () => {
    const pick = pickReorderOrder(orders, { now: '2026-08-14T09:00:00Z' });
    expect(pick.orderId).toBe('o2');
  });

  it('prefers stock coverage when orders are equally recent', () => {
    const near = [
      { orderId: 'a', status: 'DELIVERED', placedAt: '2026-08-13T09:00:00Z', items: [{ productId: 'p1', inStock: true }] },
      { orderId: 'b', status: 'DELIVERED', placedAt: '2026-08-13T09:01:00Z', items: [{ productId: 'p2', inStock: false }] },
    ];
    expect(pickReorderOrder(near, { now: '2026-08-14T09:00:00Z' }).orderId).toBe('a');
  });

  it('prefers an order matching the user typical hour', () => {
    const orders2 = [
      { orderId: 'a', status: 'DELIVERED', placedAt: '2026-08-13T09:00:00Z', items: [{ productId: 'p1', inStock: true }] },
      { orderId: 'b', status: 'DELIVERED', placedAt: '2026-08-13T18:30:00Z', items: [{ productId: 'p2', inStock: true }] },
    ];
    const pick = pickReorderOrder(orders2, { now: '2026-08-14T19:00:00Z', typicalHours: [18, 19] });
    expect(pick.orderId).toBe('b');
  });

  it('rejects when no successful order exists', () => {
    expect(() => pickReorderOrder([orders[2]!], { now: '2026-08-14T09:00:00Z' })).toThrow(/successful/);
  });
});

describe('A.4 — degraded voice intent parser (keyword, deterministic)', () => {
  it('classifies reorder', () => {
    expect(parseVoiceIntent("reorder my last week's order").intent).toBe('reorder');
  });

  it('classifies add with items', () => {
    const r = parseVoiceIntent('add 500g onions, a dozen eggs, 1L milk');
    expect(r.intent).toBe('add');
    expect(r.items).toHaveLength(3);
  });

  it('classifies remove', () => {
    const r = parseVoiceIntent('remove the paneer');
    expect(r.intent).toBe('remove');
    expect(r.items?.[0]).toContain('paneer');
  });

  it('classifies modify quantity', () => {
    const r = parseVoiceIntent('make it 2 kg onions instead');
    expect(r.intent).toBe('modify_qty');
    expect(r.items?.[0]).toContain('onions');
  });

  it('classifies navigate and checkout', () => {
    expect(parseVoiceIntent('show me snacks').intent).toBe('navigate');
    expect(parseVoiceIntent('place order').intent).toBe('checkout');
  });

  it('escalates to human on no match', () => {
    expect(parseVoiceIntent('blah blah foo').intent).toBe('fallback');
  });
});
