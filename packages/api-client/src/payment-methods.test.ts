import { describe, expect, it } from 'vitest';
import { isYoupiSandboxAvailable } from './index.js';

describe('YouPI capability discovery', () => {
  it('accepts only an explicitly enabled YouPI sandbox', () => {
    expect(isYoupiSandboxAvailable({
      cod: true, upi: { available: true, provider: 'youpi', mode: 'sandbox' },
    })).toBe(true);
  });

  it.each([
    undefined, null, {}, { cod: true },
    { cod: true, upi: { available: false, provider: 'youpi', mode: 'sandbox' } },
    { cod: true, upi: { available: 'true', provider: 'youpi', mode: 'sandbox' } },
    { cod: true, upi: { available: true, provider: 'razorpay', mode: 'sandbox' } },
    { cod: true, upi: { available: true, provider: 'youpi', mode: 'production' } },
    { cod: false, upi: { available: true, provider: 'youpi', mode: 'sandbox' } },
  ])('fails closed on unavailable or invalid capability: %j', (value) => {
    expect(isYoupiSandboxAvailable(value)).toBe(false);
  });
});
