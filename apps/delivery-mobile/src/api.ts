/**
 * API wiring + token persistence. Token lives in memory, mirrored to
 * localStorage on web and expo-secure-store on native (AD-02).
 */
import { ApiError, createApiClient, type FaltuApiClient } from '@faltu/api-client';

// Direct member access: Expo inlines `process.env.EXPO_PUBLIC_*` at build time.
// `process.env?.X` (optional chaining) is not matched by that transform.
const _deliveryApiUrl = process.env.EXPO_PUBLIC_API_URL;
if (!_deliveryApiUrl && typeof __DEV__ !== 'undefined' && __DEV__ === false && process.env.NODE_ENV !== 'test') {
  throw new Error('EXPO_PUBLIC_API_URL is required for production builds');
}
export const API_BASE = _deliveryApiUrl || 'http://localhost:3000';

/**
 * ws-gateway base. Defaults to the API host on the gateway port (3001) —
 * override with EXPO_PUBLIC_WS_URL when the gateway lives elsewhere.
 */
export const WS_BASE =
  process.env.EXPO_PUBLIC_WS_URL ||
  API_BASE.replace(/^http/, 'ws').replace(/:3000(\/|$)/, ':3001$1');

/**
 * Phase 4 proof-of-delivery + COD surfaces. On by default — a rider app that
 * cannot prove delivery or collect cash is not shippable; set the flag to
 * 'false' only for a prepaid-only deployment.
 */
export const ENABLE_COD_PROOF = process.env.EXPO_PUBLIC_ENABLE_COD_PROOF !== 'false';

/**
 * App version shown in Profile → About. Kept in sync with app.json `version`
 * (no expo-constants dependency for a single string the build owns).
 */
export const APP_VERSION = '0.1.0';

const TOKEN_KEY = 'faltu_rider_token';
const LOCALE_KEY = 'faltu_rider_locale';
/** The delivery the rider was working — restored after an OS kill. */
const ACTIVE_ORDER_KEY = 'faltu_rider_active_order';
/** Exact COD attempts survive process death until the server confirms the key. */
const COD_ATTEMPTS_KEY = 'faltu_rider_cod_attempts';

export interface StoredCodAttempt {
  idempotencyKey: string;
  amountPaisa: number;
  method: 'CASH' | 'UPI';
  /** Authenticated rider who recorded the receipt. Legacy ownerless attempts require ops recovery. */
  actorId?: string;
  createdAt: number;
}

/** Seed rider + store ids (packages/db/prisma/seed-ids.ts) — dev sign-in only. */
const SEED_RIDER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SEED_STORE_ID = '22222222-2222-4222-8222-222222222222';

/**
 * Local-only: mint a rider JWT from `POST /auth/dev-login` (monolith needs
 * AUTH_DEV_LOGIN=1; the endpoint is dead in production).
 */
export async function devLogin(): Promise<string> {
  const res = await fetch(`${API_BASE}/auth/dev-login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ userId: SEED_RIDER_ID, role: 'rider', storeId: SEED_STORE_ID }),
  });
  const body = (await res.json().catch(() => null)) as
    | { token?: string; error?: { message?: string } }
    | null;
  if (!res.ok || !body?.token) throw new Error(body?.error?.message ?? `HTTP ${res.status}`);
  return body.token;
}

/**
 * Swiggy Partner-style phone + SMS OTP sign-in (role=rider), reusing the
 * monolith's /auth/otp/* endpoints — same contract as the partner app.
 */
export async function requestRiderOtp(phone: string): Promise<{ resendAfter: number; otpLength: number }> {
  const res = await fetch(`${API_BASE}/auth/otp/send`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ phone, role: 'rider' }),
  });
  const body = (await res.json().catch(() => null)) as
    | { ok?: boolean; resendAfter?: number; otpLength?: number; error?: { message?: string } }
    | null;
  if (!res.ok || !body?.ok) throw new Error(body?.error?.message ?? `HTTP ${res.status}`);
  return { resendAfter: body.resendAfter ?? 60, otpLength: body.otpLength ?? 6 };
}

export async function verifyRiderOtp(phone: string, otp: string): Promise<string> {
  const res = await fetch(`${API_BASE}/auth/otp/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ phone, code: otp, role: 'rider' }),
  });
  const body = (await res.json().catch(() => null)) as
    | { token?: string; error?: { message?: string } }
    | null;
  if (!res.ok || !body?.token) throw new Error(body?.error?.message ?? `HTTP ${res.status}`);
  return body.token;
}

