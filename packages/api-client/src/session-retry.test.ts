import { it, expect } from 'vitest';
import { createApiClient } from './index.js';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

// Synthetic bearer credentials and a deferred HTTP response; no network or
// real user data. A delayed 401 must not give a prior mutation new ownership.
function setup(initialToken: string | null, rotateTo?: string) {
  let token = initialToken;
  let refreshCalls = 0;
  const started = deferred<void>();
  const first = deferred<Response>();
  const calls: Array<{ method: string; authorization: string | null }> = [];
  const fetchImpl: typeof fetch = async (_input, init) => {
    calls.push({
      method: init?.method ?? 'GET',
      authorization: new Headers(init?.headers).get('authorization'),
    });
    if (calls.length === 1) {
      started.resolve(undefined);
      return first.promise;
    }
    return new Response('{}', { status: 200 });
  };
  const client = createApiClient({
    baseUrl: 'https://api.example.test',
    getToken: () => token,
    onUnauthorized: async () => {
      refreshCalls += 1;
      if (rotateTo !== undefined) token = rotateTo;
    },
    fetchImpl,
  });
  return {
    client, calls, started: started.promise,
    refreshCalls: () => refreshCalls,
    setToken: (next: string | null) => { token = next; },
    unauthorized: () => first.resolve(new Response(
      JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'expired' } }),
      { status: 401 },
    )),
  };
}

it('permits bounded retry and delayed reads after same-session credential rotation', async () => {
  const h = setup('account-a-old', 'account-a-new');
  const pending = h.client.clearCart();
  await h.started;
  h.unauthorized();
  await pending;
  expect(h.calls).toEqual([
    { method: 'DELETE', authorization: 'Bearer account-a-old' },
    { method: 'DELETE', authorization: 'Bearer account-a-new' },
  ]);
  expect(h.refreshCalls()).toBe(1);

  // A second authenticated read may receive its old-token 401 after the
  // first read has already refreshed. The logical session stays unchanged.
  let token = 'account-a-old';
  let refreshCalls = 0;
  const bothStarted = deferred<void>();
  const me401 = deferred<Response>();
  const orders401 = deferred<Response>();
  const calls: Array<{ path: string; authorization: string | null }> = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const path = new URL(String(input)).pathname;
    const authorization = new Headers(init?.headers).get('authorization');
    calls.push({ path, authorization });
    if (calls.length === 2) bothStarted.resolve(undefined);
    if (authorization === 'Bearer account-a-old') {
      return path === '/me' ? me401.promise : orders401.promise;
    }
    if (authorization !== 'Bearer account-a-new') {
      return new Response('{}', { status: 401 });
    }
    return new Response(JSON.stringify(path === '/me' ? { id: 'buyer-a' } : []), { status: 200 });
  };
  const client = createApiClient({
    baseUrl: 'https://api.example.test',
    getToken: () => token,
    getSessionGeneration: () => 7,
    onUnauthorized: async () => {
      refreshCalls += 1;
      token = 'account-a-new';
    },
    fetchImpl,
  });
  const unauthorized = () => new Response(
    JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'expired' } }),
    { status: 401 },
  );
  // Attach handlers at admission, so a failing regression is not an
  // unhandled rejection. Release the second response only after refresh.
  const me = client.me().then(
    (value) => ({ ok: true, value }),
    () => ({ ok: false }),
  );
  const orders = client.listOrders().then(
    (value) => ({ ok: true, value }),
    () => ({ ok: false }),
  );
  await bothStarted.promise;
  me401.resolve(unauthorized());
  const meOutcome = await me;
  orders401.resolve(unauthorized());
  const ordersOutcome = await orders;
  expect(meOutcome).toEqual({ ok: true, value: { id: 'buyer-a' } });
  expect(ordersOutcome).toEqual({ ok: true, value: [] });
  expect(refreshCalls).toBe(1);
  expect(calls).toEqual([
    { path: '/me', authorization: 'Bearer account-a-old' },
    { path: '/orders', authorization: 'Bearer account-a-old' },
    { path: '/me', authorization: 'Bearer account-a-new' },
    { path: '/orders', authorization: 'Bearer account-a-new' },
  ]);
});

async function assertNoReplay(initial: string | null, next: string | null) {
  const h = setup(initial);
  // Attach both handlers before resolving the deferred response to avoid an
  // unhandled rejection when the corrected client refuses a stale request.
  const pending = h.client.clearCart().then(() => false, () => true);
  await h.started;
  h.setToken(next);
  h.unauthorized();
  const rejected = await pending;
  expect(h.calls).toEqual([{ method: 'DELETE', authorization: initial ? `Bearer ${initial}` : null }]);
  expect(h.refreshCalls()).toBe(0);
  expect(rejected).toBe(true);
}

it('rejects a delayed mutation from A after the active account changes to B', async () => {
  await assertNoReplay('account-a-old', 'account-b');
});

it('rejects an anonymous mutation after an account signs in', async () => {
  await assertNoReplay(null, 'account-b');
});

it('rejects a delayed mutation after logout without reusing the old bearer', async () => {
  await assertNoReplay('account-a-old', null);
});


