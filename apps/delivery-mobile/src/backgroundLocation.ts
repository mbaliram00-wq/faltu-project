/**
 * Background location for active deliveries.
 *
 * Foreground pings stop the moment the app is backgrounded (JS timers are
 * throttled), so dispatch loses sight of a rider who is navigating with the
 * maps app open. `startLocationUpdatesAsync` keeps a native foreground
 * service alive instead — Android needs ACCESS_BACKGROUND_LOCATION +
 * FOREGROUND_SERVICE(_LOCATION) (expo-location plugin, see app.json), iOS
 * needs the `location` background mode.
 *
 * The headless task posts to the SAME endpoint the app uses
 * (POST /dispatch/location), authenticated with the token from the keychain.
 */
import { Platform } from 'react-native';
import * as TaskManager from 'expo-task-manager';
import { API_BASE, logGps } from './api';

export const RIDER_LOCATION_TASK = 'faltu-rider-location';

/** Task payload shape expo hands us. expo-location delivers
 *  `{ locations: [LocationObject] }`; older builds used `{ coords }`. */
interface BackgroundFix {
  locations?: Array<{
    coords: { latitude: number; longitude: number; accuracy?: number | null };
    /** Expo LocationObject timestamp (epoch milliseconds). */
    timestamp?: number;
  }>;
  coords?: { latitude: number; longitude: number; accuracy?: number | null };
  /** Legacy flat payload timestamp, when supplied by an older task wrapper. */
  timestamp?: number;
}

interface BackgroundFixSample {
  latitude: number;
  longitude: number;
  accuracy?: number | null;
  timestamp?: number;
}

/** First usable fix from either payload shape; reject NaN and out-of-range points. */
function pickFix(data: BackgroundFix | undefined): BackgroundFixSample | null {
  const location = data?.locations?.[0];
  const eff = location?.coords ?? data?.coords;
  if (
    typeof eff?.latitude !== 'number' ||
    !Number.isFinite(eff.latitude) ||
    eff.latitude < -90 ||
    eff.latitude > 90 ||
    typeof eff?.longitude !== 'number' ||
    !Number.isFinite(eff.longitude) ||
    eff.longitude < -180 ||
    eff.longitude > 180
  ) {
    return null;
  }

  return {
    latitude: eff.latitude,
    longitude: eff.longitude,
    accuracy:
      typeof eff.accuracy === 'number' && Number.isFinite(eff.accuracy) && eff.accuracy >= 0
        ? eff.accuracy
        : undefined,
    timestamp: location?.timestamp ?? data?.timestamp,
  };
}

export type BackgroundPermission = 'granted' | 'denied' | 'undetermined';

/**
 * Background tracking follows the DELIVERY, not the shift: a rider mid-
 * delivery must stay locatable for dispatch even if their availability
 * lapsed. An idle rider gets no foreground service.
 */
export function shouldTrackInBackground(s: {
  online: boolean;
  hasActiveDelivery: boolean;
  permission: 'granted' | 'denied' | 'undetermined';
  backgroundPermission: BackgroundPermission;
}): boolean {
  if (!s.hasActiveDelivery) return false;
  if (s.permission !== 'granted') return false;
  // Web has no background location at all — never claim it.
  if (Platform.OS === 'web') return false;
  return s.backgroundPermission === 'granted';
}

/** Read the token from the keychain (native) or localStorage (web). */
async function readToken(): Promise<string> {
  try {
    const store = await import('expo-secure-store');
    return (await store.getItemAsync('faltu_rider_token')) ?? '';
  } catch {
    return '';
  }
}

