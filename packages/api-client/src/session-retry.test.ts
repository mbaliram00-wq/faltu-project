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

it('permits a bounded retry after successful same-session credential rotation', async () => {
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


// Regression acceptance for explicit lifecycle generation. These fixtures use
// synthetic opaque credentials and deterministic deferred promises, no network.
it('does not dispatch a retired mutation after initial async credential acquisition', async () => {
  let generation = 1;
  const credentialRead = deferred<string>();
  const calls: string[] = [];
  const fetchImpl: typeof fetch = async (_input, init) => {
    calls.push(new Headers(init?.headers).get('authorization') ?? '');
    return new Response('{}', { status: 200 });
  };
  const client = createApiClient({
    baseUrl: 'https://api.example.test',
    getSessionGeneration: () => generation,
    getToken: () => credentialRead.promise,
    fetchImpl,
  });
  const pending = client.clearCart().then(() => false, () => true);
  generation = 2;
  credentialRead.resolve('account-b-opaque');
  expect(await pending).toBe(true);
  expect(calls).toEqual([]);
});

it('does not publish an authenticated response after a same-account session is retired', async () => {
  let generation = 1;
  const started = deferred<void>();
  const response = deferred<Response>();
  const fetchImpl: typeof fetch = async () => {
    started.resolve(undefined);
    return response.promise;
  };
  const client = createApiClient({
    baseUrl: 'https://api.example.test',
    getSessionGeneration: () => generation,
    getToken: () => 'account-a-opaque',
    fetchImpl,
  });
  const pending = client.me().then(() => false, () => true);
  await started.promise;
  // The logical login changed even if the credential fixture did not.
  generation = 2;
  response.resolve(new Response(JSON.stringify({ sub: 'account-a', role: 'buyer' }), { status: 200 }));
  expect(await pending).toBe(true);
});

it('allows an authenticated response after a credential rotation within the same generation', async () => {
  let token = 'account-a-opaque-old';
  const started = deferred<void>();
  const response = deferred<Response>();
  const client = createApiClient({
    baseUrl: 'https://api.example.test',
    getSessionGeneration: () => 1,
    getToken: () => token,
    fetchImpl: async () => {
      started.resolve(undefined);
      return response.promise;
    },
  });
  const pending = client.me();
  await started.promise;
  token = 'account-a-opaque-new';
  response.resolve(new Response(JSON.stringify({ sub: 'account-a', role: 'buyer' }), { status: 200 }));
  await expect(pending).resolves.toMatchObject({ sub: 'account-a', role: 'buyer' });
});

it('does not publish a successful 401-retry response after the session is retired', async () => {
  let generation = 1;
  let call = 0;
  const retryStarted = deferred<void>();
  const retryResponse = deferred<Response>();
  const client = createApiClient({
    baseUrl: 'https://api.example.test',
    getSessionGeneration: () => generation,
    getToken: () => 'account-a-opaque',
    onUnauthorized: async () => {},
    fetchImpl: async () => {
      call += 1;
      if (call === 1) {
        return new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'expired' } }), { status: 401 });
      }
      retryStarted.resolve(undefined);
      return retryResponse.promise;
    },
  });
  const pending = client.me().then(() => false, () => true);
  await retryStarted.promise;
  generation = 2;
  retryResponse.resolve(new Response(JSON.stringify({ sub: 'account-a', role: 'buyer' }), { status: 200 }));
  expect(await pending).toBe(true);
});

it('does not serve a cached 304 body after the session is retired', async () => {
  let generation = 1;
  let call = 0;
  const notModifiedStarted = deferred<void>();
  const notModified = deferred<Response>();
  const client = createApiClient({
    baseUrl: 'https://api.example.test',
    getSessionGeneration: () => generation,
    getToken: () => 'account-a-opaque',
    fetchImpl: async () => {
      call += 1;
      if (call === 1) {
        return new Response(JSON.stringify({ sub: 'account-a', role: 'buyer' }), { status: 200 });
      }
      notModifiedStarted.resolve(undefined);
      return notModified.promise;
    },
  });
  await expect(client.me()).resolves.toMatchObject({ sub: 'account-a' });
  const pending = client.me().then(() => false, () => true);
  await notModifiedStarted.promise;
  generation = 2;
  notModified.resolve(new Response(null, { status: 304 }));
  expect(await pending).toBe(true);
});
