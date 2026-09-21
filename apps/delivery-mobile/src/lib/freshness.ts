/**
 * Data freshness for the rider app.
 *
 * A rider acting on a stale assignment list could ride to the wrong store, so
 * the app always states whether what it shows is current.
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
