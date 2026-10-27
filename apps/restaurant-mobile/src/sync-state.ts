/**
 * Pure sync-state helpers for the restaurant partner console.
 *
 * Connection state (socket open/closed) and data freshness (last successful
 * refresh) are tracked separately so a closed socket with fresh data never
 * masquerades as a stale dashboard, and a failed refresh never marks data as
 * fresh.
 */

export type SyncState = 'live' | 'reconnecting' | 'fresh' | 'stale' | 'error' | 'offline';

export interface SyncInputs {
  /** WebSocket connection state. */
  connected: boolean;
  /** Timestamp of last successful data refresh (0 = never). */
  lastSuccessfulRefresh: number;
  /** Current clock (ms since epoch). */
  now: number;
  /** Last error message, empty when none. */
  syncIssue: string;
  /** Whether the device reports connectivity. */
  online: boolean;
}

const STALE_THRESHOLD_MS = 120_000;

/** Whether the stale banner should be shown. */
export function isStaleBannerVisible(inputs: SyncInputs): boolean {
  if (inputs.syncIssue) return true;
  if (inputs.lastSuccessfulRefresh === 0) return false;
  return inputs.now - inputs.lastSuccessfulRefresh > STALE_THRESHOLD_MS;
}

/** Human-readable sync status label for accessibility. */
export function syncStatusLabel(inputs: SyncInputs): SyncState {
  if (inputs.syncIssue) return 'error';
  if (!inputs.online) return 'offline';
  if (inputs.connected) return 'live';
  if (inputs.lastSuccessfulRefresh === 0) return 'reconnecting';
  if (inputs.now - inputs.lastSuccessfulRefresh > STALE_THRESHOLD_MS) return 'stale';
  return 'fresh';
}

/** Whether a refresh should be attempted (not already in flight). */
export function shouldAttemptRefresh(inFlight: boolean, online: boolean): boolean {
  return !inFlight && online;
}

/** Whether a successful refresh clears the error state. */
export function clearsErrorOnSuccess(syncIssue: string): boolean {
  return syncIssue !== '';
}