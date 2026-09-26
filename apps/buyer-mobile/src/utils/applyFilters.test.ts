import { describe, expect, it } from 'vitest';
import { applyFilters, DEFAULT_FILTERS } from './applyFilters';

const items = [
  { pricePaisa: 4500, veg: true, available: 2, rating: 4.2, brand: 'Amul', savingsPaisa: 500 },
  { pricePaisa: 12500, veg: false, available: 0, rating: 3.1, brand: 'Nestle', savingsPaisa: 0 },
  { pricePaisa: 5000, veg: true, available: 8, rating: 4.8, brand: 'Amul', savingsPaisa: 2000 },
];

describe('applyFilters', () => {
  it('veg + in-stock + sort discount', () => {
    const out = applyFilters(items, { ...DEFAULT_FILTERS, vegOnly: true, inStockOnly: true, sort: 'discount' });
    expect(out.map((p) => p.brand)).toEqual(['Amul', 'Amul']);
    expect(out[0].savingsPaisa).toBe(2000);
  });

  it('relevance demotes out of stock', () => {
    const out = applyFilters(items, DEFAULT_FILTERS);
    expect(out[out.length - 1].available).toBe(0);
  });
});
