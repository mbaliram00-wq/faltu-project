import { describe, expect, it } from 'vitest';
import { buildOrdersScopeKey, snapshotForScope, riderDetailKey, completeRiderDetail } from './order-sync.js';

describe('restaurant order snapshot scope', () => {
  it('canonicalizes the selected outlet set', () => {
    expect(buildOrdersScopeKey({ userId: 'p1', role: 'partner', storeId: 's1', storeIds: ['b', 'a'] }))
      .toBe(buildOrdersScopeKey({ userId: 'p1', role: 'partner', storeId: 's1', storeIds: ['a', 'b'] }));
  });

  it('does not reuse orders across outlet, account, role or store changes', () => {
    const key = buildOrdersScopeKey({ userId: 'p1', role: 'partner', storeId: 's1', storeIds: ['a'] });
    const snapshot = { scopeKey: key, orders: [{ id: 'order-a' }] };
    expect(snapshotForScope(snapshot, key)).toBe(snapshot);
    expect(snapshotForScope(snapshot, buildOrdersScopeKey({ userId: 'p1', role: 'partner', storeId: 's1', storeIds: ['b'] }))).toBeNull();
    expect(snapshotForScope(snapshot, buildOrdersScopeKey({ userId: 'p2', role: 'partner', storeId: 's1', storeIds: ['a'] }))).toBeNull();
    expect(snapshotForScope(snapshot, buildOrdersScopeKey({ userId: 'p1', role: 'manager', storeId: 's1' }))).toBeNull();
    expect(snapshotForScope(snapshot, buildOrdersScopeKey({ userId: 'p1', role: 'partner', storeId: 's2', storeIds: ['a'] }))).toBeNull();
  });
});

import type { RiderDetail } from './order-sync.js';

describe('rider detail recovery', () => {
  it('keys by scope, order and exact status, not a display bucket', () => {
    expect(riderDetailKey(null, 'o1', 'PACKED')).toBeNull();
    expect(riderDetailKey('s1', 'o1', 'PACKED')).not.toBe(riderDetailKey('s1', 'o1', 'ASSIGNED'));
    expect(riderDetailKey('s1', 'o1', 'PICKED_UP')).not.toBe(riderDetailKey('s1', 'o1', 'IN_TRANSIT'));
    expect(riderDetailKey('s1', 'o1', 'ASSIGNED')).not.toBe(riderDetailKey('s2', 'o1', 'ASSIGNED'));
    expect(riderDetailKey('s1', 'o1', 'ASSIGNED')).not.toBe(riderDetailKey('s1', 'o2', 'ASSIGNED'));
  });

  it('ignores late responses after scope invalidation and replacement', () => {
    const key = riderDetailKey('s1', 'o1', 'ASSIGNED')!;
    const old: RiderDetail = { state: 'loading' };
    const next: RiderDetail = { state: 'loading' };
    const cache = new Map<string, RiderDetail>([[key, old]]);
    cache.clear();
    expect(completeRiderDetail(cache, key, old, { state: 'ready', text: 'old rider' })).toBe(false);
    cache.set(key, next);
    expect(completeRiderDetail(cache, key, old, { state: 'error' })).toBe(false);
    expect(completeRiderDetail(cache, key, next, { state: 'ready', text: 'new rider' })).toBe(true);
    expect(cache.get(key)).toEqual({ state: 'ready', text: 'new rider' });
  });

  it('allows a failed request to be replaced by a retry', () => {
    const key = riderDetailKey('s1', 'o1', 'ASSIGNED')!;
    const first: RiderDetail = { state: 'loading' };
    const retry: RiderDetail = { state: 'loading' };
    const cache = new Map<string, RiderDetail>([[key, first]]);
    expect(completeRiderDetail(cache, key, first, { state: 'error' })).toBe(true);
    cache.set(key, retry);
    expect(completeRiderDetail(cache, key, first, { state: 'ready', text: 'old' })).toBe(false);
    expect(completeRiderDetail(cache, key, retry, { state: 'ready', text: 'confirmed' })).toBe(true);
  });
});
