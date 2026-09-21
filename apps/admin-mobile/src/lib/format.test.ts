import { describe, expect, it } from 'vitest';
import { durationMinutes, paisa, plural, relativeAge, shortId } from './format';

describe('paisa', () => {
  it('formats integer paisa as rupees with Indian grouping', () => {
    expect(paisa(4500)).toBe('₹45');
    expect(paisa(12550)).toBe('₹125.50');
    expect(paisa(100000000)).toBe('₹10,00,000');
  });

  it('handles zero, negatives and absent values', () => {
    expect(paisa(0)).toBe('₹0');
    expect(paisa(-4500)).toBe('-₹45');
    expect(paisa(null)).toBe('—');
    expect(paisa(undefined)).toBe('—');
    expect(paisa(Number.NaN)).toBe('—');
  });
});

describe('shortId', () => {
  it('truncates long ids and keeps short ones intact', () => {
    expect(shortId('9872248e-c0ba-4d04-a38d-306607410f52')).toBe('9872248e…');
    expect(shortId('abc')).toBe('abc');
    expect(shortId(null)).toBe('');
  });
});

describe('relativeAge', () => {
  it('scales from seconds to days', () => {
    expect(relativeAge(12_000)).toBe('12s');
    expect(relativeAge(4 * 60_000)).toBe('4m');
    expect(relativeAge(130 * 60_000)).toBe('2h 10m');
    expect(relativeAge(3 * 24 * 60 * 60_000)).toBe('3d');
  });

  it('clamps clock skew and handles absent values', () => {
    expect(relativeAge(-5000)).toBe('0s');
    expect(relativeAge(null)).toBe('—');
  });
});

describe('durationMinutes', () => {
  it('renders minutes and hours', () => {
    expect(durationMinutes(48)).toBe('48m');
    expect(durationMinutes(72)).toBe('1h 12m');
  });
});

describe('plural', () => {
  it('singularises one', () => {
    expect(plural(1, 'incident')).toBe('1 incident');
    expect(plural(0, 'incident')).toBe('0 incidents');
    expect(plural(3, 'incident')).toBe('3 incidents');
  });
});
