import { describe, expect, it } from 'vitest';
import { isVegItem, vegFlag, vegMark } from './veg';

describe('veg helpers', () => {
  it('explicit flag wins', () => {
    expect(vegFlag({ veg: true })).toBe(true);
    expect(vegFlag({ veg: 'true' })).toBe(true);
    expect(vegFlag({ veg: false })).toBe(false);
    expect(vegFlag({ veg: undefined })).toBeNull();
  });

  it('non-veg keyword excludes from veg filter and marks red', () => {
    expect(isVegItem({ name: 'Chicken Burger' })).toBe(false);
    expect(vegMark({ name: 'Egg Roll' })).toBe(false);
    expect(isVegItem({ name: 'Thick Shake', description: 'with prawn bits' })).toBe(false);
  });

  it('no non-veg signal passes the filter but draws no mark', () => {
    expect(isVegItem({ name: 'Cheese Burger' })).toBe(true);
    expect(vegMark({ name: 'Cheese Burger' })).toBeNull();
  });
});