/**
 * Server-side sign-out. The dev-login response also sets a session cookie in
 * the device cookie jar; skipping this leaves that cookie behind, and the next
 * unauthenticated POST (the next dev sign-in) then fails the CSRF guard.
 * Best-effort: a failed call must not trap the rider on the device.
 */
export async function serverLogout(token: string): Promise<void> {
  try {
    await fetch(`${API_BASE}/auth/logout`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  } catch {
    // best-effort — local session clear is the authoritative device action
  }
}

/**
 * Token persistence. Web keeps it in localStorage; native uses the OS keychain
 * via expo-secure-store (same policy as buyer-mobile, AD-02). Both paths are
 * best-effort — the in-memory copy is always authoritative for the session.
 */
async function nativeStore(): Promise<{
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
} | null> {
  try {
    return await import('expo-secure-store');
  } catch {
    return null;
  }
}

function webStore(): { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void } | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export const VEHICLES = ['bike', 'ev-bike', 'scooter', 'ev-scooter', 'car', 'ev-car'] as const;
export type RiderVehicle = (typeof VEHICLES)[number];

interface RiderSession { token: string; riderId?: string }

/** Headless GPS uses the same credential and server-verified rider ID.
 * Earlier builds stored a bare token, which still authenticates unchanged. */
export async function loadRiderSession(): Promise<RiderSession> {
  const raw = await readStored(TOKEN_KEY);
  if (!raw || !raw.startsWith('{')) return { token: raw ?? '' };
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed?.token === 'string' && typeof parsed.riderId === 'string') {
      return { token: parsed.token, riderId: parsed.riderId };
    }
  } catch {
    // A torn session record cannot authenticate a rider.
  }
  return { token: '' };
}

let sessionWrite = Promise.resolve();
export function saveToken(token: string, riderId: string): Promise<void> {
  sessionWrite = sessionWrite.then(() => writeStored(TOKEN_KEY, JSON.stringify({ token, riderId })));
  return sessionWrite;
}

export function clearToken(): Promise<void> {
  sessionWrite = sessionWrite.then(() => removeStored(TOKEN_KEY));
  return sessionWrite;
}

export async function loadVehicle(riderId?: string): Promise<RiderVehicle | undefined> {
  if (!riderId) return undefined;
  const raw = await readStored(`faltu_rider_vehicle.${riderId}`);
  return VEHICLES.find((v) => v === raw);
}

// Vehicle edits only touch this rider's preference, including from another tab.
let vehicleWrite = Promise.resolve();
export function saveVehicle(riderId: string, vehicle?: RiderVehicle): Promise<void> {
  const key = `faltu_rider_vehicle.${riderId}`;
  vehicleWrite = vehicleWrite.then(() => vehicle ? writeStored(key, vehicle) : removeStored(key));
  return vehicleWrite;
}

/** Persisted UI locale (same storage policy as the token, minus the keychain). */
export async function loadLocalePref(): Promise<string | null> {
  const web = webStore();
  if (web) {
    try {
      return web.getItem(LOCALE_KEY);
    } catch {
      return null;
    }
  }
  try {
    return (await (await nativeStore())?.getItemAsync(LOCALE_KEY)) ?? null;
  } catch {
    return null;
  }
}

export async function saveLocalePref(locale: string): Promise<void> {
  const web = webStore();
  if (web) {
    try {
      web.setItem(LOCALE_KEY, locale);
    } catch {
      /* ignore */
    }
    return;
  }
  try {
    await (await nativeStore())?.setItemAsync(LOCALE_KEY, locale);
  } catch {
    /* ignore */
  }
}

/**
 * Active-delivery recovery: which order the rider was working before the OS
 * killed the app. Not a secret, but device-private — same store as the session,
 * so signing out forgets it.
 */
/**
 * Pending COD request tuples are stored before the POST is sent. The same key,
 * amount and tender must survive an OS kill so the next process can replay the
 * exact operation instead of creating a second collection.
 */
