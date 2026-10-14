import { describe, expect, it } from 'vitest';
import { applyFilters, DEFAULT_FILTERS } from './applyFilters';

const items = [
  { pricePaisa: 4500, available: 2, brand: 'Amul' },
  { pricePaisa: 12500, available: 0, brand: 'Nestle' },
  { pricePaisa: 5000, available: 8, brand: 'Amul' },
];

describe('applyFilters', () => {
  it('in-stock + brand + price sort', () => {
    const out = applyFilters(items, {
      ...DEFAULT_FILTERS,
      inStockOnly: true,
      maxPricePaisa: 6000,
      brands: ['Amul'],
      sort: 'price_asc',
    });
    expect(out.map((p) => p.pricePaisa)).toEqual([4500, 5000]);
  });

  it('relevance demotes out of stock', () => {
    const out = applyFilters(items, DEFAULT_FILTERS);
    expect(out[out.length - 1].available).toBe(0);
  });
});
