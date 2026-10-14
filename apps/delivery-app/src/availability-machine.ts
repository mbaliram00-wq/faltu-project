/**
 * Operational availability state machine. Online is a contract with dispatch,
 * not a button: the rider is only truly online after the server confirms AND
 * the device can keep reporting a usable location.
 *
 * States mirror the real-world lifecycle (Phase 6 spec):
 * offline → checking → (blocked | acquiring | ready) → going-online → online
 * → going-offline → offline. Failures keep a retry path; stale server answers
 * never overwrite a newer local intent.
 */
export type OperationalState =
  | 'OFFLINE'
  | 'CHECKING'
  | 'PERMISSION_REQUIRED'
  | 'GPS_DISABLED'
  | 'ACQUIRING'
  | 'READY'
  | 'GOING_ONLINE'
  | 'ONLINE'
  | 'RECONNECTING'
  | 'GOING_OFFLINE'
  | 'FAILED';

export type OperationalEvent =
  | { type: 'TOGGLE'; online: boolean }
  | { type: 'READINESS'; permission: 'granted' | 'denied' | 'undetermined'; gpsEnabled: boolean }
  | { type: 'FIX'; ok: boolean; ageMs?: number }
  | { type: 'SERVER_OK'; online: boolean }
  | { type: 'SERVER_FAIL'; online: boolean; message: string }
  | { type: 'LOCATION_LOST' }
  | { type: 'REASSERT_OK' }
  | { type: 'REASSERT_FAIL'; message: string }
  | { type: 'RESET' };

export interface OperationalSnapshot {
  state: OperationalState;
  /** Last server-confirmed online value; null until the first answer. */
  confirmedOnline: boolean | null;
  /** Human-readable failure reason when state is FAILED or a blocked state. */
  error?: string;
}

export const OPERATIONAL_INITIAL: OperationalSnapshot = {
  state: 'OFFLINE',
  confirmedOnline: null,
};

/** Location must be this fresh before we may claim ready-to-go-online. */
export const READY_FIX_MAX_AGE_MS = 30_000;

/** Server availability KV TTL is 300s — re-assert well inside it. */
export const AVAILABILITY_REASSERT_MS = 60_000;

export function isOperationalBlocked(state: OperationalState): boolean {
  return state === 'PERMISSION_REQUIRED' || state === 'GPS_DISABLED' || state === 'FAILED';
}

export function isBusy(state: OperationalState): boolean {
  return state === 'CHECKING' || state === 'ACQUIRING' || state === 'GOING_ONLINE' || state === 'GOING_OFFLINE';
}

/** True only when the server has confirmed online and the device is still usable. */
export function isDispatchOnline(snap: OperationalSnapshot, locationUsable: boolean): boolean {
  return snap.state === 'ONLINE' && snap.confirmedOnline === true && locationUsable;
}

/**
 * Pure reducer. `intent` is what the rider last asked for (null = no pending
 * intent); events carry device/server facts. Concurrent toggles: the latest
 * TOGGLE wins; in-flight server answers for a superseded intent are ignored.
 */