async function readStoredChecked(key: string): Promise<string | null> {
  try {
    const web = webStore();
    if (web) return web.getItem(key);
    const store = await nativeStore();
    if (!store) throw new Error('Secure store module is unavailable');
    return await store.getItemAsync(key);
  } catch {
    throw Object.assign(new Error('Secure COD recovery storage is unavailable. Do not collect COD until storage is restored.'), {
      code: 'COD_ATTEMPT_STORAGE_UNAVAILABLE',
    });
  }
}

export async function loadCodAttempts(): Promise<Record<string, StoredCodAttempt>> {
  const raw = await readStoredChecked(COD_ATTEMPTS_KEY);
  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    throw Object.assign(new Error('Saved COD recovery data is unreadable. Do not collect COD again until it is reconciled.'), {
      code: 'COD_ATTEMPT_STORAGE_CORRUPT',
    });
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw Object.assign(new Error('Saved COD recovery data is invalid. Do not collect COD again until it is reconciled.'), {
      code: 'COD_ATTEMPT_STORAGE_CORRUPT',
    });
  }
  const entries = Object.entries(parsed as Record<string, unknown>);
  if (entries.length > 100) {
    throw Object.assign(new Error('Too many unresolved COD attempts are stored. Contact operations before collecting more COD.'), {
      code: 'COD_ATTEMPT_STORAGE_CORRUPT',
    });
  }
  const attempts: Record<string, StoredCodAttempt> = {};
  for (const [orderId, value] of entries) {
    if (!value || typeof value !== 'object') {
      throw Object.assign(new Error('Saved COD recovery data is invalid.'), { code: 'COD_ATTEMPT_STORAGE_CORRUPT' });
    }
    const v = value as Record<string, unknown>;
    if (
      typeof orderId !== 'string' || orderId.length === 0 ||
      typeof v['idempotencyKey'] !== 'string' || !/^[A-Za-z0-9._:-]{8,128}$/.test(v['idempotencyKey']) ||
      typeof v['amountPaisa'] !== 'number' || !Number.isSafeInteger(v['amountPaisa']) || v['amountPaisa'] <= 0 ||
      (v['method'] !== 'CASH' && v['method'] !== 'UPI') ||
      (v['actorId'] !== undefined && (typeof v['actorId'] !== 'string' || !v['actorId'].trim())) ||
      typeof v['createdAt'] !== 'number' || !Number.isFinite(v['createdAt'])
    ) {
      throw Object.assign(new Error('Saved COD recovery data is invalid.'), { code: 'COD_ATTEMPT_STORAGE_CORRUPT' });
    }
    attempts[orderId] = {
      idempotencyKey: v['idempotencyKey'],
      amountPaisa: v['amountPaisa'],
      method: v['method'],
      ...(typeof v['actorId'] === 'string' ? { actorId: v['actorId'] } : {}),
      createdAt: v['createdAt'],
    };
  }
  return attempts;
}

async function writeStoredChecked(key: string, value: string): Promise<void> {
  try {
    const web = webStore();
    if (web) {
      web.setItem(key, value);
      if (web.getItem(key) !== value) {
        throw Object.assign(new Error('Could not confirm COD recovery storage.'), {
          code: 'COD_ATTEMPT_STORAGE_UNAVAILABLE',
        });
      }
      return;
    }

    const store = await nativeStore();
    if (!store) {
      throw Object.assign(new Error('Secure COD recovery storage is unavailable.'), {
        code: 'COD_ATTEMPT_STORAGE_UNAVAILABLE',
      });
    }
    await store.setItemAsync(key, value);
    if ((await store.getItemAsync(key)) !== value) {
      throw Object.assign(new Error('Could not confirm secure COD recovery storage.'), {
        code: 'COD_ATTEMPT_STORAGE_UNAVAILABLE',
      });
    }
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: unknown }).code === 'COD_ATTEMPT_STORAGE_UNAVAILABLE'
    ) {
      throw error;
    }
    // Normalize native Keychain/SecureStore and browser storage exceptions.
    // Callers must receive one stable code and must not send the COD POST.
    throw Object.assign(new Error('COD recovery storage is unavailable. No collection request was sent.'), {
      code: 'COD_ATTEMPT_STORAGE_UNAVAILABLE',
    });
  }
}

