import { describe, it, expect, beforeEach } from 'vitest';
import { assertPingAllowed, LOCATION_PING_MIN_INTERVAL_SEC, type LocationKv } from './location.js';

function memKv(): LocationKv & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    get: async (k) => store.get(k) ?? null,
    set: async (k, v, _ttl) => {
      store.set(k, v);
    },
  };
}

describe('assertPingAllowed (LOCATION_INGESTION.md 1/5s throttle)', () => {
  let kv: ReturnType<typeof memKv>;
  beforeEach(() => {
    kv = memKv();
  });

  it('first ping passes and stamps the rate key', async () => {
    await assertPingAllowed(kv, 'r1');
    expect(kv.store.get(`werone:loc:rate:r1`)).toBe('1');
  });

  it('second ping within window → 429 RATE_LIMITED with Retry-After', async () => {
    await assertPingAllowed(kv, 'r1');
    await expect(assertPingAllowed(kv, 'r1')).rejects.toMatchObject({
      statusCode: 429,
      code: 'RATE_LIMITED',
      headers: { 'Retry-After': String(LOCATION_PING_MIN_INTERVAL_SEC) },
    });
  });

  it('throttle is per rider', async () => {
    await assertPingAllowed(kv, 'r1');
    await expect(assertPingAllowed(kv, 'r2')).resolves.toBeUndefined();
  });
});
