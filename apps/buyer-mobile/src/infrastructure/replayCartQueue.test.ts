import { describe, expect, it, vi } from 'vitest';
import type { CartQueueOp } from './cartQueue';
import { replayCartQueue } from './replayCartQueue';

function op(type: CartQueueOp['type'], extra: Partial<CartQueueOp> = {}): CartQueueOp {
  return { type, timestamp: 1, ...extra };
}

function makeQueue(initial: CartQueueOp[]) {
  const pending = [...initial];
  return {
    pending,
    async peekNextCartOp() {
      return pending[0] ?? null;
    },
    async acknowledgeNextCartOp(expected: CartQueueOp) {
      if (!pending[0] || JSON.stringify(pending[0]) !== JSON.stringify(expected)) return false;
      pending.shift();
      return true;
    },
  };
}

describe('replayCartQueue', () => {
  it('keeps the failed head durable and resumes before later mutations', async () => {
    const first = op('add', {
      storeId: 'store-1',
      productId: 'product-1',
      quantity: 2,
      idempotencyKey: 'mutation-1',
    });
    const second = op('setQty', { productId: 'product-1', quantity: 5 });
    const third = op('remove', { productId: 'product-1' });
    const queue = makeQueue([first, second, third]);
    const addCartItem = vi.fn()
      .mockRejectedValueOnce(new Error('Network request failed'))
      .mockResolvedValue({ items: [] });
    const setCartItemQuantity = vi.fn().mockResolvedValue({ items: [] });
    const removeCartItem = vi.fn().mockResolvedValue({ items: [] });
    const onCart = vi.fn();

    const paused = await replayCartQueue(
      {
        addCartItem,
        setCartItemQuantity,
        removeCartItem,
        clearCart: vi.fn().mockResolvedValue({ items: [] }),
        getCart: vi.fn().mockResolvedValue({ items: [] }),
      },
      queue,
      {
        onCart,
        onError: vi.fn(),
        isNetworkError: (error) => String(error).toLowerCase().includes('network'),
      },
    );

    expect(paused).toEqual({ applied: 0, rejected: 0, paused: true });
    expect(addCartItem).toHaveBeenCalledTimes(1);
    expect(setCartItemQuantity).not.toHaveBeenCalled();
    expect(removeCartItem).not.toHaveBeenCalled();
    // The failed operation was never dequeued, so a process restart can retry it.
    expect(queue.pending).toEqual([first, second, third]);
    expect(queue.pending[0].idempotencyKey).toBe('mutation-1');
    expect(onCart).not.toHaveBeenCalled();

    const resumed = await replayCartQueue(
      {
        addCartItem,
        setCartItemQuantity,
        removeCartItem,
        clearCart: vi.fn().mockResolvedValue({ items: [] }),
        getCart: vi.fn().mockResolvedValue({ items: [] }),
      },
      queue,
      {
        onCart,
        onError: vi.fn(),
        isNetworkError: (error) => String(error).toLowerCase().includes('network'),
      },
    );

    expect(resumed).toEqual({ applied: 3, rejected: 0, paused: false });
    expect(addCartItem).toHaveBeenLastCalledWith(
      'store-1', 'product-1', 2, undefined, 'mutation-1',
    );
    expect(setCartItemQuantity).toHaveBeenCalledWith('product-1', 5);
    expect(removeCartItem).toHaveBeenCalledWith('product-1');
    expect(queue.pending).toEqual([]);
  });

  it('does not publish the previous buyer cart or replay later ops after an account switch', async () => {
    const queue = makeQueue([
      op('add', { storeId: 'store-a', productId: 'product-a', quantity: 1 }),
      op('remove', { productId: 'product-a' }),
    ]);
    let isBuyerA = true;
    const onCart = vi.fn();
    const addCartItem = vi.fn().mockImplementation(async () => {
      isBuyerA = false;
      return { buyer: 'A', items: [] };
    });
    const removeCartItem = vi.fn().mockResolvedValue({ buyer: 'B', items: [] });

    const result = await replayCartQueue(
      {
        addCartItem,
        setCartItemQuantity: vi.fn(),
        removeCartItem,
        clearCart: vi.fn(),
        getCart: vi.fn(),
      },
      queue,
      {
        onCart,
        onError: vi.fn(),
        isNetworkError: () => false,
        isCurrentBuyer: () => isBuyerA,
      },
    );

    expect(result).toEqual({ applied: 1, rejected: 0, paused: true });
    expect(onCart).not.toHaveBeenCalled();
    expect(removeCartItem).not.toHaveBeenCalled();
    // The successful A mutation is acknowledged; the next A op remains stored.
    expect(queue.pending).toEqual([expect.objectContaining({ type: 'remove' })]);
  });

  it('acknowledges terminal rejections, reports them and continues', async () => {
    const queue = makeQueue([
      op('setQty', { productId: 'product-1', quantity: 999 }),
      op('clear'),
    ]);
    const onError = vi.fn();
    const onCart = vi.fn();
    const getCart = vi.fn().mockResolvedValue({ items: ['server-cart'] });

    const result = await replayCartQueue(
      {
        addCartItem: vi.fn(),
        setCartItemQuantity: vi.fn().mockRejectedValue(new Error('stock cap')),
        removeCartItem: vi.fn(),
        clearCart: vi.fn().mockResolvedValue({ items: [] }),
        getCart,
      },
      queue,
      {
        onCart,
        onError,
        isNetworkError: () => false,
      },
    );

    expect(result).toEqual({ applied: 1, rejected: 1, paused: false });
    expect(onError).toHaveBeenCalledWith('stock cap');
    expect(getCart).toHaveBeenCalledTimes(1);
    expect(onCart).toHaveBeenNthCalledWith(1, { items: ['server-cart'] });
    expect(onCart).toHaveBeenNthCalledWith(2, { items: [] });
    expect(queue.pending).toEqual([]);
  });

  it('does not acknowledge an operation replaced by a newer intent during the request', async () => {
    const first = op('setQty', { productId: 'product-1', quantity: 2 });
    const newer = op('setQty', { productId: 'product-1', quantity: 7 });
    const queue = makeQueue([first]);
    const onCart = vi.fn();
    const setCartItemQuantity = vi.fn().mockImplementation(async () => {
      queue.pending[0] = newer;
      return { items: ['superseded-result'] };
    });

    const result = await replayCartQueue(
      {
        addCartItem: vi.fn(),
        setCartItemQuantity,
        removeCartItem: vi.fn(),
        clearCart: vi.fn(),
        getCart: vi.fn(),
      },
      queue,
      {
        onCart,
        onError: vi.fn(),
        isNetworkError: () => false,
      },
    );

    expect(result).toEqual({ applied: 1, rejected: 0, paused: false });
    expect(queue.pending).toEqual([newer]);
    expect(onCart).not.toHaveBeenCalled();
  });
});
