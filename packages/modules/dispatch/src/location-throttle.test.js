import { describe, it, expect, beforeEach } from 'vitest';
import { assertPingAllowed, LOCATION_PING_MIN_INTERVAL_SEC, LOCATION_BATCH_MIN_INTERVAL_SEC } from './location.js';
function memKv() {
    const store = new Map();
    return {
        store,
        get: async (k) => store.get(k) ?? null,
        set: async (k, v, _ttl) => {
            store.set(k, v);
        },
    };
}
describe('assertPingAllowed (LOCATION_INGESTION.md 1/5s throttle)', () => {
    let kv;
    beforeEach(() => {
        kv = memKv();
    });
    it('first ping passes and stamps the rate key', async () => {
        await assertPingAllowed(kv, 'r1');
        expect(kv.store.get(`faltu:loc:rate:r1`)).toBe('1');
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
    it('batch ingest uses 1/10s window (LOCATION_INGESTION.md rate table)', async () => {
        await assertPingAllowed(kv, 'r1', LOCATION_BATCH_MIN_INTERVAL_SEC);
        await expect(assertPingAllowed(kv, 'r1', LOCATION_BATCH_MIN_INTERVAL_SEC)).rejects.toMatchObject({
            statusCode: 429,
            headers: { 'Retry-After': String(LOCATION_BATCH_MIN_INTERVAL_SEC) },
        });
        // the 10s batch window also blocks a single ping for the same rider
        // (Retry-After mirrors the interval requested by the blocked call)
        await expect(assertPingAllowed(kv, 'r1', LOCATION_PING_MIN_INTERVAL_SEC)).rejects.toMatchObject({
            statusCode: 429,
            headers: { 'Retry-After': String(LOCATION_PING_MIN_INTERVAL_SEC) },
        });
    });
});
//# sourceMappingURL=location-throttle.test.js.map