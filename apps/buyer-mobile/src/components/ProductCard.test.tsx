/**
 * ProductCard/ProductTile price identity — card must tell the same offer story
 * as PDP (mrpPaisa-driven strike + % OFF, packSize caption + unit price).
 * Guards the dead-field bug: savingsPaisa/weight are legacy aliases the API
 * does not populate, so wiring them must never be the only path again.
 *
 * Same direct-invocation pattern as a11y-labels.test.tsx: RN Flow source is
 * unparseable by vite, so the RN surface is mocked and elements are walked.
 */
import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import type { ReactNode } from 'react';

vi.mock('react-native', () => {
  const host = (name: string) => {
    const C = (_props: { children?: ReactNode }) => null;
    C.displayName = name;
    (C as { __host?: boolean }).__host = true;
    return C;
  };
  return {
    View: host('View'),
    Text: host('Text'),
    TouchableOpacity: host('TouchableOpacity'),
    StyleSheet: {
      create: <T,>(s: T): T => s,
      flatten: (s: unknown) => s,
      hairlineWidth: 1,
    },
    Platform: { OS: 'android', select: <T,>(o: Record<string, T | undefined>): T => (o.android ?? o.default) as T },
  };
});

vi.mock('expo-image', () => ({ Image: (_props: unknown) => null }));

vi.mock('@expo/vector-icons', () => {
  const Feather = () => null;
  (Feather as { __host?: boolean }).__host = true;
  return { Feather };
});

vi.mock('../theme/ThemeProvider', () => ({
  useTheme: () => ({
    colors: {
      text: '#111',
      textMuted: '#666',
      price: '#060',
      priceOld: '#999',
      border: '#ddd',
      surface: '#fff',
      surfaceLow: '#f6f6f6',
      skeletonBase: '#eee',
      textDisabled: '#aaa',
      offer: '#c60',
      danger: '#e00',
      textOnAccent: '#fff',
      textOnOffer: '#fff',
      ratingSurface: '#ffd',
      rating: '#e80',
      stockUnavailable: '#c00',
      shadow: '#000',
    },
    radius: { sm: 4, md: 8, lg: 12 },
    space: { xs: 4, '2xs': 2, sm: 8 },
  }),
}));

vi.mock('./CartStepper', () => ({
  CartStepper: () => null,
  productStepTestIds: (id: string) => ({
    add: `add-${id}`,
    dec: `dec-${id}`,
    inc: `inc-${id}`,
    qty: `qty-${id}`,
  }),
}));
vi.mock('./StockBadge', () => ({ StockBadge: () => null }));
vi.mock('./VegMark', () => ({ VegMark: () => null }));
vi.mock('../config/apiBaseUrl', () => ({ apiBaseUrl: () => 'http://test' }));
vi.mock('../i18n/LocaleProvider', async () => {
  const { t } = await vi.importActual<typeof import('../i18n/account')>('../i18n/account');
  return { useLocale: () => ({ locale: 'en', t: (key: string) => t('en', key) }) };
});

import { ProductCard } from './ProductCard';
import { ProductTile } from './ProductTile';
import type { StoreProduct } from '@faltu/api-client';

interface AnyEl { props?: Record<string, unknown> }

/** Flatten the element tree into an ordered list of rendered strings. */
function strings(node: unknown, out: string[] = []): string[] {
  if (node == null || typeof node === 'boolean') return out;
  if (typeof node === 'string' || typeof node === 'number') {
    out.push(String(node));
    return out;
  }
  if (Array.isArray(node)) {
    for (const child of node) strings(child, out);
    return out;
  }
  const el = node as AnyEl;
  if (el.props?.children !== undefined) strings(el.props.children, out);
  return out;
}

/** React.memo wraps the component — unwrap to invoke the function directly. */
function renderCard(product: Partial<StoreProduct>, extra: Record<string, unknown> = {}): string[] {
  const C = (ProductCard as unknown as { type: (p: unknown) => unknown }).type;
  const out = C({
    product: { id: 'p1', storeId: 's1', pricePaisa: 4500, ...product },
    cartQty: 0,
    isFavorite: false,
    onAdd: () => {},
    onDec: () => {},
    onInc: () => {},
    onToggleFavorite: () => {},
    onPress: () => {},
    ...extra,
  });
  return strings(out);
}

function renderTile(product: Partial<StoreProduct>): string[] {
  const C = (ProductTile as unknown as { type?: (p: unknown) => unknown }).type ?? ProductTile;
  const out = (C as (p: unknown) => unknown)({
    product: { id: 'p1', storeId: 's1', pricePaisa: 4500, ...product },
    cartQty: 0,
    isFavorite: false,
    onAdd: () => {},
    onDec: () => {},
    onInc: () => {},
    onToggleFavorite: () => {},
    onPress: () => {},
  });
  return strings(out);
}

describe('ProductCard price identity', () => {
  it('mrpPaisa drives strike + % OFF + packSize caption + unit price', () => {
    const s = renderCard({ name: 'Amul Butter 100g', pricePaisa: 4500, mrpPaisa: 5000, packSize: '100 g' });
    expect(s).toContain('₹45');
    expect(s).toContain('₹50');
    // "{offerPct}% OFF" is an interpolation → two child nodes, one string when joined.
    expect(s.join('')).toContain('10% OFF');
    expect(s).toContain('100 g');
    expect(s).toContain('₹450/kg');
  });

  it('legacy savingsPaisa still derives the offer when MRP is absent', () => {
    const s = renderCard({ name: 'Soap', pricePaisa: 8800, savingsPaisa: 700, packSize: null });
    expect(s).toContain('₹95');
    expect(s.join('')).toContain('7% OFF');
  });

  it('no discount → no strike, no badge', () => {
    const s = renderCard({ name: 'Salt', pricePaisa: 2000, mrpPaisa: 2000, packSize: '1 kg' });
    expect(s).toContain('₹20');
    expect(s).not.toContain('0% OFF');
    expect(s.filter((x) => x === '₹20')).toHaveLength(1);
  });

  it('packSize wins over legacy weight alias', () => {
    const s = renderCard({ name: 'Milk', pricePaisa: 12500, packSize: '1 L', weight: 'stale' });
    expect(s).toContain('1 L');
    expect(s).not.toContain('stale');
  });
});

describe('ProductCard menu variant', () => {
  it('shows the description on menu rows only', () => {
    const product = { name: 'Masala Dosa', pricePaisa: 12000, description: 'Crispy rice crêpe, potato masala' };
    expect(renderCard(product, { variant: 'menu' }).join('')).toContain('Crispy rice crêpe');
    expect(renderCard(product).join('')).not.toContain('Crispy rice crêpe');
  });
});

describe('ProductTile price identity', () => {
  it('same offer story as card: strike, % OFF, pack caption, unit price', () => {
    const s = renderTile({ name: 'Amul Butter 100g', pricePaisa: 4500, mrpPaisa: 5000, packSize: '100 g' });
    expect(s).toContain('₹45');
    expect(s).toContain('₹50');
    expect(s.join('')).toContain('10% OFF');
    expect(s).toContain('100 g');
    expect(s).toContain('₹450/kg');
  });
});
