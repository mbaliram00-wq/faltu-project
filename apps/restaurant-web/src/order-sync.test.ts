import { describe, expect, it } from 'vitest';
import { buildOrdersScopeKey, snapshotForScope } from './order-sync.js';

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