export async function saveCodAttempt(orderId: string, attempt: StoredCodAttempt): Promise<void> {
  const attempts = await loadCodAttempts();
  attempts[orderId] = attempt;
  if (Object.keys(attempts).length > 100) {
    throw Object.assign(new Error('Too many unresolved COD attempts are stored. Contact operations before collecting more COD.'), {
      code: 'COD_ATTEMPT_STORAGE_CORRUPT',
    });
  }
  await writeStoredChecked(COD_ATTEMPTS_KEY, JSON.stringify(attempts));
}

/** Best-effort after a confirmed server receipt; a stale key is safe to re-check. */
export async function clearCodAttempt(orderId: string): Promise<void> {
  const attempts = await loadCodAttempts();
  delete attempts[orderId];
  if (Object.keys(attempts).length === 0) {
    await removeStored(COD_ATTEMPTS_KEY);
    return;
  }
  await writeStoredChecked(COD_ATTEMPTS_KEY, JSON.stringify(attempts));
}

export async function loadActiveOrder(): Promise<string | null> {
  return readStored(ACTIVE_ORDER_KEY);
}

export async function saveActiveOrder(orderId: string | null): Promise<void> {
  if (orderId) await writeStored(ACTIVE_ORDER_KEY, orderId);
  else await removeStored(ACTIVE_ORDER_KEY);
}

async function readStored(key: string): Promise<string | null> {
  const web = webStore();
  if (web) {
    try {
      return web.getItem(key);
    } catch {
      return null;
    }
  }
  try {
    return (await (await nativeStore())?.getItemAsync(key)) ?? null;
  } catch {
    return null;
  }
}

async function writeStored(key: string, value: string): Promise<void> {
  const web = webStore();
  if (web) {
    try {
      web.setItem(key, value);
    } catch {
      /* storage unavailable — state stays in memory only */
    }
    return;
  }
  try {
    await (await nativeStore())?.setItemAsync(key, value);
  } catch {
    /* keychain unavailable — state stays in memory only */
  }
}

async function removeStored(key: string): Promise<void> {
  const web = webStore();
  if (web) {
    try {
      web.removeItem(key);
    } catch {
      /* ignore */
    }
    return;
  }
  try {
    await (await nativeStore())?.deleteItemAsync(key);
  } catch {
    /* ignore */
  }
}

