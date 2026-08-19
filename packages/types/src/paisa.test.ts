import { describe, it, expect } from 'vitest';
import { fromRupees, toRupees, format } from './paisa.js';

describe('paisa money helpers', () => {
  it('converts rupees to integer paisa (rounded)', () => {
    expect(fromRupees(1)).toBe(100);
    expect(fromRupees(0.5)).toBe(50);
    expect(fromRupees(10.999)).toBe(1100);
    expect(fromRupees(0.004)).toBe(0);
    expect(Number.isInteger(fromRupees(3.14))).toBe(true);
  });

  it('converts paisa back to rupees', () => {
    expect(toRupees(100)).toBe(1);
    expect(toRupees(12345)).toBe(123.45);
  });

  it('formats with a ₹ prefix and two decimals', () => {
    expect(format(12345)).toBe('₹123.45');
    expect(format(0)).toBe('₹0.00');
    expect(format(-50)).toBe('₹-0.50');
  });
});