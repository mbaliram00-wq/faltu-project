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
