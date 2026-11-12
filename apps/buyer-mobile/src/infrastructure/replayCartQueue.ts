import type { CartQueueOp } from './cartQueue';

export interface CartReplayApi<Cart> {
  addCartItem(
    storeId: string,
    productId: string,
    quantity: number,
    customizations?: CartQueueOp['customizations'],
    idempotencyKey?: string,
  ): Promise<Cart>;
  setCartItemQuantity(productId: string, quantity: number): Promise<Cart>;
  removeCartItem(productId: string): Promise<Cart>;
  clearCart(): Promise<Cart>;
  getCart(): Promise<Cart>;
}

export interface CartReplayQueue {
  dequeueNextCartOp(): Promise<CartQueueOp | null>;
  prependCartOps(ops: CartQueueOp[]): Promise<void>;
}

export interface CartReplayHandlers<Cart> {
  onCart(cart: Cart): void;
  onError(message: string): void;
  isNetworkError(error: unknown): boolean;
  /** False once the authenticated buyer changes; the pass must stop immediately. */
  isCurrentBuyer?: () => boolean;
}

export interface CartReplayResult {
  applied: number;
  rejected: number;
  paused: boolean;
}

/**
 * Replays one mutation at a time. Transient failures restore the failed
 * mutation to the queue head and stop the pass, so dependent later mutations
 * cannot overtake it. Terminal server rejections are surfaced and skipped.
 */
export async function replayCartQueue<Cart>(
  api: CartReplayApi<Cart>,
  queue: CartReplayQueue,
  handlers: CartReplayHandlers<Cart>,
): Promise<CartReplayResult> {
  let applied = 0;
  let rejected = 0;

  while (true) {
    if (handlers.isCurrentBuyer && !handlers.isCurrentBuyer()) {
      return { applied, rejected, paused: true };
    }
    const op = await queue.dequeueNextCartOp();
    if (!op) return { applied, rejected, paused: false };

    try {
      let cart: Cart;
      switch (op.type) {
        case 'add':
          if (!op.storeId || !op.productId) {
            throw new Error('Offline cart add is missing its store or product id.');
          }
          cart = await api.addCartItem(
            op.storeId,
            op.productId,
            op.quantity ?? 1,
            op.customizations,
            op.idempotencyKey,
          );
          break;
        case 'setQty':
          if (!op.productId) throw new Error('Offline quantity update is missing its product id.');
          cart = await api.setCartItemQuantity(op.productId, op.quantity ?? 0);
          break;
        case 'remove':
          if (!op.productId) throw new Error('Offline remove is missing its product id.');
          cart = await api.removeCartItem(op.productId);
          break;
        case 'clear':
          cart = await api.clearCart();
          break;
        default: {
          const unreachable: never = op;
          throw new Error(`Unsupported offline cart operation: ${String(unreachable)}`);
        }
      }
      // The mutation may have completed for the previous account while a
      // session switch occurred. Do not publish its cart into the new account.
      applied += 1;
      if (handlers.isCurrentBuyer && !handlers.isCurrentBuyer()) {
        return { applied, rejected, paused: true };
      }
      handlers.onCart(cart);
    } catch (error) {
      if (handlers.isNetworkError(error)) {
        await queue.prependCartOps([op]);
        return { applied, rejected, paused: true };
      }

      if (handlers.isCurrentBuyer && !handlers.isCurrentBuyer()) {
        return { applied, rejected, paused: true };
      }
      const message = error instanceof Error ? error.message : String(error);
      handlers.onError(message);
      rejected += 1;
      // Server rejection (stock, validation, authorization) is terminal for
      // this operation. Reconcile once before attempting the next queued op.
      try {
        handlers.onCart(await api.getCart());
      } catch {
        // Keep the last known cart; the failure itself is already surfaced.
      }
    }
  }
}
