/**
 * cartControls — visibility rules for the cart action row.
 * Clear must never appear on an empty cart (nothing to clear).
 */
import { describe, expect, it } from 'vitest';
import { showCartClear } from './cartControls';

describe('showCartClear', () => {
  it('hides Clear for an empty cart (regression: "Clear" showed with nothing to clear)', () => {
    expect(showCartClear(0)).toBe(false);
  });

  it('keeps Clear for a populated cart', () => {
    expect(showCartClear(1)).toBe(true);
    expect(showCartClear(5)).toBe(true);
  });

  it('rejects negative counts defensively', () => {
    expect(showCartClear(-1)).toBe(false);
  });
});
