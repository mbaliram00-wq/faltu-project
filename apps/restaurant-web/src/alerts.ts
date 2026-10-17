/**
 * Board alert policy (P2) — pure so it is unit-testable.
 * Two triggers: a chime per fresh arrival, then a repeat every CHIME_REPEAT_MS
 * while a paid order still waits for acceptance. Acceptance/rejection moves the
 * order out of NEW, which stops the repeat — no separate ack call needed.
 * The server owns order state; this only decides when to make noise.
 */
import { bucketOf } from './labels.js';

/** Ids of orders awaiting acceptance (bucket NEW). */
export function awaitingIds(orders: readonly { id: unknown; status: unknown }[]): string[] {
  return orders.filter((o) => bucketOf(String(o.status)) === 'NEW').map((o) => String(o.id));
}

/**
 * New ids vs a previous snapshot. `null` means "first pass" — seeds silently so
 * an existing queue does not fire a burst at login.
 */
export function freshIds(
  prev: ReadonlySet<string> | null,
  current: readonly string[],
): { fresh: string[]; next: Set<string> } {
  const next = new Set(current);
  if (prev === null) return { fresh: [], next };
  return { fresh: [...next].filter((id) => !prev.has(id)), next };
}

/** Should the board play the arrival/repeat chime right now? */
export function shouldChime(opts: {
  hasAwaiting: boolean;
  muted: boolean;
  lastChimeAt: number;
  now: number;
  repeatMs: number;
}): boolean {
  if (!opts.hasAwaiting || opts.muted) return false;
  return opts.now - opts.lastChimeAt >= opts.repeatMs;
}
