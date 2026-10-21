import { describe, it, expect } from 'vitest';
import { assertLivePspInProduction } from './psp-env.js';

describe('assertLivePspInProduction', () => {
  it('throws when production boots without a live PSP', () => {
    expect(() => assertLivePspInProduction(false, 'production')).toThrow(/RAZORPAY_KEY_ID/);
  });

  it('allows mock PSP in non-production environments', () => {
    expect(() => assertLivePspInProduction(false, 'development')).not.toThrow();
    expect(() => assertLivePspInProduction(false, 'test')).not.toThrow();
    expect(() => assertLivePspInProduction(false, undefined)).not.toThrow();
  });

  it('allows production with a configured PSP', () => {
    expect(() => assertLivePspInProduction(true, 'production')).not.toThrow();
  });
});
