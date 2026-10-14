/**
 * Location ping cadence. Dispatch can only see a rider who reports in, but
 * battery and backend load matter: ping while online (active delivery at 15s,
 * idle at 60s), never faster than the server allows (1 ping / 5s per rider).
 */
export const MIN_PING_GAP_MS = 5_000;

/** Idle-online cadence: an available rider with no delivery still needs to be locatable. */
export const IDLE_PING_INTERVAL_MS = 60_000;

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

/** Cadence for the online rider: active delivery = fast, idle = slow. */
export function pingIntervalMs(hasActiveDelivery: boolean): number {
  return hasActiveDelivery ? 15_000 : IDLE_PING_INTERVAL_MS;
}

export function shouldPingLocation(s: PingDecisionInput): boolean {
  if (!s.online) return false;
  if (s.permission === 'denied') return false;
  if (s.pinging) return false;
  const minGap = s.hasActiveDelivery ? MIN_PING_GAP_MS : IDLE_PING_INTERVAL_MS;
  if (s.lastPingAt != null && s.now - s.lastPingAt < minGap) return false;
  return true;
}
