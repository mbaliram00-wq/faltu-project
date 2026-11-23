import { describe, expect, it, vi } from 'vitest';
import { getOrCreateQuickBuyKey, clearQuickBuyKey, quickBuyStorageKey } from './quickBuyIdempotency.js';

function storage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: vi.fn(async (key: string) => data.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => { data.set(key, value); }),
    removeItem: vi.fn(async (key: string) => { data.delete(key); }),
  };
}

const delivery = { lat: 25.6, lng: 85.1 };

describe('quick-buy order idempotency', () => {
  it('keeps the same request key across retries and app restarts', async () => {
    const s = storage();
    const first = await getOrCreateQuickBuyKey(s, 'buyer1', 'store1', 'product1', delivery);
    const retry = await getOrCreateQuickBuyKey(s, 'buyer1', 'store1', 'product1', delivery);
    expect(retry).toBe(first);
    expect(s.setItem).toHaveBeenCalledTimes(1);
    expect(first).toMatch(/^quick-buy-/);
  });

  it('generates a fresh key after successful completion', async () => {
    const s = storage();
    const first = await getOrCreateQuickBuyKey(s, 'buyer1', 'store1', 'product1', delivery);
    await clearQuickBuyKey(s, 'buyer1', 'store1', 'product1');
    const next = await getOrCreateQuickBuyKey(s, 'buyer1', 'store1', 'product1', delivery);
    expect(next).not.toBe(first);
  });

  it('isolates buyers, stores and products', async () => {
    const s = storage();
    const a = await getOrCreateQuickBuyKey(s, 'buyerA', 'store1', 'product1', delivery);
    expect(await getOrCreateQuickBuyKey(s, 'buyerB', 'store1', 'product1', delivery)).not.toBe(a);
    expect(await getOrCreateQuickBuyKey(s, 'buyerA', 'store2', 'product1', delivery)).not.toBe(a);
    expect(await getOrCreateQuickBuyKey(s, 'buyerA', 'store1', 'product2', delivery)).not.toBe(a);
  });

  it('fails closed when the idempotency key cannot be persisted', async () => {
    const s = storage();
    s.setItem.mockRejectedValueOnce(new Error('Storage unavailable'));
    await expect(getOrCreateQuickBuyKey(s, 'buyer1', 'store1', 'product1', delivery))
      .rejects.toThrow('Storage unavailable');
  });

  it('refuses to replay the same order key at a different address', async () => {
    const s = storage();
    const original = await getOrCreateQuickBuyKey(s, 'buyer1', 'store1', 'product1', delivery);
    await expect(getOrCreateQuickBuyKey(s, 'buyer1', 'store1', 'product1', { lat: 25.7, lng: 85.1 }))
      .rejects.toThrow('delivery address changed');
    expect(s.data.size).toBe(1);
    expect(JSON.parse([...s.data.values()][0]!).requestKey).toBe(original);
  });

  it('fails closed on a legacy unresolved key with no recorded destination', async () => {
    const s = storage();
    s.data.set(quickBuyStorageKey('buyer1', 'store1', 'product1'), 'quick-buy-legacy-key-0001');
    await expect(getOrCreateQuickBuyKey(s, 'buyer1', 'store1', 'product1', delivery))
      .rejects.toThrow('previous purchase is unresolved');
  });

  it('requires valid delivery coordinates before persisting a request', async () => {
    const s = storage();
    await expect(getOrCreateQuickBuyKey(s, 'buyer1', 'store1', 'product1', {
      lat: Number.NaN, lng: 0,
    })).rejects.toThrow('valid delivery location');
    expect(s.setItem).not.toHaveBeenCalled();
  });

  it('rejects missing identity fields', () => {
    expect(() => quickBuyStorageKey('', 'store1', 'product1')).toThrow();
  });
});
