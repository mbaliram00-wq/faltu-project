import { it, expect, vi } from 'vitest';
import { createApiClient } from './index.js';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

// Synthetic bearer credentials and a deferred HTTP response; no network or
// real user data. A delayed 401 must not give a prior mutation new ownership.
function setup(initialToken: string | null, rotateTo?: string, generation?: number | null) {
  let token: string | null | (() => Promise<string | null>) = initialToken;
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
    getToken: () => typeof token === 'function' ? token() : token,
    ...(generation !== undefined ? { getSessionGeneration: () => generation ?? null } : {}),
    onUnauthorized: async () => {
      refreshCalls += 1;
      if (rotateTo !== undefined) token = rotateTo;
    },
    fetchImpl,
  });
  return {
    client, calls, started: started.promise,
    refreshCalls: () => refreshCalls,
    setToken: (next: typeof token) => { token = next; },
    setGeneration: (next: number | null) => { generation = next; },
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

it('reuses a credential already rotated within this session on a delayed 401', async () => {
  const h = setup('account-a-old', undefined, 1);
  const pending = h.client.me();
  await h.started;
  h.setToken('account-a-new');
  h.unauthorized();
  await pending;
  expect(h.refreshCalls()).toBe(0);
  expect(h.calls).toEqual([
    { method: 'GET', authorization: 'Bearer account-a-old' },
    { method: 'GET', authorization: 'Bearer account-a-new' },
  ]);
});

it('rejects a legacy refresh that briefly lost the bearer even if the old value reappears', async () => {
  let token: string | null = 'account-a';
  let fetches = 0;
  const client = createApiClient({
    baseUrl: 'https://api.example.test',
    getToken: () => token,
    onUnauthorized: async () => {
      token = null;
      await Promise.resolve();
      token = 'account-a';
    },
    fetchImpl: async () => new Response('{}', { status: ++fetches === 1 ? 401 : 200 }),
  });
  await expect(client.clearCart()).rejects.toMatchObject({ status: 401 });
  expect(fetches).toBe(1);
});

it.each([
  { label: 'same bearer after re-login', token: 'account-a', generation: 1 },
  { label: 'anonymous session becoming authenticated', token: null, generation: null },
])('does not recover a stale 401 with $label', async ({ token, generation }) => {
  const h = setup(token, undefined, generation);
  const pending = h.client.me();
  await h.started;
  h.setGeneration(2);
  h.setToken('account-a');
  h.unauthorized();
  await expect(pending).rejects.toMatchObject({ code: 'SESSION_RETIRED' });
  expect(h.refreshCalls()).toBe(0);
  expect(h.calls).toHaveLength(1);
});

it('rechecks session ownership after awaiting the credential before refresh', async () => {
  const h = setup('account-a', undefined, 1);
  const pending = h.client.clearCart();
  await h.started;
  const reading = deferred<void>();
  const read = deferred<string>();
  h.setToken(() => {
    reading.resolve();
    return read.promise;
  });
  h.unauthorized();
  await reading.promise;
  h.setGeneration(2);
  read.resolve('account-a');
  await expect(pending).rejects.toMatchObject({ code: 'SESSION_RETIRED' });
  expect(h.refreshCalls()).toBe(0);
  expect(h.calls).toHaveLength(1);
});

it.each([
  { label: 'account switch', generation: 1, next: 'account-b', nextGeneration: 2 },
  { label: 'logout', generation: 1, next: null, nextGeneration: 2 },
  { label: 'bearer loss', generation: 1, next: null, nextGeneration: 1 },
  { label: 'unproven rotation', generation: null, next: 'account-b', nextGeneration: null },
])('does not dispatch if $label occurs during the final asynchronous retry credential read',
  async ({ generation, next, nextGeneration }) => {
    let token: string | null = 'account-a';
    let refreshed = false;
    let observedRefresh = false;
    const retryRead = deferred<void>();
    const release = deferred<void>();
    const calls: Array<string | null> = [];
    const client = createApiClient({
      baseUrl: 'https://api.example.test',
      getSessionGeneration: () => generation,
      getToken: () => {
        if (observedRefresh) {
          retryRead.resolve();
          return release.promise.then(() => token);
        }
        observedRefresh = refreshed;
        return token;
      },
      onUnauthorized: async () => {
        token = 'account-a-rotated';
        await Promise.resolve();
        refreshed = true;
      },
      fetchImpl: async (_input, init) => {
        calls.push(new Headers(init?.headers).get('authorization'));
        return new Response('{}', { status: calls.length === 1 ? 401 : 200 });
      },
    });
    const pending = client.clearCart();
    await retryRead.promise;
    generation = nextGeneration;
    token = next;
    release.resolve();
    await expect(pending).rejects.toMatchObject({ status: 401 });
    expect(calls).toEqual(['Bearer account-a']);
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

it('does not replay an unscoped browser read using a different cookie session', async () => {
  vi.stubGlobal('document', { cookie: 'faltu_csrf=first' });
  try {
    const h = setup(null);
    const pending = h.client.me();
    await h.started;
    vi.stubGlobal('document', { cookie: 'faltu_csrf=second' });
    h.unauthorized();
    await expect(pending).rejects.toMatchObject({ status: 401 });
    expect(h.refreshCalls()).toBe(0);
    expect(h.calls).toHaveLength(1);
  } finally {
    vi.unstubAllGlobals();
  }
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

it('does not reuse a 304 body cached by a different cookie session', async () => {
  let generation = 1;
  const client = createApiClient({
    baseUrl: 'https://api.example.test',
    getSessionGeneration: () => generation,
    fetchImpl: async () => generation === 1
      ? new Response(JSON.stringify({ sub: 'account-a' }), { status: 200 })
      : new Response(null, { status: 304 }),
  });
  await expect(client.me()).resolves.toMatchObject({ sub: 'account-a' });
  generation = 2;
  await expect(client.me()).rejects.toMatchObject({ status: 304 });
});

it('publishes a committed order conflict from the single retry instead of the original 401', async () => {
  const details = { code: 'CHECKOUT_ALREADY_PLACED', orderId: '7e2da941-9563-4e18-a312-d8f9cf07a19f' };
  const fetchImpl = vi.fn()
    .mockResolvedValueOnce(new Response('{}', { status: 401 }))
    .mockResolvedValueOnce(Response.json({ error: { code: 'CONFLICT', message: 'Already placed', details } }, { status: 409 }));
  const client = createApiClient({
    baseUrl: 'https://api.example.test', getToken: () => 'opaque', getSessionGeneration: () => 1,
    onUnauthorized: async () => {}, fetchImpl,
  });
  await expect(client.checkoutCart({ quoteId: 'original', paymentMethod: 'COD' }))
    .rejects.toMatchObject({ status: 409, code: 'CONFLICT', details });
  expect(fetchImpl).toHaveBeenCalledTimes(2);
});
