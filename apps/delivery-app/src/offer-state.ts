/**
 * Dispatch offer lifecycle. Distinguishes action-pending from server-confirmed
 * so the UI never implies success before the server answers.
 */
import { urgencyBorder, type Urgency } from './urgency.js';

export type OfferState =
  | 'NEW'
  | 'ACCEPTING'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'EXPIRED'
  | 'REASSIGNED'
  | 'CANCELLED';

export type OfferPending = 'ACCEPTING' | 'REJECTING';

const SERVER_MAP: Record<string, OfferState> = {
  OFFERED: 'NEW',
  ACCEPTED: 'ACCEPTED',
  DECLINED: 'REJECTED',
  EXPIRED: 'EXPIRED',
  WITHDRAWN: 'REASSIGNED',
};

export function offerState(serverStatus: string, pending?: OfferPending): OfferState {
  if (pending === 'ACCEPTING') return 'ACCEPTING';
  if (pending === 'REJECTING') return 'REJECTED';
  return SERVER_MAP[serverStatus] ?? 'CANCELLED';
}

export function isOfferActionable(state: OfferState): boolean {
  return state === 'NEW';
}

export function offerSecondsRemaining(expiresAt: string, now: number): number {
  const ms = new Date(expiresAt).getTime() - now;
  if (Number.isNaN(ms) || ms <= 0) return 0;
  return Math.floor(ms / 1000);
}

export function offerCountdownLabel(seconds: number): string {
  return seconds > 0 ? `${seconds}s left` : 'expired';
}

export function offerUrgency(seconds: number): Urgency {
  return urgencyBorder(seconds / 60);
}

/**
 * Merge a server offer list over the local one, keyed by orderId. The poll
 * and the WS refetch can overlap; a stale snapshot must never resurrect an
 * offer that was already accepted or expired locally.
 */
export function mergeOffers<
  T extends { orderId: string; status: string; expiresAt: string; createdAt?: string },
>(
  prev: readonly T[],
  next: readonly T[],
): T[] {
  const byOrder = new Map<string, T>();
  for (const o of next) byOrder.set(o.orderId, o);
  for (const o of prev) {
    const incoming = byOrder.get(o.orderId);
    if (!incoming) {
      // Not in the new list: keep only while still actionable (poll gap).
      if (o.status === 'OFFERED' && new Date(o.expiresAt).getTime() > Date.now()) {
        byOrder.set(o.orderId, o);
      }
      continue;
    }
    // Prefer whichever row is newer by createdAt.
    if (new Date(o.createdAt ?? 0).getTime() > new Date(incoming.createdAt ?? 0).getTime()) {
      byOrder.set(o.orderId, o);
    }
  }
  return [...byOrder.values()];
}

/** Server codes that mean "this offer is gone" — drop it locally. */
export const OFFER_GONE_CODES = new Set(['OFFER_TAKEN', 'OFFER_EXPIRED', 'OFFER_NOT_OPEN', 'NOT_FOUND']);
