import { describe, expect, it } from 'vitest';
import { pricedSubtotalPaisa, completeHomeSubtotalPaisa } from './cartPricing';

const catalog = [
  { id: 'a', pricePaisa: 4500 },
  { id: 'b', pricePaisa: 13_000 },
];

describe('pricedSubtotalPaisa', () => {
  it('prices thin server lines from the catalog', () => {
    expect(pricedSubtotalPaisa([{ productId: 'a', quantity: 1 }, { productId: 'b', quantity: 2 }], catalog)).toBe(
      4500 + 2 * 13_000,
    );
  });

  it('prefers a hydrated line price over the catalog', () => {
    expect(pricedSubtotalPaisa([{ productId: 'a', quantity: 1, unitPricePaisa: 9900 }], catalog)).toBe(9900);
    expect(pricedSubtotalPaisa([{ productId: 'a', quantity: 1, pricePaisa: 3300 }], catalog)).toBe(3300);
  });

  it('falls back to 0 for unknown products / empty cart', () => {
    expect(pricedSubtotalPaisa([{ productId: 'zz', quantity: 3 }], catalog)).toBe(0);
    expect(pricedSubtotalPaisa([], catalog)).toBe(0);
    expect(pricedSubtotalPaisa(undefined, undefined)).toBe(0);
  });
});

describe('completeHomeSubtotalPaisa (display only)', () => {
  const rows = [{ id: 'a', storeId: 's', pricePaisa: 4500 }, { id: 'b', storeId: 's', pricePaisa: 13000 }];
  it('shows only a complete same-outlet estimate', () => {
    expect(completeHomeSubtotalPaisa({ storeId: 's', items: [{ productId: 'a', quantity: 2 }] }, rows)).toBe(9000);
    expect(completeHomeSubtotalPaisa({ storeId: 's', items: [{ productId: 'a', quantity: 1 }, { productId: 'missing', quantity: 1 }] }, rows)).toBeUndefined();
    expect(completeHomeSubtotalPaisa({ storeId: 'other', items: [{ productId: 'a', quantity: 1 }] }, rows)).toBeUndefined();
  });
  it('omits ambiguous customized, mismatched or invalid price estimates', () => {
    expect(completeHomeSubtotalPaisa({ storeId: 's', items: [{ productId: 'a', quantity: 1, customizations: [{}] }] }, rows)).toBeUndefined();
    expect(completeHomeSubtotalPaisa({ storeId: 's', items: [{ productId: 'a', quantity: 1, unitPricePaisa: 0 }] }, rows)).toBeUndefined();
    expect(completeHomeSubtotalPaisa({ storeId: 's', items: [{ productId: 'a', quantity: 0 }] }, rows)).toBeUndefined();
  });
});
