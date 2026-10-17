/**
 * liveOrderStripLabel — the one-line text on Home's live-order strip.
 *
 * Home has no poll loop: `countdown` is the locally anchored clock from the
 * last timeline fetch ("9:47") and `overdue` means that clock passed the
 * server's own estimate while the order still moves. Pure for unit tests.
 */
import { statusLabel } from './statusLabel';

export interface LiveOrderStripInput {
  status: string;
  /** ms left in the add-items window; absent/0 when the window is closed. */
  addItemsWindowMsRemaining?: number;
  /** "9:47" while the anchor is live; null otherwise. */
  countdown: string | null;
  overdue: boolean;
}

export function liveOrderStripLabel(input: LiveOrderStripInput): string {
  const { status, addItemsWindowMsRemaining, countdown, overdue } = input;
  // Packing window wins: it is the only actionable line, and it is time-boxed.
  if ((addItemsWindowMsRemaining ?? 0) > 0) {
    return `Forgot something? ${Math.ceil((addItemsWindowMsRemaining ?? 0) / 1000)}s`;
  }
  // The local clock passed the server's estimate — say so, never "0:00".
  if (overdue) return 'Running late';
  if (countdown) return `Arriving in ${countdown}`;
  // The store hasn't accepted yet — don't promise arrival.
  if (status === 'PAYMENT_CONFIRMED') return 'Confirmed · Waiting for store';
  return `Arriving · ${statusLabel(status)}`;
}