/** Post one fix to the real ingest endpoint without retaining a location backlog. */
async function postFix(fix: BackgroundFixSample): Promise<boolean> {
  const token = await readToken();
  if (!token) {
    logGps('background_no_token');
    return false;
  }
  const body: Record<string, unknown> = {
    lat: fix.latitude,
    lng: fix.longitude,
  };
  if (fix.accuracy !== undefined) body['accuracy'] = fix.accuracy;
  if (typeof fix.timestamp === 'number' && Number.isFinite(fix.timestamp)) {
    const capturedAt = new Date(fix.timestamp);
    if (Number.isFinite(capturedAt.getTime())) body['at'] = capturedAt.toISOString();
  }

  try {
    const res = await fetch(`${API_BASE}/dispatch/location`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    logGps(res.ok ? 'background_post' : 'background_post_failed', { httpStatus: res.status });
    return res.ok;
  } catch (e) {
    logGps('background_post_failed', { code: e instanceof TypeError ? 'NETWORK' : 'UNKNOWN' });
    return false;
  }
}

/**
 * The task body: one OS-delivered fix → one POST to the ingest endpoint.
 * Exported so it can be tested without an OS-delivered location.
 */
export async function handleBackgroundLocationUpdate(
  data: BackgroundFix | undefined,
  error?: unknown,
): Promise<void> {
  if (error) {
    logGps('background_error', { code: 'OS_LOCATION_ERROR' });
    return;
  }
  const fix = pickFix(data);
  if (!fix) {
    // Not a location delivery (e.g. task-manager heartbeat) — drop quietly.
    logGps('background_task_fire', { hasData: !!data, hasCoords: !!data?.coords, code: error ? 'OS_LOCATION_ERROR' : 'NO_FIX' });
    return;
  }
  const fixAgeMs =
    typeof fix.timestamp === 'number' && Number.isFinite(fix.timestamp)
      ? Date.now() - fix.timestamp
      : undefined;
  logGps('background_fix', {
    accuracyM: fix.accuracy ?? null,
    fixAgeMs,
    source: 'background',
  });
  await postFix(fix);
}

/**
 * Registered at app start (imported from index.js) so the headless service
 * can find the task when the OS wakes the app in the background.
 */
export function registerBackgroundLocationTask(): void {
  if (Platform.OS === 'web') return;
  if (TaskManager.isTaskDefined(RIDER_LOCATION_TASK)) return;
  TaskManager.defineTask<BackgroundFix>(RIDER_LOCATION_TASK, async ({ data, error }) => {
    await handleBackgroundLocationUpdate(data, error);
  });
}

/** Android background permission state. Web has none (always 'granted'). */
export async function getBackgroundPermission(): Promise<BackgroundPermission> {
  if (Platform.OS === 'web') return 'granted';
  try {
    const Location = await import('expo-location');
    const { status } = await Location.getBackgroundPermissionsAsync();
    const result = status === 'granted' ? 'granted' : status === 'denied' ? 'denied' : 'undetermined';
    logGps('background_permission_state', { status: result });
    return result;
  } catch {
    return 'undetermined';
  }
}

/**
 * Ask for background location. Android 11+ removed the system dialog for
 * "Allow all the time" — the rider has to pick it in Settings, so we open
 * Settings and tell them exactly what to choose.
 */
export async function requestBackgroundPermission(): Promise<BackgroundPermission> {
  if (Platform.OS === 'web') return 'granted';
  try {
    const Location = await import('expo-location');
    const { status } = await Location.requestBackgroundPermissionsAsync();
    const result = status === 'granted' ? 'granted' : status === 'denied' ? 'denied' : 'undetermined';
    logGps('background_permission', { status: result });
    return result;
  } catch {
    return 'undetermined';
  }
}

/** True when the native location service is already running for our task. */
export async function isBackgroundTrackingOn(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const Location = await import('expo-location');
    return await Location.hasStartedLocationUpdatesAsync(RIDER_LOCATION_TASK);
  } catch {
    return false;
  }
}

/** True when expo refused a foreground-service start because it is cold-started. */
function isForegroundStartRefused(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e);
  return /cannot be started when the application is in the background/i.test(msg);
}

/** Start the foreground service that keeps the rider locatable. */
export async function startBackgroundLocation(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const Location = await import('expo-location');
    if (await Location.hasStartedLocationUpdatesAsync(RIDER_LOCATION_TASK)) {
      // expo reuses a persisted task (options only) — after the process was
      // killed its consumer is dead and no service is ever started. Unregister
      // first so the next call builds a fresh consumer + foreground service.
      await Location.stopLocationUpdatesAsync(RIDER_LOCATION_TASK);
    }
    try {
      await Location.startLocationUpdatesAsync(RIDER_LOCATION_TASK, {
        accuracy: Location.Accuracy.High,
        // 15s cadence matches the foreground ping cadence (PING_INTERVAL_MS).
        timeInterval: 15_000,
        distanceInterval: 30,
        foregroundService: {
          notificationTitle: 'Faltu Rider',
          notificationBody: 'Sharing your location with dispatch for this delivery',
          notificationColor: '#00D1B2',
        },
        showsBackgroundLocationIndicator: true,
      });
      logGps('background_started');
      return true;
    } catch (e) {
      if (!isForegroundStartRefused(e)) throw e;
      // Cold start: expo's foreground flag is set by OnActivityEntersForeground,
      // which fires BEFORE the JS bundle loads — so the first start is refused
      // ("Foreground service cannot be started when the application is in the
      // background"). Fall back to the background-permission path so the
      // delivery is tracked from the first second; the notification arrives
      // after the next foreground transition.
      logGps('background_start_without_notification');
      await Location.startLocationUpdatesAsync(RIDER_LOCATION_TASK, {
        accuracy: Location.Accuracy.High,
        timeInterval: 15_000,
        distanceInterval: 30,
      });
      return true;
    }
  } catch (e) {
    const code = typeof e === 'object' && e !== null && 'code' in e ? String((e as { code: unknown }).code) : 'unknown';
    logGps('background_start_failed', { code, message: e instanceof Error ? e.message.split('\n')[0].slice(0, 60) : 'unknown' });
    return false;
  }
}

/** Stop the service (delivery finished, or the rider went offline). */
export async function stopBackgroundLocation(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const Location = await import('expo-location');
    if (!(await Location.hasStartedLocationUpdatesAsync(RIDER_LOCATION_TASK))) return;
    await Location.stopLocationUpdatesAsync(RIDER_LOCATION_TASK);
    logGps('background_stopped');
  } catch {
    // best effort — the service is stopped by the OS when the app is killed
  }
}
