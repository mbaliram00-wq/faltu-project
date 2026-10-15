import { describe, expect, it } from 'vitest';
import { pushWindowItem, windowItems, windowItemsSince } from './window-kv.js';
/** In-memory KV fixture: records TTL calls so tests can assert passthrough. */
function memWindowKv() {
    const store = new Map();
    const ttlCalls = [];
    const kv = {
        async get(key) {
            return store.get(key) ?? null;
        },
        async set(key, value, ttlSec) {
            ttlCalls.push({ key, ttlSec });
            store.set(key, value);
        },
    };
    return { kv, store, ttlCalls };
}
describe('window-kv', () => {
    it('push slices the window down to cap', async () => {
        const { kv, store } = memWindowKv();
        for (let i = 0; i < 5; i++) {
            await pushWindowItem(kv, 'k', i, { ttlSec: 60, cap: 3 });
        }
        expect(await windowItems(kv, 'k')).toEqual([2, 3, 4]);
        // stored payload is also capped (no unbounded growth under the TTL)
        expect(JSON.parse(store.get('k'))).toHaveLength(3);
    });
    it('passes ttlSec through to the adapter set', async () => {
        const { kv, ttlCalls } = memWindowKv();
        await pushWindowItem(kv, 'k', 'x', { ttlSec: 600, cap: 10 });
        expect(ttlCalls).toEqual([{ key: 'k', ttlSec: 600 }]);
    });
    it('round-trips items through the envelope via windowItems', async () => {
        const { kv } = memWindowKv();
        const item = { deviceId: 'd1', address: 'a1' };
        await pushWindowItem(kv, 'k', item, { ttlSec: 60, cap: 5 });
        await pushWindowItem(kv, 'k', { deviceId: 'd2' }, { ttlSec: 60, cap: 5 });
        expect(await windowItems(kv, 'k')).toEqual([{ deviceId: 'd1', address: 'a1' }, { deviceId: 'd2' }]);
    });
    it('windowItemsSince keeps at >= cutoff and drops older', async () => {
        const { kv, store } = memWindowKv();
        const cutoff = Date.now() - 1000;
        store.set('k', JSON.stringify([
            { at: new Date(cutoff - 2000).toISOString(), item: 'older' },
            { at: new Date(cutoff).toISOString(), item: 'boundary' },
            { at: new Date(cutoff + 2000).toISOString(), item: 'newer' },
        ]));
        expect(await windowItemsSince(kv, 'k', cutoff)).toEqual(['boundary', 'newer']);
    });
    it('returns [] for corrupt JSON instead of throwing', async () => {
        const { kv, store } = memWindowKv();
        store.set('k', '{not json');
        expect(await windowItems(kv, 'k')).toEqual([]);
        expect(await windowItemsSince(kv, 'k', 0)).toEqual([]);
    });
    it('returns [] for non-array JSON payloads', async () => {
        const { kv, store } = memWindowKv();
        store.set('k', '{}');
        expect(await windowItems(kv, 'k')).toEqual([]);
        expect(await windowItemsSince(kv, 'k', 0)).toEqual([]);
    });
    it('drops legacy bare-string entries (pre-envelope keys) instead of crashing', async () => {
        const { kv, store } = memWindowKv();
        store.set('k', JSON.stringify(['2026-08-22T10:00:00.000Z', '2026-08-22T10:01:00.000Z']));
        expect(await windowItems(kv, 'k')).toEqual([]);
        expect(await windowItemsSince(kv, 'k', 0)).toEqual([]);
    });
    it('recovers a clean window when pushing over corrupt JSON', async () => {
        const { kv, store } = memWindowKv();
        store.set('k', '{not json');
        await pushWindowItem(kv, 'k', 'first', { ttlSec: 60, cap: 5 });
        expect(await windowItems(kv, 'k')).toEqual(['first']);
    });
    it('keeps valid envelopes and drops junk entries in the same array', async () => {
        const { kv, store } = memWindowKv();
        const good = { at: '2026-08-22T12:00:00.000Z', item: 'keep' };
        store.set('k', JSON.stringify([good, 'junk', 42, null]));
        expect(await windowItems(kv, 'k')).toEqual(['keep']);
    });
});
//# sourceMappingURL=window-kv.test.js.map