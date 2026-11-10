import { describe, expect, it } from 'vitest';
import { checkoutResumeParams } from './authContinuation';

describe('checkout auth continuation', () => {
  it('does not create a redirect for ordinary sign-in entry points', () => {
    expect(checkoutResumeParams(undefined)).toBeNull();
    expect(checkoutResumeParams({})).toBeNull();
    expect(checkoutResumeParams({ returnTo: 'orders' })).toBeNull();
    expect(checkoutResumeParams({ returnTo: 'profile' })).toBeNull();
  });

  it('resumes checkout and preserves a normalized promo code', () => {
    expect(checkoutResumeParams({ returnTo: 'checkout', promoCode: ' SAVE20 ' })).toEqual({
      promoCode: 'SAVE20',
    });
  });

  it('resumes checkout without inventing an optional promo code', () => {
    expect(checkoutResumeParams({ returnTo: 'checkout' })).toEqual({});
    expect(checkoutResumeParams({ returnTo: 'checkout', promoCode: 20 })).toEqual({});
  });
});
