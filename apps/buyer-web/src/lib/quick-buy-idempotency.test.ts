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

describe('buyer-web quick-buy idempotency', () => {
  it('reuses a pending key but generates a fresh key after success', () => {
    const store = storage();
    const first = getOrCreateQuickBuyKey(store, 'buyer-a', 'outlet-a', 'p1');
    expect(getOrCreateQuickBuyKey(store, 'buyer-a', 'outlet-a', 'p1')).toBe(first);
    clearQuickBuyKey(store, 'buyer-a', 'outlet-a', 'p1');
    expect(getOrCreateQuickBuyKey(store, 'buyer-a', 'outlet-a', 'p1')).not.toBe(first);
  });

  it('does not reuse an order across buyers', () => {
    const store = storage();
    const first = getOrCreateQuickBuyKey(store, 'buyer-a', 'outlet-a', 'p1');
    expect(getOrCreateQuickBuyKey(store, 'buyer-b', 'outlet-a', 'p1')).not.toBe(first);
  });

  it('fails before ordering when storage is unavailable', () => {
    const s = storage();
    s.setItem = () => { throw new Error('Storage denied'); };
    expect(() => getOrCreateQuickBuyKey(s, 'buyer-a', 'outlet-a', 'p1')).toThrow('Storage denied');
  });

  it('rejects blank buyer identifiers', () => {
    expect(() => quickBuyStorageKey('', 'outlet-a', 'p1')).toThrow();
  });
});