// Unlike the earlier cases, credentials change AFTER the initial mutation
// ownership check, while the unauthorized handler is awaiting refresh.
it.each([
  { label: 'account switch', next: 'account-b' },
  { label: 'logout', next: null },
])('rejects a mutation when $label occurs during authentication recovery', async ({ next }) => {
  let token: string | null = 'account-a-old';
  const refreshStarted = deferred<void>();
  const releaseRefresh = deferred<void>();
  const calls: Array<{ method: string; authorization: string | null }> = [];
  const fetchImpl: typeof fetch = async (_input, init) => {
    calls.push({
      method: init?.method ?? 'GET',
      authorization: new Headers(init?.headers).get('authorization'),
    });
    return calls.length === 1
      ? new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'expired' } }), { status: 401 })
      : new Response('{}', { status: 200 });
  };
  const client = createApiClient({
    baseUrl: 'https://api.example.test',
    getToken: () => token,
    onUnauthorized: async () => {
      refreshStarted.resolve(undefined);
      await releaseRefresh.promise;
    },
    fetchImpl,
  });
  const result = client.clearCart().then(
    () => ({ rejected: false, status: null }),
    (error: unknown) => ({ rejected: true, status: (error as { status?: number })?.status }),
  );
  await refreshStarted.promise;
  token = next;
  releaseRefresh.resolve(undefined);
  expect(await result).toEqual({ rejected: true, status: 401 });
  expect(calls).toEqual([{ method: 'DELETE', authorization: 'Bearer account-a-old' }]);
});

// A stale authenticated read can also trigger a global refresh or logout.
// Anonymous hydration is a separate permitted read-recovery path.
it.each([
  { label: 'account switch', next: 'account-b' },
  { label: 'logout', next: null },
])('does not recover a retired authenticated GET after $label', async ({ next }) => {
  const h = setup('account-a-old');
  const pending = h.client.me().then(
    () => ({ rejected: false, status: null }),
    (error: unknown) => ({ rejected: true, status: (error as { status?: number })?.status }),
  );
  await h.started;
  h.setToken(next);
  h.unauthorized();
  expect(await pending).toEqual({ rejected: true, status: 401 });
  expect(h.refreshCalls()).toBe(0);
  expect(h.calls).toEqual([{ method: 'GET', authorization: 'Bearer account-a-old' }]);
});

// The same-session allow-branch must fail closed when the logical generation
// changes; without this, deleting the generation equality check stays green.
it.each([
  { label: 'account switch', next: 'account-b', nextGeneration: 8 },
  { label: 'logout', next: null, nextGeneration: 8 },
])('does not recover a delayed GET when $label changes the generation', async ({ next, nextGeneration }) => {
  let token: string | null = 'account-a-old';
  let generation = 7;
  let refreshCalls = 0;
  let fetches = 0;
  const started = deferred<void>();
  const first = deferred<Response>();
  const client = createApiClient({
    baseUrl: 'https://api.example.test',
    getToken: () => token,
    getSessionGeneration: () => generation,
    onUnauthorized: async () => { refreshCalls += 1; },
    fetchImpl: async () => {
      fetches += 1;
      started.resolve(undefined);
      return first.promise;
    },
  });
  const pending = client.me().then(() => 'ok', () => 'rejected');
  await started.promise;
  token = next;
  generation = nextGeneration;
  first.resolve(new Response(
    JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'expired' } }),
    { status: 401 },
  ));
  expect(await pending).toBe('rejected');
  expect(refreshCalls).toBe(0);
  expect(fetches).toBe(1);
});

it('does not retry when the session changes while the retry credential is read', async () => {
  let token: string | null = 'account-a-old';
  let generation = 7;
  let newTokenReads = 0;
  let fetches = 0;
  const client = createApiClient({
    baseUrl: 'https://api.example.test',
    getToken: () => {
      if (token === 'account-a-new') {
        newTokenReads += 1;
        // The second read is the retry read, after the pending-claim check.
        if (newTokenReads === 2) generation = 8;
      }
      return token;
    },
    getSessionGeneration: () => generation,
    onUnauthorized: async () => { token = 'account-a-new'; },
    fetchImpl: async () => {
      fetches += 1;
      // Simulate a concurrent request that already refreshed the credential.
      token = 'account-a-new';
      return new Response(
        JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'expired' } }),
        { status: 401 },
      );
    },
  });
  await expect(client.me()).rejects.toMatchObject({ status: 401 });
  expect(fetches).toBe(1);
  expect(generation).toBe(8);
});

it('does not replay a mutation with no bearer or trusted session continuity', async () => {
  // Cookie-only callers also have a null bearer. This fixture does not
  // simulate cookies; it covers the shared client's missing-proof branch.
  const h = setup(null);
  const pending = h.client.clearCart().then(
    () => ({ rejected: false, status: null }),
    (error: unknown) => ({ rejected: true, status: (error as { status?: number })?.status }),
  );
  await h.started;
  h.unauthorized();
  expect(await pending).toEqual({ rejected: true, status: 401 });
  expect(h.refreshCalls()).toBe(0);
  expect(h.calls).toEqual([{ method: 'DELETE', authorization: null }]);
});
