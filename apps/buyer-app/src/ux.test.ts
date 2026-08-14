import { describe, it, expect } from 'vitest';
import { etaRangeLabel } from './eta-range.js';
import { buildReorderCard } from './reorder-card.js';
import { CHECKOUT_SECTIONS } from './checkout-steps.js';
import { cartAddFeedback } from './cart-micro.js';

describe('S1.1 — ETA range', () => {
  it('renders an en-dash range from backend etaMin/etaMax minutes', () => {
    expect(etaRangeLabel({ etaMin: 8, etaMax: 12 })).toBe('8–12 min');
  });

  it('collapses a degenerate range to a single value', () => {
    expect(etaRangeLabel({ etaMin: 10, etaMax: 10 })).toBe('10 min');
  });

  it('rejects an inverted range', () => {
    expect(() => etaRangeLabel({ etaMin: 15, etaMax: 5 })).toThrow(/etaMin/);
  });

  it('renders a placeholder when the backend has no ETA', () => {
    expect(etaRangeLabel({ etaMin: null, etaMax: null })).toBe('—');
  });

  it('fills a missing bound from the other bound', () => {
    expect(etaRangeLabel({ etaMin: 8, etaMax: null })).toBe('8 min');
    expect(etaRangeLabel({ etaMin: null, etaMax: 12 })).toBe('12 min');
  });
});

describe('S1.2 — reorder card', () => {
  const lastOrder = {
    id: 'o-1',
    storeId: 'store-1',
    storeName: 'Sector 14 Kirana',
    totalPaisa: 2450,
    items: [
      { productId: 'p-1', quantity: 2 },
      { productId: 'p-2', quantity: 1 },
    ],
  };

  it('builds a one-tap reorder payload from the last order', () => {
    const card = buildReorderCard(lastOrder);
    expect(card.storeId).toBe('store-1');
    expect(card.storeName).toBe('Sector 14 Kirana');
    expect(card.itemCount).toBe(3);
    expect(card.totalPaisa).toBe(2450);
    expect(card.items).toEqual([
      { productId: 'p-1', quantity: 2 },
      { productId: 'p-2', quantity: 1 },
    ]);
  });

  it('labels the card for reorder-first placement', () => {
    const card = buildReorderCard(lastOrder);
    expect(card.kind).toBe('reorder');
  });

  it('rejects an empty order — no reorder card without items', () => {
    expect(() => buildReorderCard({ ...lastOrder, items: [] })).toThrow(/items/);
  });
});

describe('S1.3 — one-screen checkout', () => {
  it('declares the three checkout sections as one scrollable screen — no step indicator', () => {
    expect(CHECKOUT_SECTIONS.map((s) => s.id)).toEqual(['address', 'payment', 'review']);
    for (const s of CHECKOUT_SECTIONS) {
      expect(s.oneScreen).toBe(true);
      expect((s as { step?: number }).step).toBeUndefined();
    }
  });

  it('every section carries its required fields for validation order', () => {
    expect(CHECKOUT_SECTIONS[0]!.requiredFields).toContain('addressLine');
    expect(CHECKOUT_SECTIONS[1]!.requiredFields).toContain('paymentMethod');
    expect(CHECKOUT_SECTIONS[2]!.requiredFields).toContain('orderSummary');
  });
});

describe('S1.4 — cart add micro-interaction', () => {
  it('returns the UI_UX_SYSTEM catalog tokens for item-added-to-cart', () => {
    const fx = cartAddFeedback();
    expect(fx.color).toBe('#34D399');
    expect(fx.durationMs).toBe(200);
    expect(fx.animationClass).toContain('w-cart-add-pulse');
    expect(fx.haptic).toBe('impact-light');
  });

  it('suppresses the animation class when the user prefers reduced motion', () => {
    const fx = cartAddFeedback({ reducedMotion: true });
    expect(fx.animationClass).toBe('');
    expect(fx.color).toBe('#34D399');
  });
});
