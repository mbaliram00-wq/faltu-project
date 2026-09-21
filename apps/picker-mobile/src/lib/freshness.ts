/**
 * Data freshness for the picker console.
 *
 * A picker acting on stale stock data walks to a shelf for something that is
 * gone, so the console always states whether what it shows is current.
 */

export type Freshness = 'IDLE' | 'LIVE' | 'UPDATING' | 'STALE' | 'OFFLINE' | 'UNKNOWN';

export interface FreshnessInput {
  hasToken: boolean;
  socketOpen: boolean;
  lastLoadedAt: number | null;
  refreshing: boolean;
  lastAttemptFailed: boolean;
  nothingLoaded: boolean;
  now: number;
  staleAfterMs?: number;
}

/** Shorter than the console apps: stock moves fast on a shop floor. */
export const DEFAULT_STALE_AFTER_MS = 45_000;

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
