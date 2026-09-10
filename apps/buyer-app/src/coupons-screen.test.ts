import { describe, it, expect } from 'vitest';
import { applyCoupon } from './coupons-screen.js';

const NOW = '2026-09-05T10:00:00Z';

describe('coupons screen', () => {
  it('applies a fixed coupon and returns paisa discount', () => {
    const r = applyCoupon({ code: 'WELCOME100', orderTotalPaisa: 200 }, NOW);
    expect(r.ok).toBe(true);
    expect(r.discountPaisa).toBe(100);
    expect(r.errorText).toBe('');
  });

  it('rejects an empty code', () => {
    const r = applyCoupon({ code: '', orderTotalPaisa: 500 }, NOW);
    expect(r.ok).toBe(false);
    expect(r.errorText).toBe('Enter a coupon code');
  });

  it('rejects an unknown code', () => {
    const r = applyCoupon({ code: 'FAKE', orderTotalPaisa: 500 }, NOW);
    expect(r.ok).toBe(false);
    expect(r.errorText).toMatch(/invalid/i);
  });

  it('rejects when order total is below minimum', () => {
    const r = applyCoupon({ code: 'FLAT50', orderTotalPaisa: 100 }, NOW);
    expect(r.ok).toBe(false);
    expect(r.errorText).toMatch(/minimum/i);
  });

  it('rejects an expired coupon', () => {
    const r = applyCoupon({ code: 'WELCOME100', orderTotalPaisa: 500 }, '2027-01-01T00:00:00Z');
    expect(r.ok).toBe(false);
    expect(r.errorText).toMatch(/expired/i);
  });

  it('calculates a percentage discount for SAVE10PCT', () => {
    const r = applyCoupon({ code: 'SAVE10PCT', orderTotalPaisa: 1000 }, NOW);
    expect(r.ok).toBe(true);
    expect(r.discountPaisa).toBe(100);
  });

  it('statusText always carries a live-region-ready string', () => {
    const r = applyCoupon({ code: 'FLAT50', orderTotalPaisa: 500 }, NOW);
    expect(typeof r.statusText).toBe('string');
    expect(r.statusText.length).toBeGreaterThan(0);
  });
});
