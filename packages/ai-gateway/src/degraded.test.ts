import { describe, it, expect } from 'vitest';
import { pickReorderOrder, parseVoiceIntent } from './degraded.js';

describe('A.3 — deterministic reorder pick (restored headless core)', () => {
  const orders = [
    { orderId: 'o1', status: 'DELIVERED', placedAt: '2026-08-10T09:00:00Z', items: [{ productId: 'a', inStock: true }] },
    { orderId: 'o2', status: 'DELIVERED', placedAt: '2026-08-15T18:00:00Z', items: [{ productId: 'b', inStock: false }, { productId: 'c' }] },
    { orderId: 'o3', status: 'CANCELLED', placedAt: '2026-08-16T09:00:00Z', items: [{ productId: 'd' }] },
  ];
  it('recency dominates partial stock coverage (1 pt/day vs capped 50)', () => {
    const pick = pickReorderOrder(orders, { now: '2026-08-17T00:00:00Z' });
    expect(pick.orderId).toBe('o2');
    expect(pick.reason).toBe('most recent successful order');
  });
  it('fully in stock beats partial stock at equal recency', () => {
    const pick = pickReorderOrder(
      [
        { orderId: 'o1', status: 'DELIVERED', placedAt: '2026-08-15T18:00:00Z', items: [{ productId: 'a', inStock: true }] },
        { orderId: 'o2', status: 'DELIVERED', placedAt: '2026-08-15T18:00:00Z', items: [{ productId: 'b', inStock: false }, { productId: 'c' }] },
      ],
      { now: '2026-08-17T00:00:00Z' },
    );
    expect(pick.orderId).toBe('o1');
    expect(pick.reason).toContain('fully in stock');
  });
  it('typical purchase hour adds a bonus (o1 at 09:00Z beats newer o2)', () => {
    const pick = pickReorderOrder(orders, { now: '2026-08-17T00:00:00Z', typicalHours: [9] });
    expect(pick.orderId).toBe('o1');
  });
  it('no successful order throws', () => {
    expect(() => pickReorderOrder([{ orderId: 'o3', status: 'CANCELLED', placedAt: '2026-08-16T09:00:00Z', items: [] }], { now: '2026-08-17T00:00:00Z' })).toThrow();
  });
});

describe('A.4 — deterministic voice intent parse (restored headless core)', () => {
  it('reorder intent, item extracted', () => {
    const out = parseVoiceIntent('reorder my usual milk and bread');
    expect(out.intent).toBe('reorder');
    expect(out.items).toContain('milk');
    expect(out.items).toContain('bread');
  });
  it('add intent with quantity prefix stripped', () => {
    expect(parseVoiceIntent('i want 2 kg rice').intent).toBe('add');
  });
  it('unknown utterance escalates to human', () => {
    expect(parseVoiceIntent('hmm what does this do')).toEqual({ intent: 'fallback', items: [] });
  });
  it('checkout intent', () => {
    expect(parseVoiceIntent('place order now').intent).toBe('checkout');
  });
});
