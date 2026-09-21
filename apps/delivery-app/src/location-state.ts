/**
 * Location freshness — the rider must know whether the platform can see them.
 * Stale is not the same as unavailable: never fake movement, never freeze the
 * delivery UI because GPS dropped.
 */
export type LocationState =
  | 'LIVE'
  | 'UPDATING'
  | 'STALE'
  | 'UNAVAILABLE'
  | 'GPS_DISABLED'
  | 'PERMISSION_DENIED';

/** Ping cadence is 15s (delivery-app PING_INTERVAL_MS); 2 intervals = stale. */
export const LOCATION_LIVE_MS = 30_000;
export const LOCATION_STALE_MS = 120_000;

export interface LocationSignals {
  /** Epoch ms of last server-accepted ping; null when never pinged. */
  lastPingAt: number | null;
  now: number;
  /** A ping is in flight. */
  pinging?: boolean;
  permission?: 'granted' | 'denied' | 'undetermined';
  gpsEnabled?: boolean;
}

export function locationState(s: LocationSignals): LocationState {
  if (s.permission === 'denied') return 'PERMISSION_DENIED';
  if (s.gpsEnabled === false) return 'GPS_DISABLED';
  if (s.pinging) return 'UPDATING';
  if (s.lastPingAt == null) return 'UNAVAILABLE';
  const age = s.now - s.lastPingAt;
  if (age <= LOCATION_LIVE_MS) return 'LIVE';
  if (age <= LOCATION_STALE_MS) return 'STALE';
  return 'UNAVAILABLE';
}

export function locationLabel(state: LocationState): string {
  switch (state) {
    case 'LIVE':
      return 'Location live';
    case 'UPDATING':
      return 'Updating location';
    case 'STALE':
      return 'Location stale';
    case 'GPS_DISABLED':
      return 'GPS off';
    case 'PERMISSION_DENIED':
      return 'Location permission denied';
    case 'UNAVAILABLE':
    default:
      return 'Location unavailable';
  }
}

/** True when the last known fix may still be shown (possibly with a stale tag). */
export function isLocationUsable(state: LocationState): boolean {
  return state === 'LIVE' || state === 'UPDATING' || state === 'STALE';
}

export function locationRecoveryAction(state: LocationState): string | null {
  return state === 'GPS_DISABLED' || state === 'PERMISSION_DENIED' || state === 'UNAVAILABLE'
    ? 'ENABLE_LOCATION'
    : null;
}
