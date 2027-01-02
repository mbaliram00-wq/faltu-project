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
import { initApiClient, noteSessionIdentity, setOnUnauthorized } from '../infrastructure/apiClient';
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
/** A hung logout call must not wedge every later flush. */
const LOGOUT_FETCH_TIMEOUT_MS = 10_000;
const RESTORE_READ_TIMEOUT_MS = 2_500;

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

// Serializes every read/modify/write of the pending-logout queue. Without it a
// concurrent enqueue and flush both read the same snapshot and the later write
// silently deletes the other side's records.
let storageTail: Promise<unknown> = Promise.resolve();
function withStorageLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = storageTail.then(fn, fn);
  storageTail = run.then(() => undefined, () => undefined);
  return run;
}

// Serializes token persistence so the last sign-in/clear wins on disk as well
// as in React state when two lifecycle actions interleave.
let tokenStorageTail: Promise<unknown> = Promise.resolve();
function withTokenStorageLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = tokenStorageTail.then(fn, fn);
  tokenStorageTail = run.then(() => undefined, () => undefined);
  return run;
}

function isPendingRecord(item: unknown, now: number): item is PendingLogoutRevocation {
  if (typeof item !== 'object' || item === null) return false;
  const record = item as PendingLogoutRevocation;
  return (
    typeof record.accessToken === 'string' &&
    typeof record.expiresAt === 'number' &&
    record.expiresAt > now &&
    (record.refreshToken === null || typeof record.refreshToken === 'string') &&
    (record.deviceToken === null || typeof record.deviceToken === 'string')
  );
}

/** Exact credential identity — a replacement with new credentials is a new key. */
function pendingRecordKey(record: PendingLogoutRevocation): string {
  return JSON.stringify([record.accessToken, record.refreshToken, record.deviceToken]);
}

/**
 * Parse a stored queue. `null` means the blob is not a queue at all: the caller
 * must fail closed instead of treating corruption as "nothing to revoke".
 */
function parsePendingQueue(raw: string | null, now: number): PendingLogoutRevocation[] | null {
  if (raw === null || raw === '') return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return null;
    return parsed.filter((item): item is PendingLogoutRevocation => isPendingRecord(item, now));
  } catch {
    return null;
  }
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
type RestoreVerification =
  | { status: 'verified'; userId: string }
  | { status: 'rejected' }
  | { status: 'indeterminate' };

/**
 * Only a definitive server rejection (401/403, or a verified non-buyer
 * identity) may clear stored credentials. Network failure, timeout, 5xx or a
 * malformed body proves nothing about the session: the buyer is signed out
 * for this launch only, and the stored credentials survive for the next one.
 */
async function verifyRestoredSession(token: string): Promise<RestoreVerification> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LOGOUT_FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(`${apiBaseUrl()}/me`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    if (res.status === 401 || res.status === 403) return { status: 'rejected' };
    if (!res.ok) return { status: 'indeterminate' };
    const data = (await res.json()) as { sub?: unknown; role?: unknown };
    if (typeof data.sub === 'string' && data.sub.length > 0 && data.role === 'buyer') {
      return { status: 'verified', userId: data.sub };
    }
    if (typeof data.sub === 'string' && data.sub.length > 0 && typeof data.role === 'string') {
      return { status: 'rejected' };
    }
    return { status: 'indeterminate' };
  } catch {
    return { status: 'indeterminate' };
  } finally {
    clearTimeout(timer);
  }
}

async function saveTokens(token: string, refreshToken?: string): Promise<void> {
  await Promise.all([
    SecureStore.setItemAsync(TOKEN_KEY, token),
    refreshToken ? SecureStore.setItemAsync(REFRESH_KEY, refreshToken) : SecureStore.deleteItemAsync(REFRESH_KEY),
  ]);
}

async function clearTokens(): Promise<void> {
  await Promise.all([
    SecureStore.deleteItemAsync(TOKEN_KEY),
    SecureStore.deleteItemAsync(REFRESH_KEY),
  ]);
}

/**
 * Keep a bounded logout record so an offline sign-out can still revoke the
 * session and its push-token mapping when connectivity returns. Bearer and
 * refresh credentials are stored only in SecureStore and expire from this
 * queue no later than the access-token lifetime (24 hours).
 */
