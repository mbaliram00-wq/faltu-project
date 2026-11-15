import { describe, expect, it } from 'vitest';
import { formatIndianNumber, formatPaisa, shortId } from './format';

describe('supplier formatting helpers', () => {
  it('formats paisa as INR without changing the integer source amount', () => {
    expect(formatPaisa(1250)).toBe('₹12.50');
    expect(formatPaisa(0)).toBe('₹0.00');
    expect(formatPaisa(-250)).toBe('₹-2.50');
  });

  it('uses Indian grouping for stock and count values', () => {
    expect(formatIndianNumber(1234567)).toBe('12,34,567');
    expect(formatIndianNumber(0)).toBe('0');
  });

  it('renders non-finite values as a missing-value marker', () => {
    expect(formatPaisa(Number.NaN)).toBe('—');
    expect(formatIndianNumber(Number.POSITIVE_INFINITY)).toBe('—');
  });

  it('shortens identifiers without inventing padding', () => {
    expect(shortId('12345678-90ab-cdef')).toBe('12345678');
    expect(shortId('short')).toBe('short');
  });
});
