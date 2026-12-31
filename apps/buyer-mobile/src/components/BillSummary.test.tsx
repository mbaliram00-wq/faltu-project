/**
 * BillSummary — money math + row gating (integer paisa, never FREE on unknown fee).
 * Renders by invoking the pure component with a mocked theme (same walk pattern
 * as a11y-labels.test.tsx — @testing-library/react-native pulls RN flow syntax
 * that vite cannot parse in this repo).
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';

// This file needs happy-dom for rendering, so import.meta.url is not a file:
// URL. The TSX gate runs with the app package as cwd.
const cartSource = readFileSync(resolve(process.cwd(), 'src/screens/CartScreen.tsx'), 'utf8');
const checkoutSource = readFileSync(resolve(process.cwd(), 'src/screens/CheckoutScreen.tsx'), 'utf8');

// Same RN-surface mock as a11y-labels.test.tsx: react-native's Flow source
// cannot be parsed by vite/rolldown, so host components become no-op nodes.
vi.mock('react-native', () => {
  const host = (name: string) => {
    const C = (_props: { children?: unknown }) => null;
    C.displayName = name;
    (C as { __host?: boolean }).__host = true;
    return C;
  };
  return { View: host('View'), Text: host('Text') };
});

vi.mock('../theme/ThemeProvider', () => ({
  useTheme: () => ({
    colors: {
      surface: '#fff',
      border: '#ddd',
      text: '#111',
      textMuted: '#666',
      textSecondary: '#333',
      price: '#111',
      priceSavings: '#0a0',
    },
    radius: { md: 8 },
    space: { sm: 8 },
  }),
}));

vi.mock('../i18n/LocaleProvider', async () => {
  const { t } = await vi.importActual<typeof import('../i18n/account')>('../i18n/account');
  return { useLocale: () => ({ locale: 'en', t: (key: string) => t('en', key) }) };
});

import { BillSummary } from './BillSummary';

interface AnyEl { type?: unknown; props?: Record<string, unknown> }

/** Flatten the element tree into an ordered list of rendered strings. */
function strings(node: unknown, out: string[] = []): string[] {
  if (node == null || typeof node === 'boolean' || typeof node === 'number') return out;
  if (typeof node === 'string') {
    out.push(node);
    return out;
  }
  if (Array.isArray(node)) {
    for (const child of node) strings(child, out);
    return out;
  }
  if (typeof node !== 'object') return out;
  const el = node as AnyEl;
  if (!('props' in el)) return out;
  const props = (el.props ?? {}) as Record<string, unknown>;
  let type: unknown = el.type;
  if (type !== null && typeof type === 'object' && 'type' in (type as object)) {
    type = (type as { type: unknown }).type;
  }
  if (typeof type === 'function') {
    if ((type as { __host?: boolean }).__host) {
      strings(props.children, out);
      return out;
    }
    strings((type as (p: unknown) => unknown)(props), out);
    return out;
  }
  strings(props.children, out);
  return out;
}

function renderBill(props: Parameters<typeof BillSummary>[0]): string[] {
  return strings(BillSummary(props));
}

/** Collect the props of every rendered element (same walk, props instead of text). */
function propsOf(node: unknown, out: Record<string, unknown>[] = []): Record<string, unknown>[] {
  if (node == null || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const child of node) propsOf(child, out);
    return out;
  }
  const el = node as AnyEl;
  if (!('props' in el)) return out;
  const props = (el.props ?? {}) as Record<string, unknown>;
  out.push(props);
  let type: unknown = el.type;
  if (type !== null && typeof type === 'object' && 'type' in (type as object)) {
    type = (type as { type: unknown }).type;
  }
  if (typeof type === 'function') {
    if ((type as { __host?: boolean }).__host) {
      propsOf(props.children, out);
      return out;
    }
    propsOf((type as (p: unknown) => unknown)(props), out);
    return out;
  }
  propsOf(props.children, out);
  return out;
}

function progressProp(props: Parameters<typeof BillSummary>[0]): number | undefined {
  const bar = propsOf(BillSummary(props)).find((p) => p.accessibilityRole === 'progressbar');
  return (bar?.accessibilityValue as { now: number } | undefined)?.now;
}

