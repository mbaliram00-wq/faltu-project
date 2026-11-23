import { describe, expect, it } from 'vitest';
import { clearQuickBuyKey, getOrCreateQuickBuyKey, quickBuyStorageKey } from './quick-buy-idempotency.js';

function storage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
}

const delivery = { lat: 25.6, lng: 85.1 };

describe('buyer-web quick-buy idempotency', () => {
  it('reuses a pending key but generates a fresh key after success', () => {
    const store = storage();
    const first = getOrCreateQuickBuyKey(store, 'buyer-a', 'outlet-a', 'p1', delivery);
    expect(getOrCreateQuickBuyKey(store, 'buyer-a', 'outlet-a', 'p1', delivery)).toBe(first);
    clearQuickBuyKey(store, 'buyer-a', 'outlet-a', 'p1');
    expect(getOrCreateQuickBuyKey(store, 'buyer-a', 'outlet-a', 'p1', delivery)).not.toBe(first);
  });

  it('does not reuse an order across buyers', () => {
    const store = storage();
    const first = getOrCreateQuickBuyKey(store, 'buyer-a', 'outlet-a', 'p1', delivery);
    expect(getOrCreateQuickBuyKey(store, 'buyer-b', 'outlet-a', 'p1', delivery)).not.toBe(first);
  });

  it('fails before ordering when storage is unavailable', () => {
    const s = storage();
    s.setItem = () => { throw new Error('Storage denied'); };
    expect(() => getOrCreateQuickBuyKey(s, 'buyer-a', 'outlet-a', 'p1', delivery)).toThrow('Storage denied');
  });

  it('prevents reusing an in-flight key for a changed address', () => {
    const s = storage();
    getOrCreateQuickBuyKey(s, 'buyer-a', 'outlet-a', 'p1', delivery);
    expect(() => getOrCreateQuickBuyKey(s, 'buyer-a', 'outlet-a', 'p1', { lat: 26.2, lng: 85.1 }))
      .toThrow('delivery address changed');
  });

  it('refuses unreadable legacy intent rather than risk a duplicate payment', () => {
    const s = storage();
    s.setItem(quickBuyStorageKey('buyer-a', 'outlet-a', 'p1'), 'quick-buy-old-intent');
    expect(() => getOrCreateQuickBuyKey(s, 'buyer-a', 'outlet-a', 'p1', delivery))
      .toThrow('previous purchase is unresolved');
  });

  it('rejects blank buyer identifiers', () => {
    expect(() => quickBuyStorageKey('', 'outlet-a', 'p1')).toThrow();
  });
});
