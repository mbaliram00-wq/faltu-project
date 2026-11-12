/**
 * cartQueue — buyer-scoped durable persistence, FIFO acknowledgement and safe coalescing.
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
  peekNextCartOp,
  acknowledgeNextCartOp,
  cartQueueLength,
} from './cartQueue';

const BUYER_A = '11111111-1111-4111-8111-111111111111';
const BUYER_B = '22222222-2222-4222-8222-222222222222';
const keyFor = (buyerId: string) => `faltu:cart:queue:${buyerId}`;

describe('cartQueue', () => {
  beforeEach(() => {
    store.clear();
  });

  it('persists each buyer queue in FIFO order and reports its length', async () => {
    await enqueueCartOp(BUYER_A, { type: 'add', storeId: 's1', productId: 'p1', quantity: 1 });
    await enqueueCartOp(BUYER_A, { type: 'setQty', productId: 'p1', quantity: 3 });
    expect(await cartQueueLength(BUYER_A)).toBe(2);

    const ops = await dequeueCartOps(BUYER_A);
    expect(ops.map((item) => item.type)).toEqual(['add', 'setQty']);
    expect(ops[1].quantity).toBe(3);
    expect(typeof ops[0].timestamp).toBe('number');
    expect(await cartQueueLength(BUYER_A)).toBe(0);
  });

  it('peeks without removing until the API result is acknowledged', async () => {
    const first = {
      type: 'add' as const,
      storeId: 's1',
      productId: 'p1',
      quantity: 1,
      timestamp: 1,
      idempotencyKey: 'k1',
    };
    store.set(keyFor(BUYER_A), JSON.stringify([first]));
    expect(await peekNextCartOp(BUYER_A)).toEqual(first);
    expect(await cartQueueLength(BUYER_A)).toBe(1);

    await enqueueCartOp(BUYER_A, { type: 'remove', productId: 'p2' });
    expect(await acknowledgeNextCartOp(BUYER_A, first)).toBe(true);
    expect(await dequeueCartOps(BUYER_A)).toHaveLength(1);
  });

  it('does not acknowledge a stale head after a newer remove replaced it', async () => {
    const first = {
      type: 'add' as const,
      storeId: 's1',
      productId: 'p1',
      quantity: 1,
      timestamp: 1,
      idempotencyKey: 'k1',
    };
    store.set(keyFor(BUYER_A), JSON.stringify([first]));
    expect(await peekNextCartOp(BUYER_A)).toEqual(first);

    await enqueueCartOp(BUYER_A, { type: 'remove', productId: 'p1' });
    expect(await acknowledgeNextCartOp(BUYER_A, first)).toBe(false);
    const remaining = await dequeueCartOps(BUYER_A);
    expect(remaining).toHaveLength(1);
    expect(remaining[0].type).toBe('remove');
  });

  it('does not expose one buyer queued mutations to another buyer', async () => {
    await enqueueCartOp(BUYER_A, { type: 'add', storeId: 'store-a', productId: 'product-a', quantity: 1 });
    await enqueueCartOp(BUYER_B, { type: 'remove', productId: 'product-b' });

    expect(await cartQueueLength(BUYER_A)).toBe(1);
    expect(await cartQueueLength(BUYER_B)).toBe(1);
    expect((await dequeueCartOps(BUYER_A)).map((item) => item.productId)).toEqual(['product-a']);
    expect((await dequeueCartOps(BUYER_B)).map((item) => item.productId)).toEqual(['product-b']);
  });

  it('requires a UUID v4 buyer identity for every storage operation', () => {
    expect(() => enqueueCartOp('not-a-buyer', { type: 'clear' })).toThrow(/authenticated buyer UUID/);
    expect(() => peekNextCartOp('not-a-buyer')).toThrow(/authenticated buyer UUID/);
    expect(() => acknowledgeNextCartOp('not-a-buyer', {
      type: 'clear', timestamp: 1,
    })).toThrow(/authenticated buyer UUID/);
  });

  it('keeps distinct idempotency keys on repeated adds instead of merging them', async () => {
    await enqueueCartOp(BUYER_A, {
      type: 'add', storeId: 's1', productId: 'p1', quantity: 1, idempotencyKey: 'request-1',
    });
    await enqueueCartOp(BUYER_A, {
      type: 'add', storeId: 's1', productId: 'p1', quantity: 2, idempotencyKey: 'request-2',
    });
    const ops = await dequeueCartOps(BUYER_A);
    expect(ops).toHaveLength(2);
    expect(ops.map((item) => item.idempotencyKey)).toEqual(['request-1', 'request-2']);
  });

  it('coalesces repeated setQty to the latest target', async () => {
    await enqueueCartOp(BUYER_A, { type: 'setQty', productId: 'p1', quantity: 2 });
    await enqueueCartOp(BUYER_A, { type: 'setQty', productId: 'p1', quantity: 5 });
    const ops = await dequeueCartOps(BUYER_A);
    expect(ops).toHaveLength(1);
    expect(ops[0].quantity).toBe(5);
  });

  it('remove discards earlier mutations for the same product', async () => {
    await enqueueCartOp(BUYER_A, { type: 'add', storeId: 's1', productId: 'p1', quantity: 1 });
    await enqueueCartOp(BUYER_A, { type: 'setQty', productId: 'p1', quantity: 3 });
    await enqueueCartOp(BUYER_A, { type: 'remove', productId: 'p1' });
    const ops = await dequeueCartOps(BUYER_A);
    expect(ops).toHaveLength(1);
    expect(ops[0].type).toBe('remove');
  });

  it('clear discards all pending operations for that buyer', async () => {
    await enqueueCartOp(BUYER_A, { type: 'add', storeId: 's1', productId: 'p1', quantity: 1 });
    await enqueueCartOp(BUYER_A, { type: 'clear' });
    const ops = await dequeueCartOps(BUYER_A);
    expect(ops).toHaveLength(1);
    expect(ops[0].type).toBe('clear');
  });

  it('keeps unkeyed adds separate so an in-flight head cannot be mutated', async () => {
    await enqueueCartOp(BUYER_A, { type: 'add', storeId: 's1', productId: 'p1', quantity: 1 });
    await enqueueCartOp(BUYER_A, { type: 'add', storeId: 's1', productId: 'p1', quantity: 2 });
    const ops = await dequeueCartOps(BUYER_A);
    expect(ops).toHaveLength(2);
    expect(ops.map((item) => item.quantity)).toEqual([1, 2]);
  });
});
