import { describe, expect, it } from 'vitest';
import { normalizeCustomizations, formatCustomization, customizationCount } from './customizations';

describe('normalizeCustomizations', () => {
  it('keeps well-formed rows', () => {
    expect(normalizeCustomizations([{ name: 'Size', value: 'Large' }])).toEqual([
      { name: 'Size', value: 'Large' },
    ]);
  });

  it('preserves pricePaisa when present', () => {
    expect(normalizeCustomizations([{ name: 'Extra cheese', value: 'yes', pricePaisa: 3000 }])).toEqual([
      { name: 'Extra cheese', value: 'yes', pricePaisa: 3000 },
    ]);
  });

  it('drops malformed rows instead of throwing', () => {
    expect(
      normalizeCustomizations([{ name: 'Size' }, { value: 'x' }, null, 'nope', 42, { name: '', value: '' }]),
    ).toEqual([]);
  });

  it('returns [] for non-arrays (null / undefined / object)', () => {
    expect(normalizeCustomizations(null)).toEqual([]);
    expect(normalizeCustomizations(undefined)).toEqual([]);
    expect(normalizeCustomizations({ name: 'Size', value: 'Large' })).toEqual([]);
  });

  it('drops a non-numeric price rather than coercing', () => {
    expect(normalizeCustomizations([{ name: 'Size', value: 'Large', pricePaisa: '3000' }])).toEqual([
      { name: 'Size', value: 'Large' },
    ]);
  });
});

describe('formatCustomization', () => {
  it('joins name and value', () => {
    expect(formatCustomization({ name: 'Size', value: 'Large' })).toBe('Size: Large');
  });

  it('collapses redundant name/value', () => {
    expect(formatCustomization({ name: 'Extra cheese', value: 'Extra cheese' })).toBe('Extra cheese');
  });
});

describe('customizationCount', () => {
  it('sums across items', () => {
    expect(
      customizationCount([
        { customizations: [{ name: 'Size', value: 'Large' }] },
        { customizations: [{ name: 'Crust', value: 'Thin' }, { name: 'Cheese', value: 'Extra' }] },
        {},
      ]),
    ).toBe(3);
  });

  it('is zero for undefined or malformed', () => {
    expect(customizationCount(undefined)).toBe(0);
    expect(customizationCount([{ customizations: null }, { customizations: 'x' }])).toBe(0);
  });
});
