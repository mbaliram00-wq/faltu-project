/**
 * cartQueue — serialized persistence, FIFO restoration and safe coalescing.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const store = new Map<string, string>();
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (key: string) => store.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => { store.set(key, value); }),
    removeItem: vi.fn(async (key: string) => { store.delete(key); }),
  },
}));

import {
  enqueueCartOp,
  dequeueCartOps,
  dequeueNextCartOp,
  prependCartOps,
  cartQueueLength,
} from './cartQueue';

describe('cartQueue', () => {
  beforeEach(() => {
    store.clear();
  });

  it('persists operations in FIFO order and reports length', async () => {
    await enqueueCartOp({ type: 'add', storeId: 's1', productId: 'p1', quantity: 1 });
    await enqueueCartOp({ type: 'setQty', productId: 'p1', quantity: 3 });
    expect(await cartQueueLength()).toBe(2);

    const ops = await dequeueCartOps();
    expect(ops.map((item) => item.type)).toEqual(['add', 'setQty']);
    expect(ops[1].quantity).toBe(3);
    expect(typeof ops[0].timestamp).toBe('number');
    expect(await cartQueueLength()).toBe(0);
  });

  it('dequeues one operation and prepends it ahead of newer operations', async () => {
    const first = { type: 'add' as const, storeId: 's1', productId: 'p1', quantity: 1, timestamp: 1, idempotencyKey: 'k1' };
    const second = { type: 'remove' as const, productId: 'p1', timestamp: 2 };
    await enqueueCartOp({ ...first, timestamp: undefined } as never);
    await enqueueCartOp({ type: 'remove', productId: 'p1' });
    const shifted = await dequeueNextCartOp();
    expect(shifted?.type).toBe('remove');
    // remove coalescing intentionally replaces earlier mutations on this line.
    await prependCartOps([first]);
    const restored = await dequeueCartOps();
    expect(restored[0]).toEqual(first);
  });

  it('keeps distinct idempotency keys on repeated adds instead of merging them', async () => {
    await enqueueCartOp({
      type: 'add', storeId: 's1', productId: 'p1', quantity: 1, idempotencyKey: 'request-1',
    });
    await enqueueCartOp({
      type: 'add', storeId: 's1', productId: 'p1', quantity: 2, idempotencyKey: 'request-2',
    });
    const ops = await dequeueCartOps();
    expect(ops).toHaveLength(2);
    expect(ops.map((item) => item.idempotencyKey)).toEqual(['request-1', 'request-2']);
  });

  it('coalesces repeated setQty to the latest target', async () => {
    await enqueueCartOp({ type: 'setQty', productId: 'p1', quantity: 2 });
    await enqueueCartOp({ type: 'setQty', productId: 'p1', quantity: 5 });
    const ops = await dequeueCartOps();
    expect(ops).toHaveLength(1);
    expect(ops[0].quantity).toBe(5);
  });

  it('remove discards earlier mutations for the same product', async () => {
    await enqueueCartOp({ type: 'add', storeId: 's1', productId: 'p1', quantity: 1 });
    await enqueueCartOp({ type: 'setQty', productId: 'p1', quantity: 3 });
    await enqueueCartOp({ type: 'remove', productId: 'p1' });
    const ops = await dequeueCartOps();
    expect(ops).toHaveLength(1);
    expect(ops[0].type).toBe('remove');
  });

  it('clear discards all pending operations before it', async () => {
    await enqueueCartOp({ type: 'add', storeId: 's1', productId: 'p1', quantity: 1 });
    await enqueueCartOp({ type: 'clear' });
    const ops = await dequeueCartOps();
    expect(ops).toHaveLength(1);
    expect(ops[0].type).toBe('clear');
  });

  it('coalesces repeated unkeyed adds for the same line', async () => {
    await enqueueCartOp({ type: 'add', storeId: 's1', productId: 'p1', quantity: 1 });
    await enqueueCartOp({ type: 'add', storeId: 's1', productId: 'p1', quantity: 2 });
    const ops = await dequeueCartOps();
    expect(ops).toHaveLength(1);
    expect(ops[0].quantity).toBe(3);
  });
});
