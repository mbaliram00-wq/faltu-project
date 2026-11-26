import assert from 'node:assert/strict';
import { it } from 'vitest';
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
  assert.deepEqual(h.calls, [
    { method: 'DELETE', authorization: 'Bearer account-a-old' },
    { method: 'DELETE', authorization: 'Bearer account-a-new' },
  ]);
  assert.equal(h.refreshCalls(), 1);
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
  assert.deepEqual(h.calls, [{ method: 'DELETE', authorization: initial ? `Bearer ${initial}` : null }]);
  assert.equal(h.refreshCalls(), 0, 'an obsolete request must not refresh the current session');
  assert.equal(rejected, true, 'an obsolete mutation must not report success');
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
