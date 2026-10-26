/**
 * SecureAuthProvider session lifecycle — what ends a session and what keeps it.
 *
 * Regression for: a 401 from the API (expired/invalid JWT) used to be swallowed
 * by refreshAccessToken() when no refresh token was stored (the common case:
 * dev-login stores none), leaving the app "signed in" with a token every call
 * rejected. The UI must be gated back to sign-in instead.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, act, cleanup } from '@testing-library/react';

const store = new Map<string, string>();
vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async (key: string) => store.get(key) ?? null),
  setItemAsync: vi.fn(async (key: string, value: string) => { store.set(key, value); }),
  deleteItemAsync: vi.fn(async (key: string) => { store.delete(key); }),
}));

const searchStore = vi.hoisted(() => new Map<string, string>());
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (key: string) => searchStore.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => { searchStore.set(key, value); }),
    removeItem: vi.fn(async (key: string) => { searchStore.delete(key); }),
  },
}));

const hook = vi.hoisted(() => ({ onUnauthorized: null as null | (() => void | Promise<void>) }));
vi.mock('../infrastructure/apiClient', () => ({
  initApiClient: vi.fn(),
  setOnUnauthorized: (cb: null | (() => void | Promise<void>)) => {
    if (cb) hook.onUnauthorized = cb;
  },
  getApiClient: vi.fn(),
}));

import { AuthProvider } from '../hooks/useAuth';
import { SecureAuthProvider, useSecureAuth, type SecureAuthContextValue } from './SecureAuthProvider';

let ctx: SecureAuthContextValue;
function Probe() {
  ctx = useSecureAuth();
  return null;
}

function renderProvider() {
  render(
    <AuthProvider>
      <SecureAuthProvider>
        <Probe />
      </SecureAuthProvider>
    </AuthProvider>,
  );
}

async function flush() {
  await act(async () => { await Promise.resolve(); });
}

async function signedIn(token: string, refreshToken?: string) {
  renderProvider();
  await flush(); // loadTokens
  expect(ctx.loading).toBe(false);
  await act(async () => { await ctx.setToken(token, refreshToken); });
  expect(hook.onUnauthorized).not.toBeNull();
}

beforeEach(() => {
  store.clear();
  searchStore.clear();
  hook.onUnauthorized = null;
  // default: no test should ever reach a real network — only the explicit
  // sign-out path calls POST /auth/logout
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) })));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('SecureAuthProvider — 401 (unauthorized) path', () => {
  it('ends the session when there is no refresh token to recover it', async () => {
    await signedIn('valid-jwt');
    expect(ctx.token).toBe('valid-jwt');

    await act(async () => { await hook.onUnauthorized!(); });

    expect(ctx.token).toBe('');
    expect(store.has('faltu_auth_token')).toBe(false);
    expect(store.has('faltu_refresh_token')).toBe(false);
  });

  it('renewed session when refresh succeeds', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      // Server contract: { token, refreshToken } — refresh is rotated on use
      json: async () => ({ token: 'renewed-jwt', refreshToken: 'renewed-refresh-jwt' }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    await signedIn('valid-jwt', 'refresh-jwt');

    await act(async () => { await hook.onUnauthorized!(); });

    expect(ctx.token).toBe('renewed-jwt');
    expect(store.get('faltu_auth_token')).toBe('renewed-jwt');
    expect(store.get('faltu_refresh_token')).toBe('renewed-refresh-jwt');
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/auth/refresh'),
      expect.objectContaining({
        body: JSON.stringify({ token: 'refresh-jwt' }),
      }),
    );
  });

  it('ends the session when refresh is rejected by the server', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: false,
      status: 401,
      json: async () => ({ error: { code: 'UNAUTHORIZED' } }),
    })));
    await signedIn('valid-jwt', 'refresh-jwt');

    await act(async () => { await hook.onUnauthorized!(); });

    expect(ctx.token).toBe('');
    expect(store.has('faltu_auth_token')).toBe(false);
  });

  it('is a no-op when there is no session to end', async () => {
    renderProvider();
    await flush();
    expect(ctx.loading).toBe(false);

    await act(async () => { await hook.onUnauthorized!(); });

    expect(ctx.token).toBe('');
  });

  it('clears device-global recent searches when the session ends', async () => {
    // Same account-switch boundary as the cart/order caches: buyer A's
    // queries must not sit in storage for buyer B.
    searchStore.set('faltu_recent_searches', JSON.stringify(['milk']));
    await signedIn('valid-jwt');

    await act(async () => { await hook.onUnauthorized!(); });
    await flush();

    expect(ctx.token).toBe('');
    expect(searchStore.has('faltu_recent_searches')).toBe(false);
  });
});

describe('SecureAuthProvider — proactive refresh wake-up', () => {
  it('keeps a live session when there is no refresh token', async () => {
    vi.useFakeTimers();
    await signedIn('valid-jwt');

    await act(async () => { await vi.advanceTimersByTimeAsync(60 * 60 * 1000); });

    expect(ctx.token).toBe('valid-jwt');
    expect(store.get('faltu_auth_token')).toBe('valid-jwt');
  });
});

describe('SecureAuthProvider — session lifecycle (bearer-only, AD-02)', () => {
  it('does NOT revoke the session when a token is stored (the new session must live)', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }));
    vi.stubGlobal('fetch', fetchMock);

    await signedIn('valid-jwt');

    // The server revokes the session id carried by the presented token, so a
    // teardown call here would kill the session this call just created.
    expect(fetchMock).not.toHaveBeenCalledWith('http://localhost:3000/auth/logout', expect.anything());
    expect(ctx.token).toBe('valid-jwt');
  });

  it('does NOT revoke the restored session on launch (a cold start must not sign the buyer out)', async () => {
    store.set('faltu_auth_token', 'restored-jwt');
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }));
    vi.stubGlobal('fetch', fetchMock);

    renderProvider();
    await flush();

    expect(ctx.token).toBe('restored-jwt');
    expect(fetchMock).not.toHaveBeenCalledWith('http://localhost:3000/auth/logout', expect.anything());
  });

  it('expires the session cookie on logout', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }));
    vi.stubGlobal('fetch', fetchMock);
    await signedIn('valid-jwt');
    fetchMock.mockClear();

    await act(async () => { await ctx.clearToken(); });

    expect(ctx.token).toBe('');
    expect(fetchMock).toHaveBeenCalledWith('http://localhost:3000/auth/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid-jwt' },
      body: '{}',
    });
  });

  it('keeps the session when the backend is unreachable during sign-in', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('network down'); }));

    await signedIn('valid-jwt');

    expect(ctx.token).toBe('valid-jwt');
    expect(store.get('faltu_auth_token')).toBe('valid-jwt');
  });
});
