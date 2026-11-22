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

describe('quick-buy order idempotency', () => {
  it('keeps the same request key across retries and app restarts', async () => {
    const s = storage();
    const first = await getOrCreateQuickBuyKey(s, 'buyer1', 'store1', 'product1');
    const retry = await getOrCreateQuickBuyKey(s, 'buyer1', 'store1', 'product1');
    expect(retry).toBe(first);
    expect(s.setItem).toHaveBeenCalledTimes(1);
    expect(first).toMatch(/^quick-buy-/);
  });

  it('generates a fresh key after successful completion', async () => {
    const s = storage();
    const first = await getOrCreateQuickBuyKey(s, 'buyer1', 'store1', 'product1');
    await clearQuickBuyKey(s, 'buyer1', 'store1', 'product1');
    const next = await getOrCreateQuickBuyKey(s, 'buyer1', 'store1', 'product1');
    expect(next).not.toBe(first);
  });

  it('isolates buyers, stores and products', async () => {
    const s = storage();
    const a = await getOrCreateQuickBuyKey(s, 'buyerA', 'store1', 'product1');
    expect(await getOrCreateQuickBuyKey(s, 'buyerB', 'store1', 'product1')).not.toBe(a);
    expect(await getOrCreateQuickBuyKey(s, 'buyerA', 'store2', 'product1')).not.toBe(a);
    expect(await getOrCreateQuickBuyKey(s, 'buyerA', 'store1', 'product2')).not.toBe(a);
  });

  it('fails closed when the idempotency key cannot be persisted', async () => {
    const s = storage();
    s.setItem.mockRejectedValueOnce(new Error('Storage unavailable'));
    await expect(getOrCreateQuickBuyKey(s, 'buyer1', 'store1', 'product1'))
      .rejects.toThrow('Storage unavailable');
  });

  it('rejects missing identity fields', () => {
    expect(() => quickBuyStorageKey('', 'store1', 'product1')).toThrow();
  });
});
