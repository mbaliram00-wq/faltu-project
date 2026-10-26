/**
 * SecureAuthProvider — wraps AuthProvider with SecureStore persistence + auto-refresh.
 * AD-02: JWT persisted to expo-secure-store (not AsyncStorage).
 * AD-03: refresh timer before token expiry (structure; refresh endpoint wired but not in api-client yet).
 *
 * Also owns the ApiClient singleton — initializes it once with a stable getToken
 * that reads from React state at call time (not at client-creation time).
 */
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import { useAuth } from '../hooks/useAuth';
import { initApiClient, setOnUnauthorized } from '../infrastructure/apiClient';
import { apiBaseUrl } from '../config/apiBaseUrl';
import { clearCachedOrders } from './recentOrdersCache';
import { clearRecentSearches } from './recentSearches';
import { logEvent } from '../observability/logger';

const TOKEN_KEY = 'faltu_auth_token';
const REFRESH_KEY = 'faltu_refresh_token';
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24h — matches server-issued JWT expiry
const REFRESH_BEFORE_MS = 5 * 60 * 1000; // refresh 5 min before expiry

export interface SecureAuthContextValue {
  token: string;
  setToken: (t: string, refreshToken?: string) => Promise<void>;
  clearToken: () => Promise<void>;
  loading: boolean;
}

const SecureAuthCtx = createContext<SecureAuthContextValue | null>(null);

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
 * Sign OUT: kill the session on the server (the ADR-024 session cookie holds
 * the same JWT as the bearer, so revoking the jti kills both).
 */
async function revokeSessionOnServer(token: string, refreshToken?: string): Promise<void> {
  try {
    await fetch(`${apiBaseUrl()}/auth/logout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ token: refreshToken }),
    });
  } catch {
    // backend unreachable — the cookie survives until the next sign-in
  }
}

export function SecureAuthProvider({ children }: { children: React.ReactNode }) {
  const { token: parentToken, setToken: parentSetToken } = useAuth();
  const [loading, setLoading] = useState(true);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshTokenRef = useRef<string | null>(null);

  // Stable getToken that reads the LATEST token via ref — a plain closure would
  // capture the first render's null token and keep every API call unauthenticated.
  const tokenRef = useRef<string | null>(parentToken);
  tokenRef.current = parentToken;
  const getToken = () => tokenRef.current;

  useEffect(() => {
    initApiClient(getToken);
    setOnUnauthorized(() => refreshAccessToken('unauthorized'));
    return () => { setOnUnauthorized(null); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let done = false;
    const finish = (token: string | null, refreshToken: string | null) => {
      if (done) return;
      done = true;
      if (token) {
        parentSetToken(token);
        // No cookie teardown on launch: revoking the restored token's session
        // would kill the session we just restored (the API then answers 401
        // and the app signs the buyer out on every cold start).
      }
      if (refreshToken) refreshTokenRef.current = refreshToken;
      setLoading(false);
    };
    void loadTokens().then(({ token, refreshToken }) => finish(token, refreshToken));
    // ponytail: SecureStore can hang on a cold emulator; don't block Home forever
    const t = setTimeout(() => finish(null, null), 1500);
    return () => clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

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
  async function refreshAccessToken(reason: 'proactive' | 'unauthorized'): Promise<void> {
    const rt = refreshTokenRef.current;
    if (rt) {
      try {
        const res = await fetch(`${apiBaseUrl()}/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: rt }),
        });
        if (!res.ok) throw new Error(`refresh ${res.status}`);
        const { token, refreshToken } = await res.json() as { token: string; refreshToken: string | null };
        // Refresh tokens are single-use: the server consumed rt and issued a
        // replacement, so save the new one — keeping rt strands the session.
        await saveTokens(token, refreshToken ?? rt);
        parentSetToken(token);
        return;
      } catch {
        // refresh failed — fall through: clear tokens, require re-login
      }
    } else if (reason === 'proactive' || !tokenRef.current) {
      return;
    }
    await endSession('unauthorized');
  }

  async function endSession(reason: 'logout' | 'unauthorized'): Promise<void> {
    const dying = tokenRef.current;
    if (dying) await revokeSessionOnServer(dying, refreshTokenRef.current ?? undefined);
    await clearTokens();
    refreshTokenRef.current = null;
    parentSetToken('');
    clearCachedOrders();
    // Search history is device-global storage — never hand buyer A's queries
    // to buyer B (same account-switch boundary as the cart and order caches).
    void clearRecentSearches();
    if (reason === 'logout') logEvent('logout_completed', {});
  }

  async function setToken(t: string, refreshToken?: string): Promise<void> {
    await saveTokens(t, refreshToken);
    if (refreshToken) refreshTokenRef.current = refreshToken;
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
    <SecureAuthCtx.Provider value={{ token: parentToken, setToken, clearToken, loading }}>
      {children}
    </SecureAuthCtx.Provider>
  );
}

export function useSecureAuth(): SecureAuthContextValue {
  const ctx = useContext(SecureAuthCtx);
  if (!ctx) throw new Error('useSecureAuth must be used inside SecureAuthProvider');
  return ctx;
}
