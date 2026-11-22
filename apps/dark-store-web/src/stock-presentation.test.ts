import { describe, expect, it } from 'vitest';
import { presentStockLevel } from './stock-presentation';

describe('presentStockLevel', () => {
  it('never maps a failed inventory read to a zero-stockout', () => {
    expect(presentStockLevel(undefined, false, 5)).toEqual({
      state: 'unavailable',
      available: null,
      reserved: null,
      consumed: null,
      onHand: null,
      tone: 'warning',
      label: 'stock levels unavailable',
    });
  });

  it('treats a missing level as zero only after a successful inventory read', () => {
    const result = presentStockLevel(undefined, true, 5);
    expect(result).toMatchObject({
      state: 'ready',
      available: 0,
      reserved: 0,
      consumed: 0,
      onHand: 0,
      tone: 'error',
      label: 'out of stock',
    });
  });

  it('uses the screen threshold without claiming it is a server rule', () => {
    expect(presentStockLevel({ available: 5, reserved: 2, consumed: 9 }, true, 5)).toMatchObject({
      state: 'ready',
      onHand: 7,
      available: 5,
      tone: 'warning',
      label: 'low stock',
    });
    expect(presentStockLevel({ available: 6, reserved: 2, consumed: 9 }, true, 5)).toMatchObject({
      state: 'ready',
      onHand: 8,
      tone: 'success',
      label: 'in stock',
    });
  });
});
