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
  peekNextCartOp(): Promise<CartQueueOp | null>;
  acknowledgeNextCartOp(expected: CartQueueOp): Promise<boolean>;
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
 * Replays buyer-scoped operations in FIFO order. Operations remain durable
 * until the API succeeds or returns a terminal rejection. On crash-after-
 * commit, add idempotency keys prevent a duplicate line on the retry.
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
    const op = await queue.peekNextCartOp();
    if (!op) return { applied, rejected, paused: false };

    let cart: Cart;
    try {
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
    } catch (error) {
      if (handlers.isNetworkError(error)) {
        // Leave the operation in storage. A foreground/retry pass can resume.
        return { applied, rejected, paused: true };
      }

      // Terminal rejection is not retried forever. If a newer user intent
      // replaced the head while this request was in flight, the rejection is
      // stale and must not remove/report the replacement operation.
      const acknowledged = await queue.acknowledgeNextCartOp(op);
      if (handlers.isCurrentBuyer && !handlers.isCurrentBuyer()) {
        return { applied, rejected: rejected + (acknowledged ? 1 : 0), paused: true };
      }
      if (!acknowledged) continue;

      const message = error instanceof Error ? error.message : String(error);
      handlers.onError(message);
      rejected += 1;
      try {
        handlers.onCart(await api.getCart());
      } catch {
        // Keep the last known cart; the failure itself is already surfaced.
      }
      continue;
    }

    // Acknowledge only after the mutation is confirmed by the API. If storage
    // acknowledgement fails, the queue remains durable and the operation is
    // retried idempotently on the next pass.
    const acknowledged = await queue.acknowledgeNextCartOp(op);
    applied += 1;
    if (handlers.isCurrentBuyer && !handlers.isCurrentBuyer()) {
      return { applied, rejected, paused: true };
    }
    // If a newer queued intent replaced this head, do not overwrite its
    // optimistic cart view with the result of the superseded operation.
    if (acknowledged) handlers.onCart(cart);
  }
}