export function createClient(getToken: () => string | null, getSupportActor?: () => string | null): FaltuApiClient {
  return createApiClient({
    baseUrl: API_BASE, getToken, getSupportActor,
    supportRetryStore: () => import('expo-secure-store'),
  });
}
export function errorCode(e: unknown): string | undefined {
  if (e instanceof ApiError) return e.code;
  // fetch() network failure surfaces as TypeError — map to the NETWORK copy.
  if (e instanceof TypeError) return 'NETWORK';
  return undefined;
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * expo-location works on both native (real GPS) and web (browser geolocation
 * under the hood), so there is no separate code path. canUseDeviceLocation
 * returns true unconditionally — the runtime itself throws when unavailable.
 */
export function canUseDeviceLocation(): boolean {
  return true;
}

/**
 * One-shot fix cap. expo-location's `getCurrentPositionAsync` has no timeout:
 * with GPS off or no fix (indoor, airplane) it can hang forever, and the hung
 * promise is why the rider sees "Location unavailable" with nothing sent.
 * 30s: a first fix indoors can legitimately take 30–60s (cold GPS, no AGPS
 * network assist); steady-state fixes answer in <3s, so the cap only ever
 * touches the pathological case. Fail loud at 30s, never hang silently.
 */
export const GPS_FIX_TIMEOUT_MS = 30_000;

/** Typed GPS failure codes — `useRiderData.fail` maps them via errorCopy(). */
export const GPS_DISABLED_CODE = 'GPS_DISABLED';
export const GPS_TIMEOUT_CODE = 'GPS_TIMEOUT';
/** The OS is up but cannot hand over a position right now (no fix / no provider). */
export const LOCATION_UNAVAILABLE_CODE = 'LOCATION_UNAVAILABLE';

export interface DevicePositionError extends Error {
  code?: string;
  canAskAgain?: boolean;
}

/**
 * expo-location's native error codes (Android LocationExceptions.kt) mapped
 * onto app states. Unmapped native codes leak raw strings to the rider
 * ("Current location is unavailable. Make sure that location services are
 * enabled") — that is the message the field report quoted, so it gets a
 * state of its own instead of generic copy.
 */
const NATIVE_UNAVAILABLE_CODES = new Set([
  'ERR_CURRENT_LOCATION_IS_UNAVAILABLE',
  'ERR_LOCATION_UNAVAILABLE',
  'ERR_LOCATION_UNKNOWN',
  'ERR_LOCATION_SETTINGS_UNSATISFIED',
  'ERR_LOCATION_REQUEST_CANCELLED',
  'ERR_LOCATION_REQUEST_REJECTED',
]);

/** Normalise a native location error into an app code. */
export function normalizeLocationError(e: unknown): DevicePositionError {
  const raw = e as { code?: string; message?: string } | null;
  const code = typeof raw?.code === 'string' ? raw.code : '';
  if (code === GPS_TIMEOUT_CODE || code === GPS_DISABLED_CODE || code === 'LOCATION_PERMISSION') {
    return e as DevicePositionError;
  }
  if (code === 'ERR_LOCATION_UNAUTHORIZED') {
    return Object.assign(new Error('Location permission denied'), {
      code: 'LOCATION_PERMISSION',
    }) as DevicePositionError;
  }
  if (NATIVE_UNAVAILABLE_CODES.has(code)) {
    return Object.assign(new Error(raw?.message ?? 'Current location is unavailable'), {
      code: LOCATION_UNAVAILABLE_CODE,
    }) as DevicePositionError;
  }
  return e as DevicePositionError;
}

/**
 * Only coarse reliability fields are allowed into GPS diagnostics.
 * Exact coordinates, tokens, identifiers and free-form native messages are
 * deliberately excluded. Enable in a dedicated field build with
 * EXPO_PUBLIC_GPS_DIAGNOSTICS=true; production defaults remain silent.
 */
const GPS_DIAGNOSTIC_FIELDS = new Set([
  'status',
  'canAskAgain',
  'accuracyM',
  'latencyMs',
  'fixAgeMs',
  'code',
  'httpStatus',
  'hasData',
  'hasCoords',
  'source',
]);

export function sanitizeGpsDiagnostics(
  data?: Record<string, unknown>,
): Record<string, string | number | boolean | null> | undefined {
  if (!data) return undefined;
  const safe: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(data)) {
    if (!GPS_DIAGNOSTIC_FIELDS.has(key)) continue;
    if (typeof value === 'string') safe[key] = value.slice(0, 80);
    else if (typeof value === 'number' && Number.isFinite(value)) safe[key] = value;
    else if (typeof value === 'boolean' || value === null) safe[key] = value;
  }
  return safe;
}

const GPS_DIAGNOSTICS_ENABLED =
  (typeof __DEV__ !== 'undefined' && __DEV__) ||
  process.env.EXPO_PUBLIC_GPS_DIAGNOSTICS === 'true';

export function logGps(event: string, data?: Record<string, unknown>): void {
  if (!GPS_DIAGNOSTICS_ENABLED) return;
  // eslint-disable-next-line no-console -- opt-in, allow-listed device diagnostics only
  console.log(`[gps] ${event}`, sanitizeGpsDiagnostics(data) ?? '');
}

async function askForegroundPermission(
  Location: typeof import('expo-location'),
  request: boolean,
): Promise<{ status: string; canAskAgain: boolean }> {
  const current = await Location.getForegroundPermissionsAsync();
  // First-ever (undetermined) asks always; a denial re-asks only behind the
  // explicit rider intent ("Enable location") so pings stay silent.
  if (current.status === 'granted' || (current.status === 'denied' && !request) || (current.status !== 'undetermined' && current.status !== 'denied')) {
    return { status: current.status, canAskAgain: current.canAskAgain };
  }
  const asked = await Location.requestForegroundPermissionsAsync();
  return { status: asked.status, canAskAgain: asked.canAskAgain };
}

export interface DevicePositionSample {
  lat: number;
  lng: number;
  /** OS-reported horizontal accuracy radius; null when the provider omits it. */
  accuracyM: number | null;
  /** Original OS fix capture time, not the later HTTP request time. */
  capturedAt: string;
}

