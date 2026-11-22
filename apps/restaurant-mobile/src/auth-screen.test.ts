import { describe, expect, it } from 'vitest';
import { isValidIdentifier, PARTNER_AUTH, PARTNER_DOCUMENTS, PARTNER_STEPS } from './auth-copy.js';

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

describe('Faltu Partner auth tokens', () => {
  it('keeps the phone-first form dimensions and Faltu brand colour', () => {
    // Keep the familiar form geometry, but make its accent Faltu-owned.
    expect(PARTNER_AUTH.card).toBe('#ffffff');
    expect(PARTNER_AUTH.heading).toBe('#2a3a50');
    expect(PARTNER_AUTH.radiusCard).toBe(20);
    expect(PARTNER_AUTH.radiusInput).toBe(16);
    expect(PARTNER_AUTH.radiusCta).toBe(5);
    expect(PARTNER_AUTH.inputHeight).toBe(56);
    expect(PARTNER_AUTH.ctaHeight).toBe(46);
    expect(PARTNER_AUTH.cta).toBe('#0f766e');
  });
});

describe('onboarding copy', () => {
  it('lists three steps and the documents to keep handy', () => {
    expect(PARTNER_STEPS).toHaveLength(3);
    expect(PARTNER_STEPS[0]?.step).toBe('STEP 1');
    expect(PARTNER_DOCUMENTS).toContain('FSSAI License copy');
    expect(PARTNER_DOCUMENTS).toContain('PAN card copy');
  });
});
