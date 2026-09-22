/**
 * API wiring + token persistence. Token lives in memory, mirrored to
 * localStorage when the runtime provides it (Expo web). No new deps.
 */
import { ApiError, createApiClient, type FaltuApiClient } from '@faltu/api-client';

export const API_BASE =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_API_URL) || 'http://localhost:3000';

/**
 * Phase 4 proof-of-delivery + COD surfaces are opt-in: the rider app is a
 * delivery tool first, and the backend endpoints exist independently.
 */
export const ENABLE_COD_PROOF =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_ENABLE_COD_PROOF) === 'true';

const TOKEN_KEY = 'faltu_rider_token';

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

export function readToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? '';
  } catch {
    return '';
  }
}

export function writeToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    /* storage unavailable — token stays in memory only */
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

export async function getDevicePosition(): Promise<{ lat: number; lng: number }> {
  const Location = await import('expo-location');
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') throw new Error('Location permission denied');
  const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
  return { lat: loc.coords.latitude, lng: loc.coords.longitude };
}
