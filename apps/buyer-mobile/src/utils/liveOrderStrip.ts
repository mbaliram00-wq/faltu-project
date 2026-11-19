/**
 * liveOrderStripLabel — the one-line text on Home's live-order strip.
 *
 * Home has no poll loop: `countdown` is the locally anchored clock from the
 * last timeline fetch ("9:47") and `overdue` means that clock passed the
 * server's own estimate while the order still moves. Pure for unit tests.
 */
import { localizedStatusLabel } from './statusLabel';

export interface LiveOrderStripInput {
  status: string;
  /** ms left in the add-items window; absent/0 when the window is closed. */
  addItemsWindowMsRemaining?: number;
  /** "9:47" while the anchor is live; null otherwise. */
  countdown: string | null;
  overdue: boolean;
}

export function liveOrderStripLabel(input: LiveOrderStripInput, translate?: (key: string) => string): string {
  const t = (key: string, fallback: string) => {
    if (!translate) return fallback;
    const value = translate(key);
    return value === key ? fallback : value;
  };
  const { status, addItemsWindowMsRemaining, countdown, overdue } = input;
  // Packing window wins: it is the only actionable line, and it is time-boxed.
  if ((addItemsWindowMsRemaining ?? 0) > 0) {
    return t('liveOrderStrip.forgotSomething', 'Forgot something? {seconds}s').replace('{seconds}', String(Math.ceil((addItemsWindowMsRemaining ?? 0) / 1000)));
  }
  // The local clock passed the server's estimate — say so, never "0:00".
  if (overdue) return t('liveOrderStrip.runningLate', 'Running late');
  if (countdown) return t('liveOrderStrip.arrivingIn', 'Arriving in {countdown}').replace('{countdown}', countdown);
  // The store hasn't accepted yet — don't promise arrival.
  if (status === 'PAYMENT_CONFIRMED') return t('liveOrderStrip.waitingStore', 'Confirmed · Waiting for store');
  return t('liveOrderStrip.arrivingStatus', 'Arriving · {status}').replace('{status}', localizedStatusLabel(status, (key) => t(key, key)));
}