export async function queuePendingLogoutRevocation(
  accessToken: string,
  refreshToken: string | null,
  deviceToken: string | null,
): Promise<void> {
  const record: PendingLogoutRevocation = {
    accessToken,
    refreshToken,
    deviceToken,
    expiresAt: Date.now() + TOKEN_TTL_MS,
  };
  await withStorageLock(async () => {
    let raw: string | null;
    try {
      raw = await SecureStore.getItemAsync(PENDING_LOGOUT_KEY);
    } catch {
      // One retry: a transient keychain hiccup must not cost a revocation.
      try {
        raw = await SecureStore.getItemAsync(PENDING_LOGOUT_KEY);
      } catch {
        // Writing would replace a queue we cannot see, destroying revocations
        // that were never sent. The new record is lost instead — the smaller
        // loss, and it is reported rather than silent.
        logEvent('logout_revocation_enqueue_unreadable', {});
        return;
      }
    }
    const now = Date.now();
    const parsed = parsePendingQueue(raw, now);
    if (parsed === null) {
      // Corrupt storage cannot be merged; the explicit new record replaces it.
      logEvent('logout_revocation_queue_corrupt', {});
    }
    // A session has at most one live revocation record: a newer credential
    // pair for the same access token replaces the stale one.
    const pending = (parsed ?? []).filter((item) => item.accessToken !== accessToken);
    pending.push(record);
    let retained = pending;
    let dropped = 0;
    if (retained.length > MAX_PENDING_LOGOUTS) {
      retained = [...retained].sort((a, b) => a.expiresAt - b.expiresAt).slice(-MAX_PENDING_LOGOUTS);
      dropped = pending.length - retained.length;
    }
    try {
      await SecureStore.setItemAsync(PENDING_LOGOUT_KEY, JSON.stringify(retained));
      // Never drop an unresolved revocation silently: it is observable and the
      // server-side family TTL still bounds the exposure. Reported only after
      // the eviction actually reached storage.
      if (dropped > 0) logEvent('logout_revocation_evicted', { dropped });
    } catch {
      // The caller cannot retry a record that never reached storage; keep the
      // in-memory flow alive rather than blocking sign-in.
      logEvent('logout_revocation_enqueue_failed', {});
    }
  });
}

let flushInFlight: Promise<boolean> | null = null;

/**
 * Drain queued logout revocations. Only an explicit 2xx from the authenticated
 * logout handler proves the session family was revoked: a 401 can be produced
 * by the auth middleware before the handler runs (retired access credential,
 * still-live family), so it keeps the record for a bounded retry.
 */
export function flushPendingLogoutRevocations(): Promise<boolean> {
  if (flushInFlight) return flushInFlight;
  const run = runFlush().finally(() => {
    if (flushInFlight === run) flushInFlight = null;
  });
  flushInFlight = run;
  return run;
}

