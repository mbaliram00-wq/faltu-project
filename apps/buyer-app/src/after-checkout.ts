/**
 * S2.5 — Add After Checkout: FAB visible for a short window after payment.
 */

export const ADD_AFTER_CHECKOUT_WINDOW_MIN = 5;

export function addAfterCheckoutVisible(
  paidAt: string,
  now: string,
  windowMinutes: number = ADD_AFTER_CHECKOUT_WINDOW_MIN,
): boolean {
  const elapsed = new Date(now).getTime() - new Date(paidAt).getTime();
  return elapsed >= 0 && elapsed <= windowMinutes * 60_000;
}
