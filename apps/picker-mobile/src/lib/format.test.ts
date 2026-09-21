import { describe, expect, it } from 'vitest';
import { durationMinutes, orderRef, paisa, plural, relativeAge, shortId, signedPaisa } from './format';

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
    expect(paisa(Number.NaN)).toBe('—');
  });
});

describe('signedPaisa', () => {
  it('marks the direction of a substitution delta', () => {
    expect(signedPaisa(1800)).toBe('+₹18');
    expect(signedPaisa(-1800)).toBe('-₹18');
    expect(signedPaisa(0)).toBe('no change');
  });

  it('handles absent values', () => {
    expect(signedPaisa(null)).toBe('—');
  });
});

describe('orderRef', () => {
  it('builds a short readable reference', () => {
    expect(orderRef('9872248e-c0ba-4d04-a38d-306607410f52')).toBe('#987224');
    expect(orderRef('abc')).toBe('#ABC');
    expect(orderRef(null)).toBe('#');
  });
});

describe('shortId', () => {
  it('truncates only long ids', () => {
    expect(shortId('9872248e-c0ba-4d04')).toBe('9872248e…');
    expect(shortId('abc')).toBe('abc');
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
    expect(plural(1, 'line')).toBe('1 line');
    expect(plural(0, 'line')).toBe('0 lines');
    expect(plural(3, 'line')).toBe('3 lines');
  });
});
