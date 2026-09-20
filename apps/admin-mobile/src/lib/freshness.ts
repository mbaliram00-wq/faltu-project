/**
 * Data freshness for the admin console.
 *
 * A control plane must never let stale data look current. This turns
 * (socket state, last successful load, now) into one honest label.
 */

export type Freshness = 'IDLE' | 'LIVE' | 'UPDATING' | 'STALE' | 'OFFLINE' | 'UNKNOWN';

export interface FreshnessInput {
  /** No token yet — the console is not running. */
  hasToken: boolean;
  /** Realtime socket currently open. */
  socketOpen: boolean;
  /** Last successful load (ms epoch); null = never loaded. */
  lastLoadedAt: number | null;
  /** A refresh is in flight right now. */
  refreshing: boolean;
  /** The most recent attempt failed. */
  lastAttemptFailed: boolean;
  /** Every subsystem failed — nothing usable on screen. */
  nothingLoaded: boolean;
  now: number;
  /** Age past which data is stale even with a healthy socket. */
  staleAfterMs?: number;
}

export const DEFAULT_STALE_AFTER_MS = 60_000;

export function ageMs(lastLoadedAt: number | null, now: number): number | null {
  if (lastLoadedAt == null) return null;
  return Math.max(0, now - lastLoadedAt);
}

export function deriveFreshness(input: FreshnessInput): Freshness {
  const { hasToken, socketOpen, lastLoadedAt, refreshing, lastAttemptFailed, nothingLoaded, now } = input;
  const staleAfter = input.staleAfterMs ?? DEFAULT_STALE_AFTER_MS;
  if (!hasToken) return 'IDLE';
  if (nothingLoaded && lastAttemptFailed) return 'OFFLINE';
  if (nothingLoaded) return 'UNKNOWN';
  if (lastAttemptFailed) return 'STALE';
  if (refreshing) return 'UPDATING';
  if (now - (lastLoadedAt ?? 0) > staleAfter) return 'STALE';
  return socketOpen ? 'LIVE' : 'UPDATING';
}
