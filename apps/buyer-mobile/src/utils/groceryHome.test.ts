import { describe, expect, it } from 'vitest';
import type { PromoCode, StoreProduct } from '@faltu/api-client';
import { buyAgainProducts, valueShelf, popularShelf, promoHeroCopy, promoChipTitle, showContextualChips } from './groceryHome';

const p = (id: string, pricePaisa: number): StoreProduct =>
  ({ id, name: `P${id}`, pricePaisa }) as StoreProduct;

const order = (...ids: string[]) => ({
  items: ids.map((productId) => ({ productId, quantity: 1 })),
});

describe('buyAgainProducts', () => {
  it('is empty with no history', () => {
    expect(buyAgainProducts([p('a', 100)], [])).toEqual([]);
  });

  it('keeps only products still in the catalog', () => {
    const products = [p('a', 100), p('b', 200)];
    const orders = [order('a', 'gone')];
    expect(buyAgainProducts(products, orders).map((x) => x.id)).toEqual(['a']);
  });

  it('reads newest order first and de-duplicates repeats', () => {
    const products = [p('a', 100), p('b', 200), p('c', 300)];
    const orders = [order('b', 'a'), order('a', 'c')];
    expect(buyAgainProducts(products, orders).map((x) => x.id)).toEqual(['b', 'a', 'c']);
  });

  it('honours the limit', () => {
    const products = ['1', '2', '3', '4'].map((n) => p(n, 100));
    const orders = [order('1', '2', '3', '4')];
    expect(buyAgainProducts(products, orders, 2)).toHaveLength(2);
  });

  it('survives an order with no items', () => {
    expect(buyAgainProducts([p('a', 100)], [{ items: undefined }])).toEqual([]);
  });

  it('drops out-of-stock products (a reorder add would 409)', () => {
    const oos = { ...p('a', 100), available: 0 };
    const products = [oos, p('b', 200)];
    expect(buyAgainProducts(products, [order('a', 'b')]).map((x) => x.id)).toEqual(['b']);
  });

  it('keeps products whose stock is unknown', () => {
    const unknown = { ...p('a', 100), available: null } as StoreProduct;
    expect(buyAgainProducts([unknown], [order('a')]).map((x) => x.id)).toEqual(['a']);
  });
});