describe('BillSummary', () => {
  it('To pay = item total + delivery − discount, in paisa', () => {
    const s = renderBill({ subtotalPaisa: 14_000, deliveryPaisa: 2_900, discountPaisa: 5_000 });
    const i = s.indexOf('To pay');
    expect(i).toBeGreaterThan(-1);
    expect(s[i + 1]).toBe('₹119'); // 14000+2900-5000
    expect(s).toContain('Discount');
    expect(s).toContain('− ₹50');
  });

  it('includes rider tip in the bill and payable total', () => {
    const s = renderBill({ subtotalPaisa: 4_500, deliveryPaisa: 2_900, tipPaisa: 2_000 });
    expect(s).toContain('Rider tip');
    const i = s.indexOf('To pay');
    expect(s[i + 1]).toBe('₹94'); // 4500 + 2900 + 2000
  });

  it('shows the promo code as the discount row label', () => {
    const s = renderBill({
      subtotalPaisa: 4_500,
      deliveryPaisa: 0,
      discountPaisa: 1_000,
      discountLabel: 'Promo (FREEDEL)',
    });
    expect(s).toContain('Promo (FREEDEL)');
    expect(s).toContain('FREE');
    const i = s.indexOf('To pay');
    expect(s[i + 1]).toBe('₹35'); // 4500+0-1000
  });

  it('unknown fee renders "Calculated at checkout", never FREE', () => {
    const s = renderBill({ subtotalPaisa: 4_500, deliveryPaisa: null });
    expect(s).toContain('Calculated at checkout');
    expect(s).not.toContain('FREE');
    const i = s.indexOf('To pay');
    expect(s[i + 1]).toBe('Total not ready');
    const label = propsOf(BillSummary({ subtotalPaisa: 4_500, deliveryPaisa: null }))[0]?.accessibilityLabel;
    expect(label).toContain('to pay Total not ready');
    expect(label).not.toContain('to pay ₹45');
  });

  it('keeps a missing checkout quote unknown and uses the exact server total when present', () => {
    const props = { subtotalPaisa: 4_500, deliveryPaisa: 2_900, discountPaisa: 1_000, tipPaisa: 500 };
    const pending = renderBill({ ...props, quotedTotalPaisa: null, unknownTotalLabel: 'Pending total' });
    expect(pending[pending.indexOf('To pay') + 1]).toBe('Pending total');
    const quoted = renderBill({ ...props, quotedTotalPaisa: 7_500 });
    expect(quoted[quoted.indexOf('To pay') + 1]).toBe('₹75');
    expect(propsOf(BillSummary({ ...props, quotedTotalPaisa: 7_500 }))[0]?.accessibilityLabel).toContain('to pay ₹75');
  });

  it('keeps absent cart fees unknown and binds both screens to truthful labels', () => {
    const pending = renderBill({ subtotalPaisa: 20_000 });
    expect(pending[pending.indexOf('To pay') + 1]).toBe('Total not ready');
    // Wiring contracts complement the component render assertions, not full-screen UAT.
    expect(cartSource).toContain('deliveryPaisa === null');
    expect(cartSource).toContain("unknownTotalLabel={t('checkout.waitingTotal')}");
    expect(cartSource).toContain('{toPayLabel}');
    expect(checkoutSource).toContain('quotedTotalPaisa={checkoutQuote?.pricing.totalPaisa ?? null}');
    expect(checkoutSource).toContain("unknownTotalLabel={t('checkout.waitingTotal')}");
  });

  it('frees delivery at 0, shows the hint once, savings exactly once', () => {
    const s = renderBill({
      subtotalPaisa: 4_500,
      deliveryPaisa: 0,
      savingsPaisa: 300,
      deliveryHint: 'Add ₹154 more for free delivery',
    });
    expect(s).toContain('FREE');
    expect(s.filter((x) => x === 'Add ₹154 more for free delivery')).toHaveLength(1);
    expect(s.filter((x) => x === '− ₹3')).toHaveLength(1);
    expect(s.some((x) => x.includes('You saved'))).toBe(false); // duplicate footer removed
  });

  it('free-delivery progress track shows the gap, hides when free/unknown', () => {
    const half = { subtotalPaisa: 7_700, deliveryPaisa: 2_500, deliveryHint: 'Add ₹77 more for free delivery', freeDeliveryProgress: 0.5 };
    expect(progressProp(half)).toBe(50);
    expect(progressProp({ ...half, freeDeliveryProgress: 1 })).toBeUndefined();
    expect(progressProp({ ...half, freeDeliveryProgress: null })).toBeUndefined();
    expect(progressProp({ ...half, deliveryPaisa: null })).toBeUndefined();
  });
});
