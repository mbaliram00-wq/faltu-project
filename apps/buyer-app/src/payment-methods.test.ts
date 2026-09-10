import { describe, it, expect } from 'vitest';
import { maskCard, paymentMethods } from './payment-methods.js';

const NOW = '2026-09-05T10:00:00Z';

describe('payment methods', () => {
  it('defaults to the most recently used method when none is explicitly marked default', () => {
    const methods = [
      { id: 'm1', kind: 'card' as const, display: '**** 1234', lastUsedAt: '2026-08-01T00:00:00Z', isDefault: false },
      { id: 'm2', kind: 'upi' as const, display: 'user@bank', lastUsedAt: '2026-09-01T00:00:00Z', isDefault: false },
    ];
    const v = paymentMethods(methods, NOW);
    expect(v.defaultId).toBe('m2');
  });

  it('explicit default wins over recency', () => {
    const methods = [
      { id: 'm1', kind: 'card' as const, display: '**** 1234', lastUsedAt: '2026-09-01T00:00:00Z', isDefault: false },
      { id: 'm2', kind: 'upi' as const, display: 'user@bank', lastUsedAt: '2026-08-01T00:00:00Z', isDefault: true },
    ];
    const v = paymentMethods(methods, NOW);
    expect(v.defaultId).toBe('m2');
  });

  it('returns null default when no methods are active', () => {
    const v = paymentMethods([], NOW);
    expect(v.defaultId).toBeNull();
    expect(v.statusText).toMatch(/no saved/i);
  });

  it('maskCard shows last 4 digits with asterisk prefix', () => {
    expect(maskCard('4242424242424242')).toBe('**** 4242');
    expect(maskCard('123')).toBe('123');
  });

  it('statusText carries a live-region string', () => {
    const v = paymentMethods([
      { id: 'm1', kind: 'card' as const, display: '**** 4242', lastUsedAt: null, isDefault: true },
    ], NOW);
    expect(v.statusText.length).toBeGreaterThan(0);
  });
});