describe('valueShelf', () => {
  it('drops the rail when it would just repeat the whole catalog', () => {
    const products = [p('a', 100), p('b', 200), p('c', 300)];
    expect(valueShelf(products)).toEqual([]);
  });

  it('drops the rail when too few products qualify', () => {
    const products = [p('a', 100), p('b', 90000), p('c', 90000)];
    expect(valueShelf(products)).toEqual([]);
  });

  it('keeps the rail when it narrows to at least the minimum', () => {
    const products = [p('a', 100), p('b', 200), p('c', 300), p('d', 90000)];
    expect(valueShelf(products).map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });

  it('treats a missing price as not under the cap', () => {
    const products = [
      p('a', 100),
      p('b', 200),
      p('c', 300),
      ({ id: 'd', name: 'D' } as StoreProduct),
      p('e', 90000),
    ];
    expect(valueShelf(products).map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });

  it('respects a custom cap', () => {
    const products = [p('a', 100), p('b', 200), p('c', 300), p('d', 400), p('e', 90000)];
    expect(valueShelf(products, 350).map((x) => x.id)).toEqual(['a', 'b', 'c']);
    expect(valueShelf(products, 50)).toEqual([]);
  });
});

describe('popularShelf', () => {
  it('keeps the server ranking order', () => {
    const products = [p('a', 100), p('b', 200), p('c', 300)];
    expect(popularShelf(products, ['c', 'a', 'b']).map((x) => x.id)).toEqual(['c', 'a', 'b']);
  });

  it('drops ranked products that are not in the current view', () => {
    const products = [p('a', 100), p('b', 200)];
    expect(popularShelf(products, ['ghost', 'a', 'b']).map((x) => x.id)).toEqual(['a', 'b']);
  });

  it('prefers products Buy Again does not already show', () => {
    const products = [p('a', 100), p('b', 200), p('c', 300)];
    const buyAgain = [products[0]];
    expect(popularShelf(products, ['a', 'b', 'c'], buyAgain).map((x) => x.id)).toEqual(['b', 'c']);
  });

  it('falls back to the full ranking when filtering would leave a stub', () => {
    // Buy Again owns 2 of the 3 most-bought products: a one-tile rail is not
    // worth rendering, so the section shows the whole ranking instead.
    const products = [p('a', 100), p('b', 200), p('c', 300)];
    const buyAgain = [products[0], products[1]];
    expect(popularShelf(products, ['a', 'b', 'c'], buyAgain).map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });

  it('shows nothing when there is genuinely nothing to rank', () => {
    expect(popularShelf([p('a', 100)], [])).toEqual([]);
    expect(popularShelf([], ['a', 'b'])).toEqual([]);
  });

  it('never hides the rail just because Buy Again owns the whole ranking', () => {
    const products = [p('a', 100), p('b', 200)];
    expect(popularShelf(products, ['a', 'b'], products).map((x) => x.id)).toEqual(['a', 'b']);
  });

  it('skips ranked ids that appear twice', () => {
    const products = [p('a', 100), p('b', 200)];
    expect(popularShelf(products, ['a', 'a', 'b']).map((x) => x.id)).toEqual(['a', 'b']);
  });

  it('drops out-of-stock products (the ADD tap would 409)', () => {
    const products = [{ ...p('a', 100), available: 0 }, p('b', 200), p('c', 300)];
    expect(popularShelf(products, ['a', 'b', 'c']).map((x) => x.id)).toEqual(['b', 'c']);
  });

  it('keeps products whose stock is unknown', () => {
    const products = [{ ...p('a', 100), available: null } as StoreProduct, p('b', 200)];
    expect(popularShelf(products, ['a', 'b']).map((x) => x.id)).toEqual(['a', 'b']);
  });

  it('honours the limit', () => {
    const products = ['1', '2', '3'].map((n) => p(n, 100));
    expect(popularShelf(products, ['1', '2', '3'], [], 2)).toHaveLength(2);
  });
});

describe('promoHeroCopy', () => {
  const promo = (over: Partial<PromoCode>): PromoCode =>
    ({ code: 'FRESH50', description: '', kind: 'fixed_discount', discountPaisa: 5000, minSubtotalPaisa: 0, enabled: true, ...over } as PromoCode);

  it('quotes the description and the code for a fixed discount', () => {
    expect(promoHeroCopy(promo({ description: '₹50 off your first order' }))).toEqual({
      title: '₹50 off your first order',
      subtitle: '₹50 off · Code FRESH50',
    });
  });

  it('renders a percent discount when there is no description', () => {
    expect(promoHeroCopy(promo({ discountPercent: 10, discountPaisa: 0 }))).toEqual({
      title: '10% off with FRESH50',
      subtitle: 'Apply FRESH50 at checkout',
    });
  });

  it('claims no discount for free_delivery with a description', () => {
    const copy = promoHeroCopy(
      promo({ kind: 'free_delivery', discountPaisa: 0, description: 'Free delivery over ₹199' }),
    );
    expect(copy?.title).toBe('Free delivery over ₹199');
    expect(copy?.subtitle).toBe('Code FRESH50');
  });

  it('formats paisa without inventing fractions', () => {
    expect(promoHeroCopy(promo({ discountPaisa: 4990 }))?.title).toBe('₹49.90 off with FRESH50');
  });

  it('refuses disabled, empty and missing codes', () => {
    expect(promoHeroCopy(promo({ enabled: false }))).toBeNull();
    expect(promoHeroCopy(promo({ code: '', description: '', discountPaisa: 0 }))).toBeNull();
    expect(promoHeroCopy(null)).toBeNull();
    expect(promoHeroCopy(undefined)).toBeNull();
  });
});

describe('promoChipTitle', () => {
  const promo = (over: Partial<PromoCode>): PromoCode =>
    ({ code: 'FREEDEL', description: '', kind: 'free_delivery', discountPaisa: 0, minSubtotalPaisa: 0, enabled: true, ...over } as PromoCode);

  // A chip is a code the shopper enters at checkout — it must never read
  // as a benefit already applied to the cart.
  it('leads with the code and keeps the condition verbatim', () => {
    expect(promoChipTitle(promo({ description: 'Free delivery on any order' })))
      .toBe('FREEDEL · Free delivery on any order');
    expect(promoChipTitle(promo({ code: 'SAVE50', kind: 'fixed_discount', discountPaisa: 5000, description: '₹50 off when cart ≥ ₹100' })))
      .toBe('SAVE50 · ₹50 off when cart ≥ ₹100');
  });

  it('falls back to the bare code when the record has no description', () => {
    expect(promoChipTitle(promo({ description: '  ' }))).toBe('FREEDEL');
  });

  it('returns empty for a missing code, not a broken chip', () => {
    expect(promoChipTitle(null)).toBe('');
    expect(promoChipTitle(undefined)).toBe('');
  });
});

describe('showContextualChips', () => {
  it('is food-only — grocery has no meal slot', () => {
    expect(showContextualChips('food')).toBe(true);
    expect(showContextualChips('grocery')).toBe(false);
  });
});
