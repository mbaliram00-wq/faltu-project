/**
 * Local action → syncing → server-confirmed. The UI must never imply the
 * server accepted something it has not answered yet.
 */
export type SyncState = 'LOCAL' | 'SYNCING' | 'CONFIRMED' | 'FAILED';

export interface SyncStatus {
  state: SyncState;
  error?: string;
}

export const IDLE_SYNC: SyncStatus = { state: 'LOCAL' };

export function beginSync(): SyncStatus {
  return { state: 'SYNCING' };
}

export function confirmSync(): SyncStatus {
  return { state: 'CONFIRMED' };
}

export function failSync(message: string): SyncStatus {
  return { state: 'FAILED', error: message };
}

export function isPending(s: SyncStatus): boolean {
  return s.state === 'SYNCING';
}

export function syncLabel(s: SyncStatus): string {
  switch (s.state) {
    case 'SYNCING':
      return 'Syncing…';
    case 'CONFIRMED':
      return 'Confirmed';
    case 'FAILED':
      return s.error ?? 'Not saved';
    case 'LOCAL':
    default:
      return 'On this device';
  }
}

/** Availability toggle state: optimistic value + the sync status behind it. */
export interface AvailabilityState {
  online: boolean;
  status: SyncStatus;
}

/** Flip locally and mark pending; server answer decides confirm/revert. */
export function setAvailability(current: AvailabilityState, online: boolean): AvailabilityState {
  return { online, status: beginSync() };
}

export function confirmAvailability(online: boolean): AvailabilityState {
  return { online, status: confirmSync() };
}

/** Server rejected (or the request failed) — restore the last confirmed value. */
export function rejectAvailability(previous: AvailabilityState, message: string): AvailabilityState {
  return { online: previous.online, status: failSync(message) };
}
