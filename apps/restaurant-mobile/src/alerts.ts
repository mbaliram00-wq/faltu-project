/**
 * Alert policy (P2) — pure so it is unit-testable.
 * Ringing is a foreground courtesy: it loops while a paid order waits for
 * acceptance and the app is active, until an ack (silence / accept / decline)
 * or the OS takes audio away. Push (src/push.ts) is the background path;
 * neither is required for correctness — the board reconciles on resume.
 */
import { bucketOf } from './labels';

/** Ids of orders awaiting acceptance (bucket NEW). */
export function awaitingIds(orders: readonly { id: unknown; status: unknown }[]): string[] {
  return orders.filter((o) => bucketOf(String(o.status)) === 'NEW').map((o) => String(o.id));
}

/** Awaiting ids the user has not acknowledged (silenced) yet. */
export function unacknowledgedIds(awaiting: readonly string[], acked: ReadonlySet<string>): string[] {
  return awaiting.filter((id) => !acked.has(id));
}

/** Should the ringer play right now? */
export function shouldRing(opts: { unacked: number; muted: boolean; appActive: boolean }): boolean {
  return opts.unacked > 0 && !opts.muted && opts.appActive;
}

/**
 * Dedupe key for a push/ws event: order-scoped when the payload carries the
 * order id, so a replayed event for the same order collapses to one refresh.
 * Empty string = unkeyable (callers must not dedupe on it).
 */
export function eventKey(e: { orderId?: unknown; identifier?: unknown }): string {
  if (typeof e.orderId === 'string' && e.orderId) return `order:${e.orderId}`;
  if (typeof e.identifier === 'string' && e.identifier) return `notif:${e.identifier}`;
  return '';
}

/** Keys not seen before — replays and blanks are dropped. */
export function freshEventKeys(seen: ReadonlySet<string>, keys: readonly string[]): string[] {
  return [...new Set(keys)].filter((k) => k !== '' && !seen.has(k));
}
