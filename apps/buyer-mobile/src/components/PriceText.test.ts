// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { formatPaisa } from './PriceText';

describe('formatPaisa integer paisa formatting', () => {
  it('formats zero', () => {
    expect(formatPaisa(0)).toBe('₹0');
  });
  it('formats whole rupees', () => {
    expect(formatPaisa(10000)).toBe('₹100');
  });
  it('formats paise', () => {
    expect(formatPaisa(12345)).toBe('₹123.45');
  });
  it('formats large values with Indian grouping', () => {
    expect(formatPaisa(10000000)).toBe('₹1,00,000');
  });
  it('formats negatives', () => {
    expect(formatPaisa(-500)).toBe('-₹5');
  });
  it('rounds fractional paisa input', () => {
    expect(formatPaisa(100.6)).toBe('₹1.01');
  });
  it('rejects non-finite input', () => {
    expect(formatPaisa(Number.NaN)).toBe('₹0');
    expect(formatPaisa(Number.POSITIVE_INFINITY)).toBe('₹0');
  });
  it('pads single-digit paise', () => {
    expect(formatPaisa(105)).toBe('₹1.05');
  });
});
