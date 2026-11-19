import { describe, expect, it } from 'vitest';
import {
  addItemsRequestStorageKey,
  clearAddItemsRequestKey,
  getOrCreateAddItemsRequestKey,
  isTerminalAddItemsError,
  type AsyncKeyValueStore,
} from './addItemsIdempotency.js';

function memoryStore(): AsyncKeyValueStore & { rows: Map<string, string> } {
  const rows = new Map<string, string>();
  return {
    rows,
    getItem: async (key) => rows.get(key) ?? null,
    setItem: async (key, value) => { rows.set(key, value); },
    removeItem: async (key) => { rows.delete(key); },
  };
}

describe('post-checkout add-items request identity', () => {
  it('reuses a persisted key for an ambiguous retry', async () => {
    const storage = memoryStore();
    const first = await getOrCreateAddItemsRequestKey(storage, 'order-1', 'product-1', 1);
    const retry = await getOrCreateAddItemsRequestKey(storage, 'order-1', 'product-1', 1);

    expect(first).toMatch(/^[A-Za-z0-9._:-]{8,128}$/);
    expect(retry).toBe(first);
    expect(storage.rows.get(addItemsRequestStorageKey('order-1', 'product-1', 1))).toBe(first);
  });

  it('creates a new key after confirmed success so identical intentional adds remain possible', async () => {
    const storage = memoryStore();
    const first = await getOrCreateAddItemsRequestKey(storage, 'order-1', 'product-1', 1);
    await clearAddItemsRequestKey(storage, 'order-1', 'product-1', 1);
    const second = await getOrCreateAddItemsRequestKey(storage, 'order-1', 'product-1', 1);

    expect(second).not.toBe(first);
  });

  it('isolates request identity by order and line payload', async () => {
    const storage = memoryStore();
    const first = await getOrCreateAddItemsRequestKey(storage, 'order-1', 'product-1', 1);
    const differentOrder = await getOrCreateAddItemsRequestKey(storage, 'order-2', 'product-1', 1);
    const differentProduct = await getOrCreateAddItemsRequestKey(storage, 'order-1', 'product-2', 1);

    expect(new Set([first, differentOrder, differentProduct]).size).toBe(3);
  });

  it('fails closed when durable storage cannot persist the key', async () => {
    const storage: AsyncKeyValueStore = {
      getItem: async () => null,
      setItem: async () => { throw new Error('storage unavailable'); },
      removeItem: async () => {},
    };

    await expect(getOrCreateAddItemsRequestKey(storage, 'order-1', 'product-1')).rejects.toThrow('storage unavailable');
  });

  it('recognizes only durable terminal rejections', () => {
    expect(isTerminalAddItemsError({ code: 'AMOUNT_SYNC_REQUIRES_NEW_CHARGE' })).toBe(true);
    expect(isTerminalAddItemsError({ code: 'CONFLICT', details: { code: 'ADD_ITEMS_PREVIOUSLY_FAILED' } })).toBe(true);
    expect(isTerminalAddItemsError({ code: 'ADD_ITEMS_RECOVERY_REQUIRED' })).toBe(false);
    expect(isTerminalAddItemsError(new Error('network timeout'))).toBe(false);
  });
});
