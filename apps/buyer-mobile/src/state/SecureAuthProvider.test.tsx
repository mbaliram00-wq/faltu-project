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

const hook = vi.hoisted(() => ({
  read: () => null as string | null,
  onUnauthorized: null as null | (() => void | Promise<void>),
}));
vi.mock('../infrastructure/apiClient', () => ({
  initApiClient: vi.fn((getToken: () => string | null) => { hook.read = getToken; }),
  noteSessionToken: vi.fn(),
  noteSessionIdentity: vi.fn(),
  bumpSessionGeneration: vi.fn(),
  setOnUnauthorized: (cb: null | (() => void | Promise<void>)) => {
    if (cb) hook.onUnauthorized = cb;
  },
  getApiClient: vi.fn(),
}));

const logged = vi.hoisted(() => ({ events: [] as { name: string; props?: Record<string, unknown> }[] }));
vi.mock('../observability/logger', () => ({
  logEvent: (name: string, props?: Record<string, unknown>) => { logged.events.push({ name, props }); },
  logError: vi.fn(),
}));

import * as SecureStore from 'expo-secure-store';
import { AuthProvider } from '../hooks/useAuth';
import {
  flushPendingLogoutRevocations,
  queuePendingLogoutRevocation,
  SecureAuthProvider,
  useSecureAuth,
  type SecureAuthContextValue,
} from './SecureAuthProvider';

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

  it('keeps stored credentials when restore verification is indeterminate (network down)', async () => {
    store.set('faltu_auth_token', 'restored-jwt');
    store.set('faltu_refresh_token', 'restored-refresh');
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('network request failed'); }));

    renderProvider();
    await flush();
    await flush();

    expect(ctx.loading).toBe(false);
    expect(ctx.token).not.toBe('restored-jwt');
    // Offline/slow /me proves nothing about the session: never clear it.
    expect(store.get('faltu_auth_token')).toBe('restored-jwt');
    expect(store.get('faltu_refresh_token')).toBe('restored-refresh');
  });

  it('clears stored credentials only on definitive server rejection (401)', async () => {
    store.set('faltu_auth_token', 'restored-jwt');
    store.set('faltu_refresh_token', 'restored-refresh');
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 401, json: async () => ({}) })));

    renderProvider();
    await flush();
    await flush();

    expect(ctx.loading).toBe(false);
    expect(ctx.token).not.toBe('restored-jwt');
    expect(store.has('faltu_auth_token')).toBe(false);
    expect(store.has('faltu_refresh_token')).toBe(false);
  });

  it('admits a session whose /me verification answers after the old read deadline', async () => {
    vi.useFakeTimers();
    store.set('faltu_auth_token', 'restored-jwt');
    const gate = deferred<Response>();
    vi.stubGlobal('fetch', vi.fn(async () => gate.promise));

    renderProvider();
    await act(async () => { await vi.advanceTimersByTimeAsync(3_000); });
    // Read settled long ago; slow verification must not be abandoned.
    expect(ctx.loading).toBe(true);

    gate.resolve({ ok: true, status: 200, json: async () => ({ sub: 'buyer-1', role: 'buyer' }) } as Response);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    await flush();

    expect(ctx.token).toBe('restored-jwt');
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
      signal: expect.any(AbortSignal),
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
      signal: expect.any(AbortSignal),
    });
    expect(store.has('faltu_pending_logout_revocations')).toBe(false);
    expect(ctx.token).toBe('new-account-jwt');
  });

  it('keeps a queued logout on 401 because the handler may never have run', async () => {
    // expressAuth rejects an unresolved/retired bearer before /auth/logout
    // executes, so a generic 401 does not prove the session family was revoked.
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

    await expect(flushPendingLogoutRevocations()).resolves.toBe(false);
    expect(store.has('faltu_pending_logout_revocations')).toBe(true);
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

// Deterministic lifecycle barriers for the offline logout queue and the
// provider's session generation. No real network or credentials.
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const PENDING = 'faltu_pending_logout_revocations';

function readPending(): { accessToken: string; refreshToken: string | null; deviceToken: string | null; expiresAt: number }[] {
  const raw = store.get(PENDING);
  return raw ? JSON.parse(raw) : [];
}

describe('pending logout queue — serialized storage', () => {
  beforeEach(() => {
    vi.mocked(SecureStore.getItemAsync).mockImplementation(async (key: string) => store.get(key) ?? null);
    vi.mocked(SecureStore.setItemAsync).mockImplementation(async (key: string, value: string) => { store.set(key, value); });
    vi.mocked(SecureStore.deleteItemAsync).mockImplementation(async (key: string) => { store.delete(key); });
    logged.events.length = 0;
  });

  it('retains both records when two sign-outs enqueue concurrently', async () => {
    const gate = deferred<void>();
    let firstPendingRead = true;
    vi.mocked(SecureStore.getItemAsync).mockImplementation(async (key: string) => {
      if (key === PENDING && firstPendingRead) {
        firstPendingRead = false;
        await gate.promise;
      }
      return store.get(key) ?? null;
    });

    const a = queuePendingLogoutRevocation('opaque-access-a', null, null);
    const b = queuePendingLogoutRevocation('opaque-access-b', null, null);
    gate.resolve();
    await Promise.all([a, b]);

    expect(readPending().map((record) => record.accessToken).sort())
      .toEqual(['opaque-access-a', 'opaque-access-b']);
  });

  it('does not delete a record added while a flush is awaiting the network', async () => {
    store.set(PENDING, JSON.stringify([{
      accessToken: 'opaque-access-a', refreshToken: null, deviceToken: null, expiresAt: Date.now() + 60_000,
    }]));
    const request = deferred<Response>();
    let requests = 0;
    vi.stubGlobal('fetch', vi.fn(async () => { requests += 1; return request.promise; }));

    const flushing = flushPendingLogoutRevocations();
    await vi.waitFor(() => expect(requests).toBe(1));
    await queuePendingLogoutRevocation('opaque-access-b', null, null);
    request.resolve(new Response('{}', { status: 200 }));

    await expect(flushing).resolves.toBe(false);
    expect(readPending().map((record) => record.accessToken)).toEqual(['opaque-access-b']);
  });

  it('coalesces concurrent flushes into one network pass', async () => {
    store.set(PENDING, JSON.stringify([{
      accessToken: 'opaque-access-a', refreshToken: null, deviceToken: null, expiresAt: Date.now() + 60_000,
    }]));
    const request = deferred<Response>();
    let requests = 0;
    vi.stubGlobal('fetch', vi.fn(async () => { requests += 1; return request.promise; }));

    const first = flushPendingLogoutRevocations();
    const second = flushPendingLogoutRevocations();
    expect(second).toBe(first);
    await vi.waitFor(() => expect(requests).toBe(1));
    request.resolve(new Response('{}', { status: 200 }));

    await expect(first).resolves.toBe(true);
    expect(store.has(PENDING)).toBe(false);
  });

  it('preserves the queue when secure storage cannot be read', async () => {
    store.set(PENDING, JSON.stringify([{
      accessToken: 'opaque-access-a', refreshToken: null, deviceToken: null, expiresAt: Date.now() + 60_000,
    }]));
    vi.mocked(SecureStore.getItemAsync).mockRejectedValueOnce(new Error('storage unavailable'));

    await expect(flushPendingLogoutRevocations()).resolves.toBe(false);
    expect(readPending()).toHaveLength(1);
  });

  it('preserves the queue on a network failure', async () => {
    store.set(PENDING, JSON.stringify([{
      accessToken: 'opaque-access-a', refreshToken: null, deviceToken: null, expiresAt: Date.now() + 60_000,
    }]));
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('network down'); }));

    await expect(flushPendingLogoutRevocations()).resolves.toBe(false);
    expect(readPending()).toHaveLength(1);
  });

  it('gives up on a hung logout call instead of wedging every later flush', async () => {
    store.set(PENDING, JSON.stringify([{
      accessToken: 'opaque-access-a', refreshToken: null, deviceToken: null, expiresAt: Date.now() + 60_000,
    }]));
    vi.useFakeTimers();
    try {
      // Never settles on its own; only the abort signal ends it.
      vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      })));

      const flushing = flushPendingLogoutRevocations();
      await vi.advanceTimersByTimeAsync(10_000);

      await expect(flushing).resolves.toBe(false);
      expect(readPending()).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('returns false when a completed record cannot be removed from storage', async () => {
    store.set(PENDING, JSON.stringify([
      { accessToken: 'opaque-access-a', refreshToken: null, deviceToken: null, expiresAt: Date.now() + 60_000 },
      { accessToken: 'opaque-access-b', refreshToken: null, deviceToken: null, expiresAt: Date.now() + 60_000 },
    ]));
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => (
      new Headers(init?.headers).get('authorization') === 'Bearer opaque-access-a'
        ? new Response('{}', { status: 200 })
        : new Response('{}', { status: 500 })
    )));
    vi.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(new Error('disk full'));

    await expect(flushPendingLogoutRevocations()).resolves.toBe(false);
    expect(readPending()).toHaveLength(2);
  });

  it('drops an expired record without any network call', async () => {
    store.set(PENDING, JSON.stringify([{
      accessToken: 'opaque-access-a', refreshToken: null, deviceToken: null, expiresAt: Date.now() - 1,
    }]));
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(flushPendingLogoutRevocations()).resolves.toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(store.has(PENDING)).toBe(false);
  });

  it('bounds retention and reports the eviction instead of dropping silently', async () => {
    for (let index = 0; index < 6; index += 1) {
      await queuePendingLogoutRevocation(`opaque-access-${index}`, null, null);
    }
    const pending = readPending();
    expect(pending).toHaveLength(5);
    expect(pending.map((record) => record.accessToken)).not.toContain('opaque-access-0');
    expect(logged.events).toContainEqual({
      name: 'logout_revocation_evicted',
      props: { dropped: 1 },
    });
  });

  it('keeps existing records when the queue cannot be read during an enqueue', async () => {
    store.set(PENDING, JSON.stringify([{
      accessToken: 'opaque-access-a', refreshToken: null, deviceToken: null, expiresAt: Date.now() + 60_000,
    }]));
    vi.mocked(SecureStore.getItemAsync)
      .mockRejectedValueOnce(new Error('storage unavailable'))
      .mockRejectedValueOnce(new Error('storage unavailable'));

    await queuePendingLogoutRevocation('opaque-access-b', null, null);

    // Overwriting a queue we could not read would destroy a revocation that
    // was never sent; the enqueue is skipped and reported instead.
    expect(readPending().map((record) => record.accessToken)).toEqual(['opaque-access-a']);
    expect(logged.events).toContainEqual({ name: 'logout_revocation_enqueue_unreadable', props: {} });
  });

  it('reports an enqueue that could not be persisted', async () => {
    vi.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(new Error('disk full'));

    await queuePendingLogoutRevocation('opaque-access-a', null, null);

    expect(store.has(PENDING)).toBe(false);
    expect(logged.events).toContainEqual({ name: 'logout_revocation_enqueue_failed', props: {} });
  });

  it('clears an unparseable queue instead of blocking forever', async () => {
    store.set(PENDING, 'not a queue');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    // Nothing can be revoked from an unparseable blob; keeping it would block
    // push registration for this installation indefinitely.
    await expect(flushPendingLogoutRevocations()).resolves.toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(store.has(PENDING)).toBe(false);
    expect(logged.events).toContainEqual({ name: 'logout_revocation_queue_unparseable', props: {} });
  });

  it('does not delete a replacement of the same access token completed during a flush', async () => {
    store.set(PENDING, JSON.stringify([{
      accessToken: 'opaque-access-a', refreshToken: 'opaque-refresh-old', deviceToken: null,
      expiresAt: Date.now() + 60_000,
    }]));
    const request = deferred<Response>();
    vi.stubGlobal('fetch', vi.fn(async () => request.promise));

    const flushing = flushPendingLogoutRevocations();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    // The same session is re-queued with its rotated refresh credential.
    await queuePendingLogoutRevocation('opaque-access-a', 'opaque-refresh-new', null);
    request.resolve(new Response('{}', { status: 200 }));

    await expect(flushing).resolves.toBe(false);
    expect(readPending()).toEqual([
      expect.objectContaining({ accessToken: 'opaque-access-a', refreshToken: 'opaque-refresh-new' }),
    ]);
  });
});

