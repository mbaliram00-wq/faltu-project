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

const TOKEN_KEY = 'faltu_auth_token';
const REFRESH_KEY = 'faltu_refresh_token';
const TOKEN_TTL_MS = 60 * 60 * 1000; // 1h — backend should emit actual expiry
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
    setOnUnauthorized(refreshAccessToken);
    return () => { setOnUnauthorized(null); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    void loadTokens().then(({ token, refreshToken }) => {
      if (token) parentSetToken(token);
      if (refreshToken) refreshTokenRef.current = refreshToken;
      setLoading(false);
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!parentToken) return;
    if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    refreshTimerRef.current = setTimeout(() => {
      void refreshAccessToken();
    }, Math.max(TOKEN_TTL_MS - REFRESH_BEFORE_MS, 0));
    return () => { if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current); };
  }, [parentToken]);

  async function refreshAccessToken(): Promise<void> {
    const rt = refreshTokenRef.current;
    if (!rt) return;
    try {
      const res = await fetch(`${apiBaseUrl()}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: rt }),
      });
      if (!res.ok) throw new Error(`refresh ${res.status}`);
      const { accessToken } = await res.json() as { accessToken: string };
      await saveTokens(accessToken, rt);
      parentSetToken(accessToken);
    } catch {
      // refresh failed — clear tokens, require re-login
      await clearTokens();
      parentSetToken('');
      clearCachedOrders();
    }
  }

  async function setToken(t: string, refreshToken?: string): Promise<void> {
    await saveTokens(t, refreshToken);
    if (refreshToken) refreshTokenRef.current = refreshToken;
    parentSetToken(t);
  }

  async function clearToken(): Promise<void> {
    await clearTokens();
    refreshTokenRef.current = null;
    parentSetToken('');
    clearCachedOrders();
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
