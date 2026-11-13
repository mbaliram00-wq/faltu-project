/**
 * cartQueue — persistent FIFO replay and idempotent retry contract.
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
  cartQueueLength,
  peekCartOp,
  acknowledgeCartOp,
  replayCartQueue,
  isRetryableCartError,
} from './cartQueue';

describe('cartQueue persistence', () => {
  beforeEach(() => store.clear());

  it('persists in FIFO order and acknowledges only the selected operation', async () => {
    await enqueueCartOp({ type: 'add', storeId: 's1', productId: 'p1', quantity: 1, idempotencyKey: 'add-1' });
    await enqueueCartOp({ type: 'setQty', productId: 'p1', quantity: 3 });
    expect(await cartQueueLength()).toBe(2);

    const first = await peekCartOp();
    expect(first?.type).toBe('add');
    await acknowledgeCartOp(first!.queueId!);
    const next = await peekCartOp();
    expect(next?.type).toBe('setQty');
    expect(next?.quantity).toBe(3);
    expect(await cartQueueLength()).toBe(1);
  });

  it('migrates older persisted queue entries without queue ids', async () => {
    store.set('faltu:cart:queue:anonymous', JSON.stringify([
      { type: 'add', storeId: 's1', productId: 'p1', quantity: 1, idempotencyKey: 'legacy-add', timestamp: 123 },
    ]));
    const op = await peekCartOp();
    expect(op?.queueId).toBeTruthy();
    expect(op?.idempotencyKey).toBe('legacy-add');
    expect(JSON.parse(store.get('faltu:cart:queue:anonymous')!)[0].queueId).toBe(op?.queueId);
  });

  it('dequeue clears the queue atomically for explicit test cleanup', async () => {
    await enqueueCartOp({ type: 'remove', productId: 'p1' });
    expect(await dequeueCartOps()).toHaveLength(1);
    expect(await cartQueueLength()).toBe(0);
    expect(await dequeueCartOps()).toEqual([]);
  });

  it('setQty coalesces to the latest target using a new operation identity', async () => {
    await enqueueCartOp({ type: 'setQty', productId: 'p1', quantity: 2 });
    const old = await peekCartOp();
    await enqueueCartOp({ type: 'setQty', productId: 'p1', quantity: 5 });
    const next = await peekCartOp();
    expect(await cartQueueLength()).toBe(1);
    expect(next?.quantity).toBe(5);
    expect(next?.queueId).not.toBe(old?.queueId);
  });

  it('remove discards earlier queued mutations for the same product', async () => {
    await enqueueCartOp({ type: 'add', storeId: 's1', productId: 'p1', quantity: 1, idempotencyKey: 'add-1' });
    await enqueueCartOp({ type: 'setQty', productId: 'p1', quantity: 3 });
    await enqueueCartOp({ type: 'remove', productId: 'p1' });
    const ops = await dequeueCartOps();
    expect(ops).toHaveLength(1);
    expect(ops[0].type).toBe('remove');
  });

  it('clear discards all pending operations', async () => {
    await enqueueCartOp({ type: 'add', storeId: 's1', productId: 'p1', quantity: 1, idempotencyKey: 'add-1' });
    await enqueueCartOp({ type: 'clear' });
    const ops = await dequeueCartOps();
    expect(ops).toHaveLength(1);
    expect(ops[0].type).toBe('clear');
  });

  it('does not merge separate adds with different idempotency keys', async () => {
    await enqueueCartOp({ type: 'add', storeId: 's1', productId: 'p1', quantity: 1, idempotencyKey: 'add-1' });
    await enqueueCartOp({ type: 'add', storeId: 's1', productId: 'p1', quantity: 2, idempotencyKey: 'add-2' });
    const ops = await dequeueCartOps();
    expect(ops).toHaveLength(2);
    expect(ops.map((op) => op.idempotencyKey)).toEqual(['add-1', 'add-2']);
  });
});


describe('cartQueue account isolation', () => {
  beforeEach(() => store.clear());

  it('keeps buyer queues separate when one account replays', async () => {
    await enqueueCartOp(
      { type: 'add', storeId: 's1', productId: 'buyer-a-product', quantity: 1, idempotencyKey: 'a-1' },
      'buyer:buyer-a',
    );
    await enqueueCartOp(
      { type: 'add', storeId: 's1', productId: 'buyer-b-product', quantity: 2, idempotencyKey: 'b-1' },
      'buyer:buyer-b',
    );

    expect(await cartQueueLength('buyer:buyer-a')).toBe(1);
    expect(await cartQueueLength('buyer:buyer-b')).toBe(1);
    expect((await peekCartOp('buyer:buyer-a'))?.productId).toBe('buyer-a-product');
    expect((await peekCartOp('buyer:buyer-b'))?.productId).toBe('buyer-b-product');

    const replay = await replayCartQueue(async (op) => {
      expect(op.productId).toBe('buyer-a-product');
    }, () => false, undefined, 'buyer:buyer-a');

    expect(replay.replayed).toBe(1);
    expect(await cartQueueLength('buyer:buyer-a')).toBe(0);
    expect(await cartQueueLength('buyer:buyer-b')).toBe(1);
  });
});

describe('cartQueue replay', () => {
  beforeEach(() => store.clear());

  it('stops at the first network failure and preserves that operation and the remaining FIFO tail', async () => {
    await enqueueCartOp({ type: 'add', storeId: 's1', productId: 'p1', quantity: 1, idempotencyKey: 'add-1' });
    await enqueueCartOp({ type: 'setQty', productId: 'p1', quantity: 4 });
    await enqueueCartOp({ type: 'remove', productId: 'p2' });

    const seen: string[] = [];
    const first = await replayCartQueue(async (op) => {
      seen.push(op.type);
      if (op.type === 'setQty') throw new Error('Network request failed');
    }, (error) => String(error).toLowerCase().includes('network'));

    expect(first).toEqual({ replayed: 1, rejected: 0, blocked: true });
    expect(seen).toEqual(['add', 'setQty']);
    const remaining = await dequeueCartOps();
    expect(remaining.map((op) => op.type)).toEqual(['setQty', 'remove']);
  });

  it('stops after the in-flight operation when the active buyer changes', async () => {
    await enqueueCartOp({ type: 'add', storeId: 's1', productId: 'p1', quantity: 1, idempotencyKey: 'a-1' }, 'buyer:a');
    await enqueueCartOp({ type: 'remove', productId: 'p2' }, 'buyer:a');
    let current = true;
    const seen: string[] = [];
    const result = await replayCartQueue(async (op) => {
      seen.push(op.type);
      current = false;
    }, () => false, undefined, 'buyer:a', () => current);

    expect(result).toEqual({ replayed: 1, rejected: 0, blocked: true });
    expect(seen).toEqual(['add']);
    expect(await cartQueueLength('buyer:a')).toBe(1);
    expect((await peekCartOp('buyer:a'))?.type).toBe('remove');
  });

  it('preserves original add idempotency key after a lost response and retries the same payload', async () => {
    await enqueueCartOp({ type: 'add', storeId: 'store', productId: 'milk', quantity: 2, idempotencyKey: 'stable-request-1' });
    let attempts = 0;
    const first = await replayCartQueue(async (op) => {
      attempts++;
      expect(op.idempotencyKey).toBe('stable-request-1');
      expect(op.quantity).toBe(2);
      throw new Error('fetch failed');
    }, () => true);
    expect(first.blocked).toBe(true);
    expect((await peekCartOp())?.idempotencyKey).toBe('stable-request-1');

    const second = await replayCartQueue(async (op) => {
      attempts++;
      expect(op.idempotencyKey).toBe('stable-request-1');
      expect(op.quantity).toBe(2);
    }, () => false);
    expect(second).toEqual({ replayed: 1, rejected: 0, blocked: false });
    expect(attempts).toBe(2);
    expect(await cartQueueLength()).toBe(0);
  });

  it('does not let an old in-flight acknowledgement erase a newer quantity target', async () => {
    await enqueueCartOp({ type: 'setQty', productId: 'p1', quantity: 2 });
    const inFlight = await peekCartOp();
    await enqueueCartOp({ type: 'setQty', productId: 'p1', quantity: 6 });
    await acknowledgeCartOp(inFlight!.queueId!);
    expect((await peekCartOp())?.quantity).toBe(6);
  });

  it('acknowledges permanent failures, reports them and continues with later operations', async () => {
    await enqueueCartOp({ type: 'add', storeId: 's1', productId: 'p1', quantity: 1, idempotencyKey: 'add-1' });
    await enqueueCartOp({ type: 'remove', productId: 'p2' });
    const rejected = vi.fn();
    const result = await replayCartQueue(async (op) => {
      if (op.type === 'add') throw new Error('INSUFFICIENT_STOCK');
    }, (error) => String(error).includes('network'), async (_op, error) => rejected(error));

    expect(result).toEqual({ replayed: 1, rejected: 1, blocked: false });
    expect(rejected).toHaveBeenCalledWith(expect.objectContaining({ message: 'INSUFFICIENT_STOCK' }));
    expect(await cartQueueLength()).toBe(0);
  });
});

describe('cart retry classification', () => {
  it.each([
    'Network request failed',
    'fetch failed',
    'ECONNRESET',
    'ETIMEDOUT',
    'HTTP 408 Request Timeout',
    'HTTP 429 Too Many Requests',
    'HTTP 500 Internal Server Error',
    'HTTP 503 Service Unavailable',
    'HTTP 504 Gateway Timeout',
  ])('keeps transient failure retryable: %s', (message) => {
    expect(isRetryableCartError(new Error(message))).toBe(true);
  });

  it.each([
    'INSUFFICIENT_STOCK',
    'HTTP 400 Bad Request',
    'HTTP 403 Forbidden',
  ])('does not retry permanent rejection: %s', (message) => {
    expect(isRetryableCartError(new Error(message))).toBe(false);
  });
});
