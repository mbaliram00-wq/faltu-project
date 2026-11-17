import { describe, expect, it } from 'vitest';
import { canMutateScannedProduct, canMutateStock } from './inventory-actions';

describe('inventory mutation readiness', () => {
  it('requires confirmed stock levels, a selected store and no read error', () => {
    expect(canMutateStock(true, true, '')).toBe(true);
    expect(canMutateStock(false, true, '')).toBe(false);
    expect(canMutateStock(true, false, '')).toBe(false);
    expect(canMutateStock(true, true, 'network error')).toBe(false);
  });

  it('requires a successful per-product lookup before scanned adjustments', () => {
    expect(canMutateScannedProduct({ available: 0 }, '')).toBe(true);
    expect(canMutateScannedProduct(null, '')).toBe(false);
    expect(canMutateScannedProduct(undefined, 'timeout')).toBe(false);
  });
});
