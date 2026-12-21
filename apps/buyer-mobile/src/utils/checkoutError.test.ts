import { describe, expect, it } from 'vitest';
import { checkoutErrorCopy, isUnconfirmedCheckoutError } from './checkoutError';

function apiError(code: string, message: string): Error & { code: string } {
  return Object.assign(new Error(message), { code });
}

describe('checkoutErrorCopy', () => {
  it('stock failure never blames payment', () => {
    const copy = checkoutErrorCopy(apiError('CART_INSUFFICIENT_STOCK', 'Insufficient stock for one or more cart lines'));
    expect(copy).toContain('ran out of stock');
    expect(copy).not.toContain('Payment failed');
  });

  it('promo minimum is its own reason', () => {
    const copy = checkoutErrorCopy(apiError('PROMO_MIN_SUBTOTAL', 'Promo requires minimum subtotal 10000 paisa'));
    expect(copy).toBe('This promo needs a bigger order. Your cart is safe.');
  });

  it('unknown promo is called out', () => {
    const copy = checkoutErrorCopy(apiError('PROMO_INVALID', 'Unknown or disabled promo: NOPE'));
    expect(copy).toBe('That promo code is not valid.');
  });

  it('missing pin asks for an address', () => {
    const copy = checkoutErrorCopy(apiError('PIN_REQUIRED', 'lat/lng required at checkout'));
    expect(copy).toContain('delivery address');
  });

  it('network failures say the cart is safe', () => {
    const copy = checkoutErrorCopy(new Error('Network request failed'));
    expect(copy).toContain('Your cart is safe');
    expect(copy).toContain('try again');
  });

  it('payment errors keep the payment copy', () => {
    const copy = checkoutErrorCopy(apiError('PAYMENT_DECLINED', 'Payment was declined'));
    expect(copy).toBe('Payment failed. Your cart is safe.');
  });

  it('unknown codes fall back to the server message, never a wrong reason', () => {
    const copy = checkoutErrorCopy(apiError('SOME_NEW_CODE', 'Something specific happened'));
    expect(copy).toBe('Something specific happened');
  });
});

describe('unconfirmed checkout submission', () => {
  it.each([
    { status: 409, details: { code: 'CHECKOUT_IN_FLIGHT' } },
    { status: 409, code: 'CHECKOUT_QUOTE_USED' },
    { status: 409, details: { code: 'CHECKOUT_ALREADY_PLACED' } },
    { status: 503 }, { status: 408 }, { status: 429 },
    new Error('Network request failed'),
    new Error('Request timed out'),
    Object.assign(new Error('Stopped'), { name: 'AbortError' }),
  ])('treats an ambiguous outcome as requiring order review: %j', (error) => {
    expect(isUnconfirmedCheckoutError(error)).toBe(true);
  });
  it.each([
    { status: 409, details: { code: 'CHECKOUT_QUOTE_CHANGED' } },
    { status: 409, code: 'CHECKOUT_QUOTE_EXPIRED' },
    { status: 409, details: { code: 'CART_INSUFFICIENT_STOCK' } },
    { status: 401 },
    { status: 400, message: 'network configuration invalid' },
    new Error('Sign in before placing an order.'),
    null, 'network',
  ])('keeps a non-ambiguous or unrecognized error on its existing path: %j', (error) => {
    expect(isUnconfirmedCheckoutError(error)).toBe(false);
  });
});
