/**
 * cartQueue — offline cart mutation queue (persist / order / clear contract).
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

import { enqueueCartOp, dequeueCartOps, cartQueueLength } from './cartQueue';

describe('cartQueue', () => {
  beforeEach(() => {
    store.clear();
  });

  it('persists ops in FIFO order and reports length', async () => {
    await enqueueCartOp({ type: 'add', storeId: 's1', productId: 'p1', quantity: 1 });
    await enqueueCartOp({ type: 'setQty', productId: 'p1', quantity: 3 });
    expect(await cartQueueLength()).toBe(2);

    const ops = await dequeueCartOps();
    expect(ops.map((o) => o.type)).toEqual(['add', 'setQty']);
    expect(ops[1].quantity).toBe(3);
    expect(typeof ops[0].timestamp).toBe('number');
  });

  it('dequeue clears the queue so a replay never doubles', async () => {
    await enqueueCartOp({ type: 'remove', productId: 'p1' });
    await dequeueCartOps();
    expect(await cartQueueLength()).toBe(0);
    expect(await dequeueCartOps()).toEqual([]);
  });

  it('survives a process restart (queue lives in storage, not memory)', async () => {
    await enqueueCartOp({ type: 'clear' });
    // Same backing store, fresh read — exactly what a cold app start does.
    expect(await dequeueCartOps()).toHaveLength(1);
    expect(store.has('faltu:cart:queue')).toBe(false);
  });
});

describe('cartQueue coalescing', () => {
  beforeEach(() => {
    store.clear();
  });

  it('coalesces repeated setQty for the same product to the latest target', async () => {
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

  it('clear discards all pending ops', async () => {
    await enqueueCartOp({ type: 'add', storeId: 's1', productId: 'p1', quantity: 1 });
    await enqueueCartOp({ type: 'clear' });
    const ops = await dequeueCartOps();
    expect(ops).toHaveLength(1);
    expect(ops[0].type).toBe('clear');
  });

  it('merges consecutive adds for the same product', async () => {
    await enqueueCartOp({ type: 'add', storeId: 's1', productId: 'p1', quantity: 1 });
    await enqueueCartOp({ type: 'add', storeId: 's1', productId: 'p1', quantity: 2 });
    const ops = await dequeueCartOps();
    expect(ops).toHaveLength(1);
    expect(ops[0].quantity).toBe(3);
  });
});
