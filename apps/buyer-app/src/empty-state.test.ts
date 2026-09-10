import { describe, it, expect } from 'vitest';
import { emptyState } from './empty-state.js';

describe('empty state', () => {
  it('returns a distinct body + CTA per kind', () => {
    const orders = emptyState('orders');
    const cart = emptyState('cart');
    const address = emptyState('address');
    const offline = emptyState('offline');
    expect(orders.cta).toBe('Browse stores');
    expect(cart.cta).toBe('Start shopping');
    expect(address.cta).toBe('Add address');
    expect(offline.cta).toBe('Retry');
    expect(orders.statusText).toBe(orders.title);
  });

  it('every kind ships a decorative SVG icon — never an emoji', () => {
    for (const kind of ['orders', 'cart', 'address', 'offline'] as const) {
      const v = emptyState(kind);
      expect(v.iconSvg.startsWith('<svg')).toBe(true);
      expect(v.iconSvg).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);
      expect(v.iconSvg).toContain('stroke-linecap="round"');
      expect(v.iconSvg).not.toMatch(/strokeLinecap|strokeWidth/);
    }
  });
});
