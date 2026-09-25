/**
 * Location ping cadence. Dispatch can only see a rider who reports in, but
 * battery and backend load matter: ping only while online on an active
 * delivery, never faster than the server allows (1 ping / 5s per rider).
 */
export const MIN_PING_GAP_MS = 5_000;

export interface PingDecisionInput {
  online: boolean;
  hasActiveDelivery: boolean;
  permission: 'granted' | 'denied' | 'undetermined';
  /** A ping is already in flight. */
  pinging: boolean;
  /** Epoch ms of the last server-accepted ping. */
  lastPingAt: number | null;
  now: number;
}

export function shouldPingLocation(s: PingDecisionInput): boolean {
  if (!s.online || !s.hasActiveDelivery) return false;
  if (s.permission === 'denied') return false;
  if (s.pinging) return false;
  if (s.lastPingAt != null && s.now - s.lastPingAt < MIN_PING_GAP_MS) return false;
  return true;
}