async function runFlush(): Promise<boolean> {
  const snapshot = await withStorageLock(async () => {
    let raw: string | null;
    try {
      raw = await SecureStore.getItemAsync(PENDING_LOGOUT_KEY);
    } catch {
      return { ok: false as const };
    }
    const records = parsePendingQueue(raw, Date.now());
    if (records === null) {
      // Nothing can be revoked from an unparseable blob, and keeping it would
      // block push registration for this installation indefinitely.
      logEvent('logout_revocation_queue_unparseable', {});
      await SecureStore.deleteItemAsync(PENDING_LOGOUT_KEY).catch(() => undefined);
      return { ok: true as const, records: [] };
    }
    if (records.length === 0 && raw) {
      // Expired records cannot be revoked any more; drop the dead blob.
      await SecureStore.deleteItemAsync(PENDING_LOGOUT_KEY).catch(() => undefined);
    }
    return { ok: true as const, records };
  });
  if (!snapshot.ok) return false;
  if (snapshot.records.length === 0) return true;

  // Network runs outside the lock so an enqueue is never blocked on HTTP.
  const completed = new Set<string>();
  for (const item of snapshot.records) {
    // A request that never settles would keep flushInFlight set forever and
    // wedge every later flush onto it. Bound it like any other network call.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), LOGOUT_FETCH_TIMEOUT_MS);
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
        signal: controller.signal,
      });
      if (res.ok) completed.add(pendingRecordKey(item));
    } catch {
      // Offline or timed out: keep the record for the next foreground/cold start.
    } finally {
      clearTimeout(timer);
    }
  }
  if (completed.size === 0) return false;

  // Re-read under the lock and delete only the exact records we completed, so
  // a record added or replaced while the requests were in flight survives.
  return withStorageLock(async () => {
    let raw: string | null;
    try {
      raw = await SecureStore.getItemAsync(PENDING_LOGOUT_KEY);
    } catch {
      return false;
    }
    const current = parsePendingQueue(raw, Date.now());
    if (current === null) return false;
    const remaining = current.filter((item) => !completed.has(pendingRecordKey(item)));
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
  });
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
  const refreshInFlightRef = useRef<{ key: string | null; generation: number; promise: Promise<void> } | null>(null);
  // Explicit logical session generation. It changes on sign-in, account switch
  // and logout, but not on credential rotation, so an in-flight restore or
  // refresh from a retired session cannot publish over the live one.
  const sessionGenerationRef = useRef(0);

  // Stable getToken that reads the LATEST token via ref — a plain closure would
  // capture the first render's null token and keep every API call unauthenticated.
  const tokenRef = useRef<string | null>(parentToken);
  const getToken = () => tokenRef.current;

  useLayoutEffect(() => {
    // Publish a replacement login at the same commit boundary as the UI.
    // Also retire requests started while the old login was being revoked.
    // A verified refresh already published its token synchronously.
    if (tokenRef.current !== parentToken) sessionGenerationRef.current += 1;
    tokenRef.current = parentToken;
    buyerIdRef.current = buyerId;
    noteSessionIdentity(buyerId);
  }, [parentToken, buyerId]);

  useEffect(() => {
    if (!parentToken || buyerId) return;
    let live = true;
    const epoch = sessionGenerationRef.current;
    void verifyRestoredSession(parentToken).then((verified) => {
      if (live && verified.status === 'verified' && sessionGenerationRef.current === epoch && tokenRef.current === parentToken) {
        setBuyerId(verified.userId);
      }
    });
    return () => { live = false; };
  }, [parentToken, buyerId]);

  useEffect(() => {
    initApiClient(getToken, () => sessionGenerationRef.current);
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
    const restoreGeneration = sessionGenerationRef.current;
    let done = false;
    const finish = async (token: string | null, refreshToken: string | null) => {
      if (done || sessionGenerationRef.current !== restoreGeneration) return;
      // Verify the restored token against the server before admitting it.
      // A token that fails /me (expired, revoked, restricted account) is
      // cleared instead of being silently admitted (E03.7 buyer-session).
      let admittedToken: string | null = token;
      let admittedRefresh: string | null = refreshToken;
      let admittedBuyerId: string | null = null;
      if (token) {
        const verified = await verifyRestoredSession(token);
        if (done || sessionGenerationRef.current !== restoreGeneration) return;
        if (verified.status === 'rejected') {
          admittedToken = null;
          admittedRefresh = null;
          await withTokenStorageLock(async () => {
            if (done || sessionGenerationRef.current !== restoreGeneration) return;
            await clearTokens();
          }).catch(() => undefined);
        } else if (verified.status === 'indeterminate') {
          // Signed out for this launch; stored credentials are NOT cleared,
          // so a later launch (or refresh) can still restore the session.
          admittedToken = null;
          admittedRefresh = null;
        } else {
          admittedBuyerId = verified.userId;
        }
      }
      if (done || sessionGenerationRef.current !== restoreGeneration) return; // timeout or a new login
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
    // Bound only the SecureStore read (it can hang on a cold emulator).
    // Once credentials are read, /me verification gets its own fetch timeout
    // above; a slow-but-answering server must not discard a valid session.
    let readSettled = false;
    const t = setTimeout(() => { if (!readSettled) void finish(null, null); }, RESTORE_READ_TIMEOUT_MS);
    void loadTokens().then(({ token, refreshToken }) => {
      readSettled = true;
      clearTimeout(t);
      void finish(token, refreshToken);
    });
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
    const generation = sessionGenerationRef.current;
    const inFlight = refreshInFlightRef.current;
    if (inFlight && inFlight.key === startedToken && inFlight.generation === generation) return inFlight.promise;
    const promise = runRefresh(reason, startedToken, generation).finally(() => {
      if (refreshInFlightRef.current?.promise === promise) refreshInFlightRef.current = null;
    });
    refreshInFlightRef.current = { key: startedToken, generation, promise };
    return promise;
  }

  async function runRefresh(
    reason: 'proactive' | 'unauthorized',
    startedToken: string | null,
    generation: number,
  ): Promise<void> {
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
        if (tokenRef.current !== startedToken || sessionGenerationRef.current !== generation) return;
        // Refresh tokens are single-use: the server consumed rt and issued a
        // replacement, so save the new one — keeping rt strands the session.
        await withTokenStorageLock(async () => {
          if (tokenRef.current !== startedToken || sessionGenerationRef.current !== generation) return;
          await saveTokens(token, refreshToken ?? rt);
          // A newer account/sign-out superseded this write while SecureStore
          // was completing; do not publish the stale credential.
          if (tokenRef.current !== startedToken || sessionGenerationRef.current !== generation) return;
          refreshTokenRef.current = refreshToken ?? rt;
          // The API client retries as soon as this promise resolves. React may
          // commit parentSetToken on a later tick.
          tokenRef.current = token;
          if (typeof userId === 'string' && userId) setBuyerId(userId);
          parentSetToken(token);
        });
        return;
      } catch {
        // refresh failed — fall through: clear tokens, require re-login
      }
    } else if (reason === 'proactive' || !tokenRef.current) {
      return;
    }
    if (tokenRef.current !== startedToken || sessionGenerationRef.current !== generation) return;
    await endSession('unauthorized');
  }

  async function endSession(reason: 'logout' | 'unauthorized'): Promise<void> {
    // Retire the logical session synchronously, before any awaited storage or
    // network work, so an in-flight refresh cannot publish into it.
    const epoch = ++sessionGenerationRef.current;
    const dying = tokenRef.current;
    // Snapshot the credential pair before any await; a refresh completing in
    // the meantime must not hand its successor to the dying session's record.
    const dyingRefresh = refreshTokenRef.current;
    if (dying) {
      const deviceToken = await SecureStore.getItemAsync(PUSH_TOKEN_KEY).catch(() => null);
      await queuePendingLogoutRevocation(dying, dyingRefresh, deviceToken).catch(() => undefined);
      // Do not hold the UI on a network request. The saved queue retries on
      // resume, cold start and before the next account signs in.
      void flushPendingLogoutRevocations().catch(() => false);
    }
    await withTokenStorageLock(async () => {
      if (sessionGenerationRef.current !== epoch) return;
      await clearTokens();
      refreshTokenRef.current = null;
      tokenRef.current = null;
      setBuyerId(null);
      parentSetToken('');
      clearCachedOrders();
      // Search history is device-global storage — never hand buyer A's queries
      // to buyer B (same account-switch boundary as the cart and order caches).
      void clearRecentSearches();
      if (reason === 'logout') logEvent('logout_completed', {});
    });
  }

  async function setToken(t: string, refreshToken?: string, userId?: string | null): Promise<void> {
    // A sign-in is a new logical session, claimed synchronously so a pending
    // restore or refresh from the previous session cannot publish afterwards.
    const epoch = ++sessionGenerationRef.current;
    const previous = tokenRef.current;
    const previousRefresh = refreshTokenRef.current;
    if (previous && previous !== t) {
      const deviceToken = await SecureStore.getItemAsync(PUSH_TOKEN_KEY).catch(() => null);
      await queuePendingLogoutRevocation(previous, previousRefresh, deviceToken).catch(() => undefined);
      // Account switch without an explicit sign-out: never carry the previous
      // buyer's orders or search history into the new session.
      clearCachedOrders();
      void clearRecentSearches();
    }
    // Never hold sign-in on the network: the queue is durable and
    // NotificationProvider drains it before binding this device's push token.
    void flushPendingLogoutRevocations().catch(() => false);
    if (sessionGenerationRef.current !== epoch) return;
    await withTokenStorageLock(async () => {
      if (sessionGenerationRef.current !== epoch) return;
      await saveTokens(t, refreshToken);
      // A newer account/sign-out superseded this write while SecureStore was
      // completing; do not publish the stale credential into the live session.
      if (sessionGenerationRef.current !== epoch) return;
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
    });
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
