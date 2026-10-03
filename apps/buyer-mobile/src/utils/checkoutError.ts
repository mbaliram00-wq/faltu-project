/**
 * checkoutErrorCopy — one honest sentence for a failed checkout.
 *
 * The old copy was hard-coded to "Payment failed", which lied for stock,
 * promo, address and network failures. Known server codes get specific copy;
 * everything else falls through to the server's own message (same string the
 * checkout screen renders), never a wrong reason.
 */
import { normalizeError } from '../errors/normalizeError';

export function checkoutErrorCopy(e: unknown): string {
  const { code, message, retryable } = normalizeError(e);
  const m = message.toLowerCase();

  if (code === 'CART_INSUFFICIENT_STOCK' || m.includes('insufficient stock')) {
    return 'Some items just ran out of stock. Your cart is safe — adjust the quantity.';
  }
  if (code === 'PROMO_MIN_SUBTOTAL' || m.includes('minimum subtotal')) {
    return 'This promo needs a bigger order. Your cart is safe.';
  }
  if (code === 'PROMO_INVALID' || m.includes('unknown or disabled promo')) {
    return 'That promo code is not valid.';
  }
  if (code === 'PROMO_NOT_CONFIGURED' || m.includes('promo not configured')) {
    return 'Promos are unavailable right now.';
  }
  if (code === 'PIN_REQUIRED' || m.includes('lat/lng required')) {
    return 'Add a delivery address to place the order.';
  }
  if (
    code === 'CITY_NOT_FOUND' ||
    code === 'OUT_OF_RANGE' ||
    m.includes('not serviceable') ||
    m.includes('outside') ||
    m.includes('closed city')
  ) {
    return 'This address is outside our delivery area.';
  }
  if (code === 'EMPTY_CART') {
    return 'Your cart is empty.';
  }
  if (retryable || m.includes('network') || m.includes('timeout') || m.includes('fetch')) {
    return 'Could not reach the server. Your cart is safe — try again.';
  }
  if (m.includes('payment') || m.includes('declined') || m.includes('upi')) {
    return 'Payment failed. Your cart is safe.';
  }
  return message || 'Checkout failed. Your cart is safe.';
}
