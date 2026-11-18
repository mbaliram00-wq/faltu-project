import { describe, expect, it } from 'vitest';
import { presentPickerStockLevel } from './stock-presentation';

describe('picker stock presentation', () => {
  it('keeps an unread or failed stock endpoint unknown, not out of stock', () => {
    expect(presentPickerStockLevel(false, 0)).toEqual({
      known: false,
      available: null,
      band: null,
    });
  });

  it('treats a confirmed missing/zero level as out of stock', () => {
    expect(presentPickerStockLevel(true, 0)).toEqual({
      known: true,
      available: 0,
      band: 'OUT',
    });
  });

  it('uses the configured low-stock threshold and leaves healthy stock clear', () => {
    expect(presentPickerStockLevel(true, 5).band).toBe('LOW');
    expect(presentPickerStockLevel(true, 6).band).toBe('OK');
    expect(presentPickerStockLevel(true, -4).available).toBe(0);
  });
});