describe('SecureAuthProvider — session generation', () => {
  beforeEach(() => {
    vi.mocked(SecureStore.getItemAsync).mockImplementation(async (key: string) => store.get(key) ?? null);
    vi.mocked(SecureStore.setItemAsync).mockImplementation(async (key: string, value: string) => { store.set(key, value); });
    vi.mocked(SecureStore.deleteItemAsync).mockImplementation(async (key: string) => { store.delete(key); });
    logged.events.length = 0;
  });

  it('lets the last of two concurrent initial sign-ins own state and storage', async () => {
    renderProvider();
    await flush();
    await act(async () => {
      await Promise.all([ctx.setToken('opaque-access-a'), ctx.setToken('opaque-access-b')]);
    });

    expect(ctx.token).toBe('opaque-access-b');
    expect(store.get('faltu_auth_token')).toBe('opaque-access-b');
  });

  it('does not publish a restore that resolves after a newer sign-in', async () => {
    store.set('faltu_auth_token', 'restored-access');
    store.set('faltu_refresh_token', 'restored-refresh');
    const gate = deferred<void>();
    let restoreRead = true;
    vi.mocked(SecureStore.getItemAsync).mockImplementation(async (key: string) => {
      if (key === 'faltu_auth_token' && restoreRead) {
        restoreRead = false;
        await gate.promise;
      }
      return store.get(key) ?? null;
    });

    renderProvider();
    await act(async () => { await ctx.setToken('fresh-access', 'fresh-refresh'); });
    gate.resolve();
    await flush();

    expect(ctx.token).toBe('fresh-access');
    expect(store.get('faltu_auth_token')).toBe('fresh-access');
    expect(store.get('faltu_refresh_token')).toBe('fresh-refresh');
  });

  it('snapshots the refresh credential before logout awaits device storage', async () => {
    store.set('faltu_push_device_token', 'native-device-token');
    await signedIn('opaque-access-a', 'opaque-refresh-a');

    const refreshResponse = deferred<Response>();
    const pushRead = deferred<void>();
    let refreshStarted!: () => void;
    const started = new Promise<void>((resolve) => { refreshStarted = resolve; });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/auth/refresh')) {
        refreshStarted();
        return refreshResponse.promise;
      }
      // Offline: the queued revocation must survive for the next retry.
      throw new TypeError('network down');
    }));
    vi.mocked(SecureStore.getItemAsync).mockImplementation(async (key: string) => {
      if (key === 'faltu_push_device_token') await pushRead.promise;
      return store.get(key) ?? null;
    });

    let refreshing!: Promise<void>;
    await act(async () => {
      refreshing = Promise.resolve(hook.onUnauthorized!());
      await started;
    });
    let loggingOut!: Promise<void>;
    await act(async () => { loggingOut = ctx.clearToken(); });

    refreshResponse.resolve(new Response(
      JSON.stringify({ token: 'rotated-access', refreshToken: 'rotated-refresh' }),
      { status: 200 },
    ));
    await act(async () => { await refreshing; });
    pushRead.resolve();
    await act(async () => { await loggingOut; });

    expect(readPending()).toHaveLength(1);
    expect(readPending()[0]!.accessToken).toBe('opaque-access-a');
    expect(readPending()[0]!.refreshToken).toBe('opaque-refresh-a');
    expect(ctx.token).toBe('');
  });

  it('publishes a new generation to the API client on sign-in and logout', async () => {
    const { initApiClient } = await import('../infrastructure/apiClient');
    await signedIn('opaque-access-a');
    const getGeneration = vi.mocked(initApiClient).mock.calls.at(-1)![1] as () => number;
    const afterSignIn = getGeneration();

    await act(async () => { await ctx.clearToken(); });
    const afterLogout = getGeneration();

    expect(afterSignIn).not.toBe(afterLogout);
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
