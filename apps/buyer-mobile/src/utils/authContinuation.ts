export interface AuthReturnParams {
  returnTo?: unknown;
  promoCode?: unknown;
}

/**
 * Only checkout may be resumed from the cart-scoped auth route. Keep the
 * destination allow-listed and pass through only a normalized promo string.
 */
export function checkoutResumeParams(params: unknown): { promoCode?: string } | null {
  if (params == null || typeof params !== 'object') return null;
  const candidate = params as AuthReturnParams;
  if (candidate.returnTo !== 'checkout') return null;
  const promoCode = typeof candidate.promoCode === 'string' ? candidate.promoCode.trim() : '';
  return promoCode ? { promoCode } : {};
}
