import { describe, expect, it } from 'vitest';
import {
  addItemsRequestStorageKey,
  clearAddItemsRequestKey,
  getOrCreateAddItemsRequestKey,
  isTerminalAddItemsError,
  type SyncKeyValueStore,
} from './add-items-idempotency.js';

function memoryStore(): SyncKeyValueStore & { rows: Map<string, string> } {
  const rows = new Map<string, string>();
  return {
    rows,
    getItem: (key) => rows.get(key) ?? null,
    setItem: (key, value) => { rows.set(key, value); },
    removeItem: (key) => { rows.delete(key); },
  };
}

describe('buyer-web add-items request identity', () => {
  it('reuses the same key after an ambiguous request', () => {
    const storage = memoryStore();
    const first = getOrCreateAddItemsRequestKey(storage, 'order-1', 'product-1');
    expect(getOrCreateAddItemsRequestKey(storage, 'order-1', 'product-1')).toBe(first);
    expect(storage.rows.get(addItemsRequestStorageKey('order-1', 'product-1'))).toBe(first);
  });

  it('creates a new identity after a confirmed success', () => {
    const storage = memoryStore();
    const first = getOrCreateAddItemsRequestKey(storage, 'order-1', 'product-1');
    clearAddItemsRequestKey(storage, 'order-1', 'product-1');
    expect(getOrCreateAddItemsRequestKey(storage, 'order-1', 'product-1')).not.toBe(first);
  });

  it('keeps different orders and products independent', () => {
    const storage = memoryStore();
    const keys = [
      getOrCreateAddItemsRequestKey(storage, 'order-1', 'product-1'),
      getOrCreateAddItemsRequestKey(storage, 'order-2', 'product-1'),
      getOrCreateAddItemsRequestKey(storage, 'order-1', 'product-2'),
    ];
    expect(new Set(keys).size).toBe(3);
  });

  it('fails closed when local storage cannot persist the key', () => {
    const storage: SyncKeyValueStore = {
      getItem: () => null,
      setItem: () => { throw new Error('storage denied'); },
      removeItem: () => {},
    };
    expect(() => getOrCreateAddItemsRequestKey(storage, 'order-1', 'product-1')).toThrow('storage denied');
  });

  it('releases keys only for terminal outcomes, preserving recoverable retries', () => {
    expect(isTerminalAddItemsError({ code: 'CONFLICT', details: { code: 'ADD_ITEMS_PREVIOUSLY_FAILED' } })).toBe(true);
    expect(isTerminalAddItemsError({
      code: 'CONFLICT',
      details: { code: 'ADD_ITEMS_PAYMENT_AMOUNT_MISMATCH', terminal: true, retryWithSameIdempotencyKey: false },
    })).toBe(true);
    expect(isTerminalAddItemsError({
      code: 'CONFLICT',
      details: { code: 'ADD_ITEMS_INVALID_STATUS', terminal: true, retryWithSameIdempotencyKey: false },
    })).toBe(true);
    expect(isTerminalAddItemsError({ code: 'CONFLICT', details: { code: 'ADD_ITEMS_INVALID_STATUS' } })).toBe(false);
    expect(isTerminalAddItemsError({ code: 'ADD_ITEMS_COMPENSATION_FAILED' })).toBe(false);
    expect(isTerminalAddItemsError({ code: 'ADD_ITEMS_RECOVERY_REQUIRED' })).toBe(false);
    expect(isTerminalAddItemsError(new Error('network timeout'))).toBe(false);
  });
});
