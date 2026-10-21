import { describe, expect, it } from 'vitest';
import { isValidIdentifier, SWIGGY_AUTH, SWIGGY_DOCUMENTS, SWIGGY_STEPS } from './auth-copy.js';

describe('isValidIdentifier', () => {
  it('accepts a 10-digit number with or without +91', () => {
    expect(isValidIdentifier('9876543210')).toBe(true);
    expect(isValidIdentifier('+919876543210')).toBe(true);
    expect(isValidIdentifier('98765 43210')).toBe(true);
  });

  it('rejects short, long and non-numeric input', () => {
    expect(isValidIdentifier('98765')).toBe(false);
    expect(isValidIdentifier('9876543210123456')).toBe(false);
    expect(isValidIdentifier('call-me')).toBe(false);
    expect(isValidIdentifier('')).toBe(false);
  });
});

describe('Swiggy auth tokens', () => {
  it('keeps the measured Swiggy values', () => {
    // Measured off partner.swiggy.com/food/#!/login (2026-10-21).
    expect(SWIGGY_AUTH.card).toBe('#ffffff');
    expect(SWIGGY_AUTH.heading).toBe('#2a3a50');
    expect(SWIGGY_AUTH.radiusCard).toBe(20);
    expect(SWIGGY_AUTH.radiusInput).toBe(16);
    expect(SWIGGY_AUTH.radiusCta).toBe(5);
    expect(SWIGGY_AUTH.inputHeight).toBe(56);
    expect(SWIGGY_AUTH.ctaHeight).toBe(46);
    expect(SWIGGY_AUTH.cta).toBe('#e8541f');
  });
});

describe('onboarding copy', () => {
  it('lists three steps and the documents to keep handy', () => {
    expect(SWIGGY_STEPS).toHaveLength(3);
    expect(SWIGGY_STEPS[0]?.step).toBe('STEP 1');
    expect(SWIGGY_DOCUMENTS).toContain('FSSAI License copy');
    expect(SWIGGY_DOCUMENTS).toContain('PAN card copy');
  });
});
