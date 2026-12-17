/**
 * SecureAuthProvider — wraps AuthProvider with SecureStore persistence + auto-refresh.
 * AD-02: opaque access and refresh credentials persisted to expo-secure-store.
 * AD-03: this provider rotates the opaque session through POST /auth/refresh.
 *
 * Also owns the ApiClient singleton — initializes it once with a stable getToken
 * that reads from React state at call time (not at client-creation time).
 */
import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { useAuth } from '../hooks/useAuth';
import { initApiClient, noteSessionIdentity, bumpSessionGeneration, setOnUnauthorized } from '../infrastructure/apiClient';
import { apiBaseUrl } from '../config/apiBaseUrl';
import { clearCachedOrders } from './recentOrdersCache';
import { clearRecentSearches } from './recentSearches';
import { logEvent } from '../observability/logger';

const TOKEN_KEY = 'faltu_auth_token';
const REFRESH_KEY = 'faltu_refresh_token';
const PUSH_TOKEN_KEY = 'faltu_push_device_token';
const PENDING_LOGOUT_KEY = 'faltu_pending_logout_revocations';
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24h — server opaque access-session TTL
const REFRESH_BEFORE_MS = 5 * 60 * 1000; // refresh 5 min before expiry
const MAX_PENDING_LOGOUTS = 5;

interface PendingLogoutRevocation {
  accessToken: string;
  refreshToken: string | null;
  deviceToken: string | null;
  expiresAt: number;
}

export interface SecureAuthContextValue {
  token: string;
  buyerId: string | null;
  setToken: (t: string, refreshToken?: string, userId?: string | null) => Promise<void>;
  clearToken: () => Promise<void>;
  loading: boolean;
}

const SecureAuthCtx = createContext<SecureAuthContextValue | null>(null);

// Serialized SecureStore access: concurrent save/clear operations must not
// interleave and corrupt the persisted credential pair (E03.7 session vault).
let storageTail: Promise<unknown> = Promise.resolve();
function serializeStorage<T>(fn: () => Promise<T>): Promise<T> {
  const p = storageTail.then(fn, fn);
  storageTail = p.then(() => undefined, () => undefined);
  return p;
}

async function loadTokens(): Promise<{ token: string | null; refreshToken: string | null }> {
  try {
    const [token, refreshToken] = await Promise.all([
      SecureStore.getItemAsync(TOKEN_KEY),
      SecureStore.getItemAsync(REFRESH_KEY),
    ]);
    return { token, refreshToken };
  } catch {
    return { token: null, refreshToken: null };
  }
}

