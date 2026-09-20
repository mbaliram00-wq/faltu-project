/**
 * Rider location state machine.
 *
 * A rider's live position is operationally significant, so the app must say
 * plainly whether the fix it has is fresh. It must also never fake movement:
 * if there is no fix, there is no position, and the UI says so.
 *
 * Pure and tested. The hardware provider is injected (see `hooks/useRider`), so
 * this module knows nothing about expo-location or any vendor.
 */

export type LocationState =
  | 'IDLE'
  | 'LIVE'
  | 'UPDATING'
  | 'STALE'
  | 'UNAVAILABLE'
  | 'DISABLED'
  | 'DENIED';

export interface RiderFix {
  lat: number;
  lng: number;
  /** When the device produced the fix (ms epoch). */
  at: number;
  /** Metres, when the provider reports it. */
  accuracyM?: number | null;
}

/** A fix older than this is stale for dispatch purposes. */
export const STALE_FIX_MS = 45_000;

export interface LocationInput {
  /** Permission outcome from the provider. */
  permission: 'granted' | 'denied' | 'undetermined';
  /** The device location service is switched on. */
  servicesEnabled: boolean;
  /** Most recent accepted fix, or null when none has been produced. */
  fix: RiderFix | null;
  /** A fix request is in flight. */
  acquiring: boolean;
  now: number;
  staleAfterMs?: number;
}

export function deriveLocationState(input: LocationInput): LocationState {
  const staleAfter = input.staleAfterMs ?? STALE_FIX_MS;
  if (input.permission === 'denied') return 'DENIED';
  if (!input.servicesEnabled) return 'DISABLED';
  if (!input.fix) return input.acquiring ? 'UPDATING' : 'UNAVAILABLE';
  if (input.now - input.fix.at > staleAfter) return 'STALE';
  return input.acquiring ? 'UPDATING' : 'LIVE';
}

export function locationLabel(state: LocationState): string {
  switch (state) {
    case 'LIVE':
      return 'Location live';
    case 'UPDATING':
      return 'Locating…';
    case 'STALE':
      return 'Location stale';
    case 'DISABLED':
      return 'Location off';
    case 'DENIED':
      return 'Location permission denied';
    case 'UNAVAILABLE':
      return 'No location';
    default:
      return 'Location idle';
  }
}

/** Whether the app can currently send a meaningful position ping. */
export function canPing(state: LocationState): boolean {
  return state === 'LIVE' || state === 'UPDATING';
}

/** Age of the current fix in ms, or null when there is none. */
export function fixAge(fix: RiderFix | null, now: number): number | null {
  if (!fix) return null;
  return Math.max(0, now - fix.at);
}

/**
 * The recovery action a rider can take for the current state, if any. Every
 * blocking location state offers a way out rather than a dead end.
 */
export function locationRecovery(state: LocationState): 'enable' | 'retry' | null {
  switch (state) {
    case 'DENIED':
    case 'DISABLED':
      return 'enable';
    case 'UNAVAILABLE':
    case 'STALE':
      return 'retry';
    default:
      return null;
  }
}

/** The last fix worth showing on screen, or null. Never invents a position. */
export function displayFix(fix: RiderFix | null): RiderFix | null {
  if (!fix) return null;
  if (!Number.isFinite(fix.lat) || !Number.isFinite(fix.lng)) return null;
  return fix;
}