export function operationalReduce(
  snap: OperationalSnapshot,
  ev: OperationalEvent,
  opts: { intentOnline?: boolean | null; locationUsable?: boolean } = {},
): OperationalSnapshot {
  const intent = opts.intentOnline ?? null;
  const usable = opts.locationUsable ?? true;

  switch (ev.type) {
    case 'RESET':
      return { ...OPERATIONAL_INITIAL };

    case 'TOGGLE': {
      if (ev.online) {
        // Going online always re-checks readiness — permissions can be
        // revoked while the app was closed.
        return { state: 'CHECKING', confirmedOnline: snap.confirmedOnline };
      }
      if (snap.confirmedOnline === false && snap.state === 'OFFLINE') return snap;
      return { state: 'GOING_OFFLINE', confirmedOnline: snap.confirmedOnline };
    }

    case 'READINESS': {
      if (intent !== true && snap.state !== 'CHECKING') return snap;
      if (ev.permission !== 'granted') {
        return { state: 'PERMISSION_REQUIRED', confirmedOnline: snap.confirmedOnline };
      }
      if (!ev.gpsEnabled) {
        return { state: 'GPS_DISABLED', confirmedOnline: snap.confirmedOnline };
      }
      if (snap.state !== 'CHECKING' && snap.state !== 'ACQUIRING') return snap;
      return { state: 'ACQUIRING', confirmedOnline: snap.confirmedOnline };
    }

    case 'FIX': {
      if (intent !== true) return snap;
      if (!ev.ok) {
        if (snap.state === 'ACQUIRING' || snap.state === 'READY') {
          return { state: 'ACQUIRING', confirmedOnline: snap.confirmedOnline };
        }
        return snap;
      }
      if ((ev.ageMs ?? 0) > READY_FIX_MAX_AGE_MS) {
        if (snap.state === 'ACQUIRING' || snap.state === 'READY') {
          return { state: 'ACQUIRING', confirmedOnline: snap.confirmedOnline };
        }
        return snap;
      }
      if (snap.state === 'ACQUIRING' || snap.state === 'READY' || snap.state === 'CHECKING') {
        return { state: 'READY', confirmedOnline: snap.confirmedOnline };
      }
      return snap;
    }

    case 'SERVER_OK': {
      if (ev.online) {
        if (intent === false) {
          // Superseded: rider already asked to go offline — don't claim online.
          return { state: 'GOING_OFFLINE', confirmedOnline: true };
        }
        return { state: usable ? 'ONLINE' : 'RECONNECTING', confirmedOnline: true };
      }
      return { state: 'OFFLINE', confirmedOnline: false };
    }

    case 'SERVER_FAIL': {
      // Roll back toward last confirmed truth, surface the error, keep retry.
      if (intent === true) {
        return {
          state: snap.confirmedOnline === true ? 'RECONNECTING' : 'FAILED',
          confirmedOnline: snap.confirmedOnline,
          error: ev.message,
        };
      }
      return {
        state: snap.confirmedOnline === true ? 'ONLINE' : 'FAILED',
        confirmedOnline: snap.confirmedOnline,
        error: ev.message,
      };
    }

    case 'LOCATION_LOST': {
      if (snap.confirmedOnline === true) return { ...snap, state: 'RECONNECTING' };
      return snap;
    }

    case 'REASSERT_OK': {
      if (snap.confirmedOnline !== true) return snap;
      return { state: usable ? 'ONLINE' : 'RECONNECTING', confirmedOnline: true };
    }

    case 'REASSERT_FAIL': {
      if (snap.confirmedOnline !== true) return snap;
      return { state: 'RECONNECTING', confirmedOnline: snap.confirmedOnline, error: ev.message };
    }

    default:
      return snap;
  }
}

export function operationalLabel(state: OperationalState): string {
  switch (state) {
    case 'OFFLINE':
      return 'Offline';
    case 'CHECKING':
      return 'Checking…';
    case 'PERMISSION_REQUIRED':
      return 'Location permission needed';
    case 'GPS_DISABLED':
      return 'Turn on GPS';
    case 'ACQUIRING':
      return 'Finding GPS…';
    case 'READY':
      return 'Ready to go online';
    case 'GOING_ONLINE':
      return 'Going online…';
    case 'ONLINE':
      return 'Online';
    case 'RECONNECTING':
      return 'Reconnecting…';
    case 'GOING_OFFLINE':
      return 'Going offline…';
    case 'FAILED':
      return 'Couldn’t update';
    default:
      return state;
  }
}

/** Recovery affordance for blocked states; null when none is needed. */
export function operationalRecovery(state: OperationalState): 'ENABLE_LOCATION' | 'RETRY' | null {
  switch (state) {
    case 'PERMISSION_REQUIRED':
    case 'GPS_DISABLED':
      return 'ENABLE_LOCATION';
    case 'FAILED':
    case 'RECONNECTING':
      return 'RETRY';
    default:
      return null;
  }
}
