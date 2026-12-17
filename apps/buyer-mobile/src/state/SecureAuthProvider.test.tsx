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
vi.mock('react-native', () => ({
  AppState: {
    addEventListener: vi.fn(() => ({ remove: vi.fn() })),
  },
}));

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

const hook = vi.hoisted(() => ({ read: () => null as string | null, onUnauthorized: null as null | (() => void | Promise<void>) }));
vi.mock('../infrastructure/apiClient', () => ({
  initApiClient: (getToken: () => string | null) => { hook.read = getToken; },
  noteSessionToken: vi.fn(),
  noteSessionIdentity: vi.fn(),
  bumpSessionGeneration: vi.fn(),
  setOnUnauthorized: (cb: null | (() => void | Promise<void>)) => {
    if (cb) hook.onUnauthorized = cb;
  },
  getApiClient: vi.fn(),
}));

import { AuthProvider } from '../hooks/useAuth';
import { flushPendingLogoutRevocations, SecureAuthProvider, useSecureAuth, type SecureAuthContextValue } from './SecureAuthProvider';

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
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ sub: 'buyer-1', role: 'buyer' }) }));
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
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledWith('http://localhost:3000/auth/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid-jwt' },
      body: '{}',
    }));
  });

  it('removes the current push-token mapping during authenticated logout', async () => {
    store.set('faltu_push_device_token', 'native-device-token');
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }));
    vi.stubGlobal('fetch', fetchMock);
    await signedIn('valid-jwt');

    await act(async () => { await ctx.clearToken(); });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3000/auth/logout',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer valid-jwt' }),
        body: JSON.stringify({ deviceToken: 'native-device-token' }),
      }),
    ));
  });

  it('keeps an offline logout revocation in SecureStore for a bounded retry', async () => {
    store.set('faltu_push_device_token', 'native-device-token');
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('network down'); }));
    await signedIn('valid-jwt', 'refresh-jwt');

    await act(async () => { await ctx.clearToken(); });

    const raw = store.get('faltu_pending_logout_revocations');
    expect(raw).toBeDefined();
    const pending = JSON.parse(raw!) as {
      accessToken: string;
      refreshToken: string | null;
      deviceToken: string | null;
      expiresAt: number;
    }[];
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({
      accessToken: 'valid-jwt',
      refreshToken: 'refresh-jwt',
      deviceToken: 'native-device-token',
    });
    expect(pending[0]!.expiresAt).toBeGreaterThan(Date.now());
    expect(pending[0]!.expiresAt).toBeLessThanOrEqual(Date.now() + 24 * 60 * 60 * 1000);
  });

  it('flushes the previous account revocation before saving a replacement account', async () => {
    store.set('faltu_pending_logout_revocations', JSON.stringify([{
      accessToken: 'old-account-jwt',
      refreshToken: null,
      deviceToken: 'native-device-token',
      expiresAt: Date.now() + 60_000,
    }]));
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }));
    vi.stubGlobal('fetch', fetchMock);
    renderProvider();
    await flush();
    await act(async () => { await ctx.setToken('new-account-jwt'); });

    expect(fetchMock).toHaveBeenCalledWith('http://localhost:3000/auth/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer old-account-jwt' },
      body: JSON.stringify({ deviceToken: 'native-device-token' }),
    });
    expect(store.has('faltu_pending_logout_revocations')).toBe(false);
    expect(ctx.token).toBe('new-account-jwt');
  });

  it('drops a queued logout when the previous session is already revoked', async () => {
    store.set('faltu_pending_logout_revocations', JSON.stringify([{
      accessToken: 'already-revoked-jwt',
      refreshToken: null,
      deviceToken: 'native-device-token',
      expiresAt: Date.now() + 60_000,
    }]));
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: false,
      status: 401,
      json: async () => ({ error: { code: 'UNAUTHORIZED' } }),
    })));

    await expect(flushPendingLogoutRevocations()).resolves.toBe(true);
    expect(store.has('faltu_pending_logout_revocations')).toBe(false);
  });

  it('keeps the session when the backend is unreachable during sign-in', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('network down'); }));

    await signedIn('valid-jwt');

    expect(ctx.token).toBe('valid-jwt');
    expect(store.get('faltu_auth_token')).toBe('valid-jwt');
  });
});


