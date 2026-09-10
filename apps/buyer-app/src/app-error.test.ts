import { describe, it, expect } from 'vitest';
import { appErrorView } from './app-error.js';

describe('app error view', () => {
  it('maps known codes to severity + copy', () => {
    const v = appErrorView({ code: 'PAYMENT_DECLINED' });
    expect(v.severity).toBe('error');
    expect(v.title).toMatch(/declined/i);
    expect(v.cta).toBe('Try another method');
  });

  it('falls back to the INTERNAL bucket for unknown codes', () => {
    const v = appErrorView({ code: 'WAT_NEW' });
    expect(v.severity).toBe('error');
    expect(v.title).toMatch(/something went wrong/i);
  });

  it('honors retryable=false by switching CTA to "Go back"', () => {
    const v = appErrorView({ code: 'INVENTORY_OUT_OF_STOCK', retryable: false });
    expect(v.cta).toBe('Go back');
  });

  it('preserves the backend message in the body when provided', () => {
    const v = appErrorView({ code: 'RATE_LIMITED', message: 'Try again in 30 seconds' });
    expect(v.body).toBe('Try again in 30 seconds');
  });
});
