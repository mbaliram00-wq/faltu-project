/**
 * cartControls — visibility rules for the cart action row.
 * Clear must never appear on an empty cart (nothing to clear).
 */
import { describe, expect, it } from 'vitest';
import { currentWithdrawal, showCartClear } from './cartControls';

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

describe('currentWithdrawal', () => {
  const withdrawal = { userId: 'buyer', storeId: 'kitchen', productId: 'dish' };
  const cart = { userId: 'buyer', storeId: 'kitchen', items: [
    { productId: 'dish', quantity: 1 }, { productId: 'side', quantity: 1 },
  ] };

  it('keeps the withdrawn dish blocked when another quantity changes', () => {
    const items = [cart.items[0], { productId: 'side', quantity: 2 }];
    expect(currentWithdrawal({ ...cart, items }, withdrawal)).toBe(withdrawal);
  });

  it('clears on removal, buyer or store change, or a successful recheck', () => {
    expect(currentWithdrawal({ ...cart, items: [cart.items[1]] }, withdrawal)).toBeUndefined();
    expect(currentWithdrawal({ ...cart, userId: 'next' }, withdrawal)).toBeUndefined();
    expect(currentWithdrawal({ ...cart, storeId: 'other' }, withdrawal)).toBeUndefined();
    expect(currentWithdrawal(cart)).toBeUndefined();
  });
});
