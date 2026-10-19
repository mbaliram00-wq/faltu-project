/**
 * API wiring + token persistence. Token lives in memory, mirrored to
 * localStorage on web and expo-secure-store on native (AD-02).
 */
import { ApiError, createApiClient, type FaltuApiClient } from '@faltu/api-client';

// Direct member access: Expo inlines `process.env.EXPO_PUBLIC_*` at build time.
// `process.env?.X` (optional chaining) is not matched by that transform.
export const API_BASE = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:3000';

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
export async function requestRiderOtp(phone: string): Promise<void> {
  const res = await fetch(`${API_BASE}/auth/otp/send`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ phone }),
  });
  const body = (await res.json().catch(() => null)) as
    | { ok?: boolean; error?: { message?: string } }
    | null;
  if (!res.ok || !body?.ok) throw new Error(body?.error?.message ?? `HTTP ${res.status}`);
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

export async function loadToken(): Promise<string> {
  const web = webStore();
  if (web) {
    try {
      return web.getItem(TOKEN_KEY) ?? '';
    } catch {
      return '';
    }
  }
  try {
    return (await (await nativeStore())?.getItemAsync(TOKEN_KEY)) ?? '';
  } catch {
    return '';
  }
}

export async function saveToken(token: string): Promise<void> {
  const web = webStore();
  if (web) {
    try {
      web.setItem(TOKEN_KEY, token);
    } catch {
      /* storage unavailable — token stays in memory only */
    }
    return;
  }
  try {
    await (await nativeStore())?.setItemAsync(TOKEN_KEY, token);
  } catch {
    /* keychain unavailable — token stays in memory only */
  }
}

export async function clearToken(): Promise<void> {
  const web = webStore();
  if (web) {
    try {
      web.removeItem(TOKEN_KEY);
    } catch {
      /* ignore */
    }
    return;
  }
  try {
    await (await nativeStore())?.deleteItemAsync(TOKEN_KEY);
  } catch {
    /* ignore */
  }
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

export function createClient(getToken: () => string | null): FaltuApiClient {
  return createApiClient({ baseUrl: API_BASE, getToken });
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

export async function getDevicePosition(opts?: { requestIfDenied?: boolean }): Promise<{ lat: number; lng: number }> {
  const Location = await import('expo-location');
  // Ask once, when the OS has not been asked yet. Re-requesting on every ping
  // pops the permission dialog mid-shift (the ping cadence is 15s) and blocks
  // the whole screen — the rider's next action matters more than a re-ask.
  // `requestIfDenied` is the explicit rider intent behind "Enable location".
  let { status } = await Location.getForegroundPermissionsAsync();
  if (status !== 'granted' && (status !== 'denied' || opts?.requestIfDenied)) {
    status = (await Location.requestForegroundPermissionsAsync()).status;
  }
  if (status !== 'granted') throw new Error('Location permission denied');
  const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
  return { lat: loc.coords.latitude, lng: loc.coords.longitude };
}

export interface LocationReadiness {
  permission: 'granted' | 'denied' | 'undetermined';
  gpsEnabled: boolean;
}

/**
 * Readiness probe used BEFORE going online: permission + GPS switch, no
 * position request (acquiring a fix is a separate, observable step so the UI
 * can show "Finding GPS…" instead of a silent spinner).
 */
export async function checkLocationReadiness(): Promise<LocationReadiness> {
  const Location = await import('expo-location');
  const { status } = await Location.getForegroundPermissionsAsync();
  const permission: LocationReadiness['permission'] =
    status === 'granted' ? 'granted' : status === 'denied' ? 'denied' : 'undetermined';
  let gpsEnabled = true;
  try {
    gpsEnabled = await Location.hasServicesEnabledAsync();
  } catch {
    // Web has no GPS switch — treat as enabled (browser geolocation applies).
    gpsEnabled = true;
  }
  return { permission, gpsEnabled };
}