// Server is authoritative for buyer identity; never admit a persisted token
// without verifying it (and its buyer role) against /me.
async function verifyRestoredSession(token: string): Promise<{ ok: boolean; userId: string | null }> {
  try {
    const res = await fetch(`${apiBaseUrl()}/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return { ok: false, userId: null };
    const data = (await res.json()) as { sub?: unknown; role?: unknown };
    const ok = typeof data.sub === 'string' && data.sub.length > 0 && data.role === 'buyer';
    return { ok, userId: ok ? String(data.sub) : null };
  } catch {
    return { ok: false, userId: null };
  }
}

async function saveTokens(
  token: string,
  refreshToken?: string,
  guard?: () => boolean,
): Promise<void> {
  return serializeStorage(async () => {
    // Checked inside the serialized section: a superseded write must not land
    // after the newer account's write.
    if (guard && !guard()) return;
    await Promise.all([
      SecureStore.setItemAsync(TOKEN_KEY, token),
      refreshToken ? SecureStore.setItemAsync(REFRESH_KEY, refreshToken) : SecureStore.deleteItemAsync(REFRESH_KEY),
    ]);
  });
}

async function clearTokens(guard?: () => boolean): Promise<void> {
  return serializeStorage(async () => {
    if (guard && !guard()) return;
    await Promise.all([
      SecureStore.deleteItemAsync(TOKEN_KEY),
      SecureStore.deleteItemAsync(REFRESH_KEY),
    ]);
  });
}

/**
 * Keep a bounded logout record so an offline sign-out can still revoke the
 * session and its push-token mapping when connectivity returns. Bearer and
 * refresh credentials are stored only in SecureStore and expire from this
 * queue no later than the access-token lifetime (24 hours).
 */
async function queuePendingLogoutRevocation(
  accessToken: string,
  refreshToken: string | null,
  deviceToken: string | null,
): Promise<void> {
  const now = Date.now();
  let pending: PendingLogoutRevocation[] = [];
  try {
    const raw = await SecureStore.getItemAsync(PENDING_LOGOUT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        pending = parsed.filter((item): item is PendingLogoutRevocation =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as PendingLogoutRevocation).accessToken === 'string' &&
          typeof (item as PendingLogoutRevocation).expiresAt === 'number' &&
          (item as PendingLogoutRevocation).expiresAt > now,
        );
      }
    }
  } catch {
    pending = [];
  }
  pending = pending.filter((item) => item.accessToken !== accessToken);
  pending.push({
    accessToken,
    refreshToken,
    deviceToken,
    expiresAt: now + TOKEN_TTL_MS,
  });
  await SecureStore.setItemAsync(
    PENDING_LOGOUT_KEY,
    JSON.stringify(pending.slice(-MAX_PENDING_LOGOUTS)),
  );
}

export async function flushPendingLogoutRevocations(): Promise<boolean> {
  let pending: PendingLogoutRevocation[] = [];
  const now = Date.now();
  let raw: string | null;
  try {
    raw = await SecureStore.getItemAsync(PENDING_LOGOUT_KEY);
  } catch {
    // A transient secure-storage read failure must not destroy a retry record.
    return false;
  }
  if (!raw) return true;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      pending = parsed.filter((item): item is PendingLogoutRevocation =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as PendingLogoutRevocation).accessToken === 'string' &&
        typeof (item as PendingLogoutRevocation).expiresAt === 'number' &&
        (item as PendingLogoutRevocation).expiresAt > now,
      );
    }
  } catch {
    // Invalid records are discarded; credentials are never retained indefinitely.
    await SecureStore.deleteItemAsync(PENDING_LOGOUT_KEY).catch(() => undefined);
    return true;
  }

  const remaining: PendingLogoutRevocation[] = [];
  for (const item of pending) {
    try {
      const res = await fetch(`${apiBaseUrl()}/auth/logout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${item.accessToken}`,
        },
        body: JSON.stringify({
          ...(item.refreshToken ? { token: item.refreshToken } : {}),
          ...(item.deviceToken ? { deviceToken: item.deviceToken } : {}),
        }),
      });
      // A 401 means the old session is already expired/revoked. The
      // next authenticated account can safely claim the unique device token.
      if (!res.ok && res.status !== 401) remaining.push(item);
    } catch {
      remaining.push(item);
    }
  }
  try {
    if (remaining.length > 0) {
      await SecureStore.setItemAsync(PENDING_LOGOUT_KEY, JSON.stringify(remaining));
    } else {
      await SecureStore.deleteItemAsync(PENDING_LOGOUT_KEY);
    }
  } catch {
    return false;
  }
  return remaining.length === 0;
}

export function SecureAuthProvider({ children }: { children: React.ReactNode }) {
  const { token: parentToken, setToken: parentSetToken } = useAuth();
  const [loading, setLoading] = useState(true);
  const [buyerId, setBuyerId] = useState<string | null>(null);
  const buyerIdRef = useRef<string | null>(buyerId);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshTokenRef = useRef<string | null>(null);
  // One refresh flight per initiating session token: concurrent 401s must not
  // burn a single-use refresh credential twice, and a flight started by a
  // retired session must not be shared with the live one.
  const refreshInFlightRef = useRef<{ key: string | null; promise: Promise<void> } | null>(null);
  // Synchronous lifecycle epoch: incremented before any awaited storage or
  // network work so a refresh completion cannot publish or persist into a
  // newer account. Independent of opaque credential rotation.
  const sessionEpochRef = useRef(0);

  // Stable getToken that reads the LATEST token via ref — a plain closure would
  // capture the first render's null token and keep every API call unauthenticated.
  const tokenRef = useRef<string | null>(parentToken);
  const getToken = () => tokenRef.current;

  useLayoutEffect(() => {
    // Publish a replacement login at the same commit boundary as the UI.
    // Also retire requests started while the old login was being revoked.
    // A verified refresh already published its token synchronously.
    if (tokenRef.current !== parentToken) bumpSessionGeneration();
    tokenRef.current = parentToken;
    buyerIdRef.current = buyerId;
    noteSessionIdentity(buyerId);
  }, [parentToken, buyerId]);

  useEffect(() => {
    if (!parentToken || buyerId) return;
    let live = true;
    const epoch = sessionEpochRef.current;
    void verifyRestoredSession(parentToken).then((verified) => {
      if (live && verified.ok && sessionEpochRef.current === epoch && tokenRef.current === parentToken) {
        setBuyerId(verified.userId);
      }
    });
    return () => { live = false; };
  }, [parentToken, buyerId]);

  useEffect(() => {
    initApiClient(getToken);
    setOnUnauthorized(() => refreshAccessToken('unauthorized'));
    return () => { setOnUnauthorized(null); };
  }, []);

  useEffect(() => {
    // Retry any offline logout before the notification provider can register a
    // restored account on this physical installation.
    void flushPendingLogoutRevocations().catch(() => false);
    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void flushPendingLogoutRevocations().catch(() => false);
    });
    let done = false;
    const restoreEpoch = sessionEpochRef.current;
    const finish = async (token: string | null, refreshToken: string | null) => {
      if (done || sessionEpochRef.current !== restoreEpoch) return;
      // Verify the restored token against the server before admitting it.
      // A token that fails /me (expired, revoked, restricted account) is
      // cleared instead of being silently admitted (E03.7 buyer-session).
      let admittedToken: string | null = token;
      let admittedRefresh: string | null = refreshToken;
      let admittedBuyerId: string | null = null;
      if (token) {
        const verified = await verifyRestoredSession(token);
        if (done || sessionEpochRef.current !== restoreEpoch) return;
        if (!verified.ok) {
          admittedToken = null;
          admittedRefresh = null;
          await clearTokens(() => sessionEpochRef.current === restoreEpoch).catch(() => undefined);
        } else {
          admittedBuyerId = verified.userId;
        }
      }
      if (done || sessionEpochRef.current !== restoreEpoch) return; // timeout or a new login
      done = true;
      if (admittedToken) {
        parentSetToken(admittedToken);
        // No cookie teardown on launch: revoking the restored token's session
        // would kill the session we just restored (the API then answers 401
        // and the app signs the buyer out on every cold start).
      }
      setBuyerId(admittedBuyerId);
      if (admittedRefresh) refreshTokenRef.current = admittedRefresh;
      setLoading(false);
    };
    void loadTokens().then(({ token, refreshToken }) => { void finish(token, refreshToken); });
    // ponytail: SecureStore can hang on a cold emulator; don't block Home forever
    const t = setTimeout(() => { void finish(null, null); }, 1500);
    return () => {
      clearTimeout(t);
      appStateSubscription.remove();
    };
  }, []);

  useEffect(() => {
    if (!parentToken) return;
    if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    refreshTimerRef.current = setTimeout(() => {
      void refreshAccessToken('proactive');
    }, Math.max(TOKEN_TTL_MS - REFRESH_BEFORE_MS, 0));
    return () => { if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current); };
  }, [parentToken]);

  /**
   * `unauthorized` — the API just rejected the current token (expired/invalid):
   * the session is dead unless a refresh token revives it, so end it and gate
   * the UI to sign-in instead of leaving the app stuck calling with a dead JWT.
   * `proactive` — timer wake-up before nominal expiry: with no refresh token
   * there is nothing to renew, but the access token is still valid until the
   * server says otherwise, so the session must survive.
   */
  function refreshAccessToken(reason: 'proactive' | 'unauthorized'): Promise<void> {
    const startedToken = tokenRef.current;
    const inFlight = refreshInFlightRef.current;
    if (inFlight && inFlight.key === startedToken) return inFlight.promise;
    const promise = runRefresh(reason, startedToken).finally(() => {
      if (refreshInFlightRef.current?.promise === promise) refreshInFlightRef.current = null;
    });
    refreshInFlightRef.current = { key: startedToken, promise };
    return promise;
  }

  async function runRefresh(reason: 'proactive' | 'unauthorized', startedToken: string | null): Promise<void> {
    const epoch = sessionEpochRef.current;
    const rt = refreshTokenRef.current;
    if (rt) {
      try {
        const res = await fetch(`${apiBaseUrl()}/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: rt }),
        });
        if (!res.ok) throw new Error(`refresh ${res.status}`);
        const { token, refreshToken, userId, role } = await res.json() as {
          token: string; refreshToken: string | null; userId?: unknown; role?: unknown;
        };
        if (typeof token !== 'string' || !token || (role !== undefined && role !== 'buyer') ||
            (userId !== undefined && (typeof userId !== 'string' || !userId ||
              (buyerIdRef.current && userId !== buyerIdRef.current)))) {
          throw new Error('Invalid buyer refresh identity');
        }
        // The session that started this refresh may have been replaced (account
        // switch, sign-out) while the request was in flight. Its result belongs
        // to the retired session and must not overwrite the live one.
        if (tokenRef.current !== startedToken || sessionEpochRef.current !== epoch) return;
        // Refresh tokens are single-use: the server consumed rt and issued a
        // replacement, so save the new one — keeping rt strands the session.
        // Check and call in the same tick: a logout/account switch either
        // happens before this write (and is seen here) or queues its own
        // serialized storage operation after it.
        if (sessionEpochRef.current !== epoch) return;
        await saveTokens(token, refreshToken ?? rt, () => sessionEpochRef.current === epoch);
        // A delayed SecureStore completion must not resurrect the retired
        // session after logout/account switch changed the epoch.
        if (tokenRef.current !== startedToken || sessionEpochRef.current !== epoch) return;
        // The API client retries as soon as this promise resolves. React may
        // commit parentSetToken on a later tick.
        tokenRef.current = token;
        refreshTokenRef.current = refreshToken ?? rt;
        if (typeof userId === 'string' && userId) setBuyerId(userId);
        parentSetToken(token);
        return;
      } catch {
        // refresh failed — fall through: clear tokens, require re-login
      }
    } else if (reason === 'proactive' || !tokenRef.current) {
      return;
    }
    if (tokenRef.current !== startedToken || sessionEpochRef.current !== epoch) return;
    await endSession('unauthorized');
  }

  async function endSession(reason: 'logout' | 'unauthorized'): Promise<void> {
    // Retire the logical session synchronously, before any awaited storage or
    // network work, so an in-flight refresh cannot publish into it.
    const epoch = ++sessionEpochRef.current;
    bumpSessionGeneration();
    const dying = tokenRef.current;
    if (dying) {
      const deviceToken = await SecureStore.getItemAsync(PUSH_TOKEN_KEY).catch(() => null);
      await queuePendingLogoutRevocation(
        dying,
        refreshTokenRef.current,
        deviceToken,
      ).catch(() => undefined);
      // Do not hold the UI on a network request. The saved queue retries on
      // resume, cold start and before the next account signs in.
      void flushPendingLogoutRevocations().catch(() => false);
    }
    await clearTokens(() => sessionEpochRef.current === epoch);
    // A new sign-in started while the old session was being torn down; it owns
    // the live state and storage now.
    if (sessionEpochRef.current !== epoch) return;
    refreshTokenRef.current = null;
    tokenRef.current = null;
    setBuyerId(null);
    parentSetToken('');
    clearCachedOrders();
    // Search history is device-global storage — never hand buyer A's queries
    // to buyer B (same account-switch boundary as the cart and order caches).
    void clearRecentSearches();
    if (reason === 'logout') logEvent('logout_completed', {});
  }

  async function setToken(t: string, refreshToken?: string, userId?: string | null): Promise<void> {
    const previous = tokenRef.current;
    // Two sign-ins can race even when there is no previous credential.
    const writeEpoch = ++sessionEpochRef.current;
    bumpSessionGeneration();
    if (previous && previous !== t) {
      const deviceToken = await SecureStore.getItemAsync(PUSH_TOKEN_KEY).catch(() => null);
      await queuePendingLogoutRevocation(
        previous,
        refreshTokenRef.current,
        deviceToken,
      ).catch(() => undefined);
      await flushPendingLogoutRevocations().catch(() => false);
    } else {
      await flushPendingLogoutRevocations().catch(() => false);
    }
    await saveTokens(t, refreshToken, () => sessionEpochRef.current === writeEpoch);
    // A newer account/sign-out superseded this write while SecureStore was
    // completing; do not publish the stale credential into the live session.
    if (sessionEpochRef.current !== writeEpoch) return;
    // Access-only sign-in starts a new session: the previous account's refresh
    // credential must not survive it.
    refreshTokenRef.current = refreshToken ?? null;
    setBuyerId(userId || null);
    setLoading(false);
    // No session-cookie teardown here: the server revokes the session id
    // carried by the presented token, so calling /auth/logout with the NEW
    // token killed the session this call just created (every API call after
    // it answered 401 and the app signed itself out). The old cookie cannot
    // outlive the new one anyway — the login response overwrites the jar
    // entry with the same cookie name.
    parentSetToken(t);
  }

  async function clearToken(): Promise<void> {
    await endSession('logout');
  }

  return (
    <SecureAuthCtx.Provider value={{ token: parentToken, buyerId, setToken, clearToken, loading }}>
      {children}
    </SecureAuthCtx.Provider>
  );
}

export function useBuyerId(): string | null {
  const ctx = useContext(SecureAuthCtx);
  return ctx?.buyerId ?? null;
}

export function useSecureAuth(): SecureAuthContextValue {
  const ctx = useContext(SecureAuthCtx);
  if (!ctx) throw new Error('useSecureAuth must be used inside SecureAuthProvider');
  return ctx;
}
