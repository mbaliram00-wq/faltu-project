import { describe, expect, it } from 'vitest';
import type { InventoryLevel } from '@faltu/api-client';
import { confirmedAvailableForProduct, confirmedReservedForProduct, hasConfirmedInventoryShortage, summarizeInventoryStock } from './inventory-exception';

const inventory: InventoryLevel[] = [
  { storeId: 'store-1', productId: 'milk', available: 0, reserved: 0 },
  { storeId: 'store-1', productId: 'rice', available: 8, reserved: 0 },
];

describe('confirmed inventory quantities', () => {
  it('keeps unavailable inventory unknown', () => {
    expect(confirmedAvailableForProduct(false, 'milk', inventory)).toBeNull();
    expect(confirmedAvailableForProduct(false, 'missing', [])).toBeNull();
  });

  it('treats a missing row as zero only after a successful complete read', () => {
    expect(confirmedAvailableForProduct(true, 'missing', [])).toBe(0);
  });

  it('returns explicit finite numeric quantities', () => {
    expect(confirmedAvailableForProduct(true, 'milk', inventory)).toBe(0);
    expect(confirmedAvailableForProduct(true, 'rice', inventory)).toBe(8);
  });

  it('keeps null, strings and non-finite values unknown instead of coercing them to zero', () => {
    const invalid = [
      { storeId: 'store-1', productId: 'null-stock', available: null, reserved: 0 },
      { storeId: 'store-1', productId: 'string-stock', available: '0', reserved: 0 },
      { storeId: 'store-1', productId: 'nan-stock', available: Number.NaN, reserved: 0 },
      { storeId: 'store-1', productId: 'infinite-stock', available: Number.POSITIVE_INFINITY, reserved: 0 },
    ] as unknown as InventoryLevel[];

    for (const productId of ['null-stock', 'string-stock', 'nan-stock', 'infinite-stock']) {
      expect(confirmedAvailableForProduct(true, productId, invalid)).toBeNull();
    }
  });
  it('keeps malformed or unavailable reserved quantities unknown', () => {
    expect(confirmedReservedForProduct(false, 'milk', inventory)).toBeNull();
    expect(confirmedReservedForProduct(true, 'missing', [])).toBe(0);
    expect(confirmedReservedForProduct(true, 'milk', inventory)).toBe(0);
    const invalid = [
      { storeId: 'store-1', productId: 'bad-reserved', available: 4, reserved: null },
    ] as unknown as InventoryLevel[];
    expect(confirmedReservedForProduct(true, 'bad-reserved', invalid)).toBeNull();
  });
});

  it('does not count malformed quantities as low or out of stock in dashboard summaries', () => {
    const rows = [
      { storeId: 'store-1', productId: 'out', available: 0, reserved: 0 },
      { storeId: 'store-1', productId: 'low', available: 2, reserved: 0 },
      { storeId: 'store-1', productId: 'healthy', available: 20, reserved: 0 },
      { storeId: 'store-1', productId: 'null', available: null, reserved: 0 },
      { storeId: 'store-1', productId: 'string', available: '0', reserved: 0 },
      { storeId: 'store-1', productId: 'nan', available: Number.NaN, reserved: 0 },
    ] as unknown as InventoryLevel[];

    expect(summarizeInventoryStock(true, rows, 5)).toEqual({
      known: true,
      lowCount: 1,
      outCount: 1,
      unknownCount: 3,
    });
    expect(summarizeInventoryStock(false, rows, 5)).toEqual({
      known: false,
      lowCount: 0,
      outCount: 0,
      unknownCount: 0,
    });
  });

describe('confirmed inventory exceptions', () => {
  it('does not turn an unavailable inventory read into a shortage', () => {
    expect(hasConfirmedInventoryShortage(false, [{ productId: 'milk' }], inventory)).toBe(false);
    expect(hasConfirmedInventoryShortage(false, [{ productId: 'missing' }], [])).toBe(false);
  });

  it('treats a missing row as zero only after a successful inventory read', () => {
    expect(hasConfirmedInventoryShortage(true, [{ productId: 'missing' }], [])).toBe(true);
  });

  it('detects explicit zero stock and ignores positive stock', () => {
    expect(hasConfirmedInventoryShortage(true, [{ productId: 'milk' }], inventory)).toBe(true);
    expect(hasConfirmedInventoryShortage(true, [{ productId: 'rice' }], inventory)).toBe(false);
  });

  it('does not classify a substituted order line as an original-SKU shortage', () => {
    expect(hasConfirmedInventoryShortage(true, [{ productId: 'milk', substituteOfProductId: 'original' }], inventory)).toBe(false);
  });

  it('does not infer a shortage from malformed numeric stock data', () => {
    const invalid = [
      { storeId: 'store-1', productId: 'milk', available: null, reserved: 0 },
    ] as unknown as InventoryLevel[];
    expect(hasConfirmedInventoryShortage(true, [{ productId: 'milk' }], invalid)).toBe(false);
  });
});
