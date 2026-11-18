import { describe, expect, it } from 'vitest';
import type { StoreProduct } from '@faltu/api-client';
import { matchesStockProductSearch } from './stock-search';

const product = {
  id: 'sku-123',
  name: 'Toned Milk',
  category: 'Dairy',
  brand: 'Amul',
  barcode: '8901234567890',
  packSize: '1 L',
  variantLabel: '1 L pouch',
  location: 'A-02-04',
} as StoreProduct;

describe('picker stock product search', () => {
  it('matches brand and barcode case-insensitively', () => {
    expect(matchesStockProductSearch(product, 'AMUL')).toBe(true);
    expect(matchesStockProductSearch(product, '8901234567890')).toBe(true);
  });

  it('matches pack-size variants and shelf locations', () => {
    expect(matchesStockProductSearch(product, '1 l pouch')).toBe(true);
    expect(matchesStockProductSearch(product, 'a-02-04')).toBe(true);
  });

  it('retains product-name, category and SKU search', () => {
    expect(matchesStockProductSearch(product, 'toned milk')).toBe(true);
    expect(matchesStockProductSearch(product, 'dairy')).toBe(true);
    expect(matchesStockProductSearch(product, 'SKU-123')).toBe(true);
  });

  it('treats an empty query as all products and rejects missing metadata', () => {
    expect(matchesStockProductSearch(product, '   ')).toBe(true);
    expect(matchesStockProductSearch(product, 'rice')).toBe(false);
  });
});
