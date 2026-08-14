import { describe, it, expect } from 'vitest';
import { KYC_STEPS, kycProgress } from './kyc-steps.js';

describe('S2.18 — rider KYC stepper', () => {
  it('has the prescribed step order', () => {
    expect(KYC_STEPS.map((s) => s.id)).toEqual(['id-proof', 'address-proof', 'bank-details', 'training']);
  });

  it('computes progress at each step', () => {
    expect(kycProgress(0).pct).toBe(25);
    expect(kycProgress(3).pct).toBe(100);
  });

  it('names the next step', () => {
    const p = kycProgress(1);
    expect(p.nextStep).toBe('bank-details');
  });

  it('reports complete after the last step', () => {
    const p = kycProgress(3);
    expect(p.nextStep).toBeNull();
    expect(p.complete).toBe(true);
  });

  it('rejects an out-of-range index', () => {
    expect(() => kycProgress(4)).toThrow(/step/);
  });
});
