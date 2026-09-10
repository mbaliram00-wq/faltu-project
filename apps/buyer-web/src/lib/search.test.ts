// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { correctTypo, fuzzyMatch } from './search';

describe('search helpers', () => {
  it('corrects known misspellings', () => {
    expect(correctTypo('briyani')).toBe('biryani');
    expect(correctTypo('piza')).toBe('pizza');
    expect(correctTypo('chiken')).toBe('chicken');
  });
  it('returns null for unknown words', () => {
    expect(correctTypo('milk')).toBeNull();
    expect(correctTypo('xyz123')).toBeNull();
  });
  it('is case-insensitive', () => {
    expect(correctTypo('BRIYANI')).toBe('biryani');
  });
  it('fuzzyMatch is case-insensitive substring', () => {
    expect(fuzzyMatch('rice', 'Basmati Rice 5kg')).toBe(true);
    expect(fuzzyMatch('RICE', 'basmati rice')).toBe(true);
    expect(fuzzyMatch('xyz', 'rice')).toBe(false);
  });
});