export async function getDevicePosition(opts?: {
  requestIfDenied?: boolean;
}): Promise<DevicePositionSample> {
  const Location = await import('expo-location');

  // GPS switch first: with it off, getCurrentPositionAsync hangs (no valid
  // provider) — this is the silent "Location unavailable" failure.
  let servicesOn = true;
  try {
    servicesOn = await Location.hasServicesEnabledAsync();
  } catch {
    // Web has no switch to read — browser geolocation errors apply instead.
  }
  if (!servicesOn) {
    logGps('services_off');
    throw Object.assign(new Error('Device location services are off'), {
      code: GPS_DISABLED_CODE,
    }) as DevicePositionError;
  }

  // Ask once, when the OS has not been asked yet. Re-requesting on every ping
  // pops the permission dialog mid-shift (the ping cadence is 15s) and blocks
  // the whole screen — the rider's next action matters more than a re-ask.
  // `requestIfDenied` is the explicit rider intent behind "Enable location".
  const perm = await askForegroundPermission(Location, opts?.requestIfDenied === true);
  logGps('permission', { status: perm.status, canAskAgain: perm.canAskAgain });
  if (perm.status !== 'granted') {
    throw Object.assign(new Error('Location permission denied'), {
      code: 'LOCATION_PERMISSION',
      canAskAgain: perm.canAskAgain,
    }) as DevicePositionError;
  }

  // No OS "improved accuracy" dialog mid-shift: the off-GPS path is handled
  // above; a dialog popping every 15s while the rider is driving is worse.
  const fixStartedAt = Date.now();
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const fix = await Promise.race([
    Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.High,
      mayShowUserSettingsDialog: false,
    }),
    new Promise<never>((_, reject) => {
      timeoutId = setTimeout(
        () => reject(Object.assign(new Error('GPS fix timed out'), { code: GPS_TIMEOUT_CODE }) as DevicePositionError),
        GPS_FIX_TIMEOUT_MS,
      );
    }),
  ])
    .catch((e) => {
      throw normalizeLocationError(e);
    })
    .finally(() => {
      // Fast fixes are common; do not leave a 30s timer alive after every ping.
      if (timeoutId !== undefined) clearTimeout(timeoutId);
    });

  const { latitude, longitude } = fix.coords;
  const fixTs = (fix as { timestamp?: number }).timestamp;
  const rawCapturedAtMs = typeof fixTs === 'number' && Number.isFinite(fixTs) ? fixTs : Date.now();
  const capturedAtMs = Number.isFinite(new Date(rawCapturedAtMs).getTime()) ? rawCapturedAtMs : Date.now();
  const accuracyM =
    typeof fix.coords.accuracy === 'number' && Number.isFinite(fix.coords.accuracy) && fix.coords.accuracy >= 0
      ? fix.coords.accuracy
      : null;
  const capturedAt = new Date(capturedAtMs).toISOString();
  logGps('fix', {
    accuracyM,
    latencyMs: Date.now() - fixStartedAt,
    fixAgeMs: Date.now() - capturedAtMs,
  });
  return { lat: latitude, lng: longitude, accuracyM, capturedAt };
}

/** Rider-facing recovery for a permanently-denied location prompt. */
export async function openLocationSettings(): Promise<void> {
  try {
    await (await import('react-native')).Linking.openSettings();
  } catch {
    // Web has no settings surface — the copy tells the rider what to do.
  }
}

export interface LocationReadiness {
  permission: 'granted' | 'denied' | 'undetermined';
  gpsEnabled: boolean;
  /** false ⇒ the OS will never prompt again — direct the rider to Settings. */
  canAskAgain: boolean;
}

/**
 * Readiness probe used BEFORE going online: permission + GPS switch, no
 * position request (acquiring a fix is a separate, observable step so the UI
 * can show "Finding GPS…" instead of a silent spinner).
 */
export async function checkLocationReadiness(): Promise<LocationReadiness> {
  const Location = await import('expo-location');
  const { status, canAskAgain } = await Location.getForegroundPermissionsAsync();
  const permission: LocationReadiness['permission'] =
    status === 'granted' ? 'granted' : status === 'denied' ? 'denied' : 'undetermined';
  let gpsEnabled = true;
  try {
    gpsEnabled = await Location.hasServicesEnabledAsync();
  } catch {
    // Web has no GPS switch — treat as enabled (browser geolocation applies).
    gpsEnabled = true;
  }
  return { permission, gpsEnabled, canAskAgain };
}