// Deliberately red on the old implementation: a refresh completion belongs
// to the initiating session, not the account active when the response lands.
describe('SecureAuthProvider — retired refresh ownership', () => {
  it.each(['success', 'failure'] as const)('does not replace or clear B after A refresh %s', async (outcome) => {
    const old = { access: 'opaque-account-a', refresh: 'opaque-refresh-a' };
    const next = { access: 'opaque-account-b', refresh: 'opaque-refresh-b' };
    await signedIn(old.access, old.refresh);
    let started!: () => void;
    const refreshStarted = new Promise<void>(resolve => { started = resolve; });
    let release!: (value: Response) => void;
    const response = new Promise<Response>(resolve => { release = resolve; });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/auth/refresh')) {
        started();
        return response;
      }
      return new Response('{}', { status: 200 });
    }));
    let refreshing!: Promise<void>;
    await act(async () => {
      refreshing = Promise.resolve(hook.onUnauthorized!());
      await refreshStarted;
    });
    await act(async () => { await ctx.setToken(next.access, next.refresh); });
    expect(ctx.token).toBe(next.access);
    await act(async () => {
      release(outcome === 'success'
        ? new Response(JSON.stringify({ token: 'opaque-renewed-a', refreshToken: 'opaque-renewed-refresh-a' }), { status: 200 })
        : new Response('{}', { status: 401 }));
      await refreshing;
    });
    expect(ctx.token).toBe(next.access);
    expect(store.get('faltu_auth_token')).toBe(next.access);
    expect(store.get('faltu_refresh_token')).toBe(next.refresh);
  });
});


describe('SecureAuthProvider — single-use refresh credentials', () => {
  it('uses the rotated refresh credential for the next renewal', async () => {
    await signedIn('opaque-access-a', 'opaque-refresh-a');
    const sent: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (!url.endsWith('/auth/refresh')) return new Response('{}', { status: 200 });
      const { token } = JSON.parse(String(init?.body)) as { token: string };
      sent.push(token);
      const expected = sent.length === 1 ? 'opaque-refresh-a' : 'opaque-refresh-a2';
      if (token !== expected) return new Response('{}', { status: 401 });
      const suffix = sent.length === 1 ? 'a2' : 'a3';
      return new Response(JSON.stringify({ token: 'opaque-access-' + suffix, refreshToken: 'opaque-refresh-' + suffix }), { status: 200 });
    }));
    await act(async () => { await hook.onUnauthorized!(); });
    expect(ctx.token).toBe('opaque-access-a2');
    await act(async () => { await hook.onUnauthorized!(); });
    expect(sent).toEqual(['opaque-refresh-a', 'opaque-refresh-a2']);
    expect(ctx.token).toBe('opaque-access-a3');
    expect(store.get('faltu_refresh_token')).toBe('opaque-refresh-a3');
  });

  it('coalesces concurrent unauthorized refresh calls in one session', async () => {
    await signedIn('opaque-access-a', 'opaque-refresh-a');
    let release!: (value: Response) => void;
    const response = new Promise<Response>(resolve => { release = resolve; });
    let requests = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (!url.endsWith('/auth/refresh')) return new Response('{}', { status: 200 });
      requests++;
      // A single-use refresh credential is consumed by the first call.
      if (requests > 1) return new Response('{}', { status: 401 });
      return response;
    }));
    let first!: Promise<void>;
    let second!: Promise<void>;
    await act(async () => {
      first = Promise.resolve(hook.onUnauthorized!());
      second = Promise.resolve(hook.onUnauthorized!());
    });
    await act(async () => {
      release(new Response(JSON.stringify({ token: 'opaque-access-a2', refreshToken: 'opaque-refresh-a2' }), { status: 200 }));
      await Promise.all([first, second]);
    });
    expect(requests).toBe(1);
    expect(ctx.token).toBe('opaque-access-a2');
    expect(store.get('faltu_refresh_token')).toBe('opaque-refresh-a2');
  });

  it('never uses the previous account refresh credential after access-only sign-in', async () => {
    await signedIn('opaque-access-a', 'opaque-refresh-a');
    const sent: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/auth/refresh')) {
        sent.push((JSON.parse(String(init?.body)) as { token: string }).token);
        return new Response('{}', { status: 401 });
      }
      return new Response('{}', { status: 200 });
    }));
    await act(async () => { await ctx.setToken('opaque-access-b'); });
    expect(ctx.token).toBe('opaque-access-b');
    expect(store.has('faltu_refresh_token')).toBe(false);
    await act(async () => { await hook.onUnauthorized!(); });
    expect(sent).toEqual([]);
    expect(ctx.token).toBe('');
    expect(store.has('faltu_refresh_token')).toBe(false);
  });
});

