import { describe, expect, it } from 'vitest';
import { customizationExtraPaisa, formatCustomizations } from './cartLineDisplay';

describe('cart line display helpers', () => {
  it('sums integer paisa add-ons and ignores missing/invalid values', () => {
    expect(customizationExtraPaisa(undefined)).toBe(0);
    expect(customizationExtraPaisa([
      { name: 'Size', value: 'Large', pricePaisa: 3000 },
      { name: 'Extra cheese', value: 'Yes', pricePaisa: 1500 },
      { name: 'Free', value: 'Yes', pricePaisa: 0 },
      { name: 'Bad', value: 'x', pricePaisa: Number.NaN },
    ])).toBe(4500);
  });

  it('formats add-ons with price and keeps unpriced labels readable', () => {
    expect(formatCustomizations(null)).toBe('');
    expect(formatCustomizations([
      { name: 'Size', value: 'Large', pricePaisa: 3000 },
      { name: 'Spice', value: 'Medium' },
      { value: 'Less oil' },
    ])).toBe('Size: Large +₹30, Spice: Medium, Less oil');
  });
});