describe('SecureAuthProvider — refresh ownership across account lifecycle', () => {
  it('does not let a refresh completion overwrite a newer account', async () => {
    let resolveRefresh!: (value: unknown) => void;
    const refreshResponse = new Promise((resolve) => { resolveRefresh = resolve; });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (String(url).includes('/auth/refresh')) return refreshResponse;
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    }));
    await signedIn('account-a', 'refresh-a');

    let refreshDone!: Promise<void>;
    await act(async () => { refreshDone = hook.onUnauthorized!() as Promise<void>; });
    await act(async () => { await ctx.setToken('account-b'); });

    await act(async () => {
      resolveRefresh({
        ok: true,
        status: 200,
        json: async () => ({ token: 'account-a-renewed', refreshToken: 'refresh-a2' }),
      });
      await refreshDone;
    });

    expect(ctx.token).toBe('account-b');
    expect(store.get('faltu_auth_token')).toBe('account-b');
    expect(store.get('faltu_refresh_token')).toBeUndefined();
  });

  it('does not resurrect a session when logout completes during refresh', async () => {
    let resolveRefresh!: (value: unknown) => void;
    const refreshResponse = new Promise((resolve) => { resolveRefresh = resolve; });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (String(url).includes('/auth/refresh')) return refreshResponse;
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    }));
    await signedIn('account-a', 'refresh-a');

    let refreshDone!: Promise<void>;
    await act(async () => { refreshDone = hook.onUnauthorized!() as Promise<void>; });
    await act(async () => { await ctx.clearToken(); });

    await act(async () => {
      resolveRefresh({
        ok: true,
        status: 200,
        json: async () => ({ token: 'account-a-renewed', refreshToken: 'refresh-a2' }),
      });
      await refreshDone;
    });

    expect(ctx.token).toBe('');
    expect(store.has('faltu_auth_token')).toBe(false);
    expect(store.has('faltu_refresh_token')).toBe(false);
  });
});

it('publishes the buyer when /me completes before the sign-in render commits', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ sub: 'verified-a', role: 'buyer' }) })));
  await signedIn('opaque-access-a');
  expect(ctx.buyerId).toBe('verified-a');
});

it('publishes a refreshed credential to the retrying client before React commits', async () => {
  await signedIn('old-session', 'refresh-a');
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ token: 'rotated-a', refreshToken: 'refresh-b' })));
  await act(async () => {
    await hook.onUnauthorized!();
    expect(hook.read()).toBe('rotated-a');
  });
});

it.each([{ userId: 'different-buyer' }, { role: 'rider' }])('rejects a refresh that changes buyer identity %j', async (change) => {
  renderProvider();
  await flush();
  await act(async () => { await ctx.setToken('session-a', 'refresh-a', 'buyer-a'); });
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ token: 'other-session', refreshToken: 'other-refresh', ...change })));
  await act(async () => { await hook.onUnauthorized!(); });
  expect(ctx.token).toBe('');
  expect(store.has('faltu_auth_token')).toBe(false);
});

it('does not install B in the API client while A is still the committed UI', async () => {
  await signedIn('opaque-a', 'refresh-a');
  await act(async () => {
    await ctx.setToken('opaque-b', 'refresh-b', 'buyer-b');
    expect(hook.read()).toBe(ctx.token);
  });
  expect(hook.read()).toBe('opaque-b');
  expect(ctx.buyerId).toBe('buyer-b');
});
