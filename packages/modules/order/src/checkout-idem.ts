/**
 * Durable order-creation idempotency for quote checkouts (checkout-consolidation).
 *
 * The (buyerId, key) unique index survives Redis loss; `key` is the checkout
 * quote id. Lifecycle: claim → atomically insert order + link claim.
 * A checkout interrupted after ORDER_COMMIT but before the client sees the
 * response replays the existing orderId instead of creating a duplicate.
 */
import * as repo from './repository.js';
import { conflict } from '@faltu/utils/error';
import type { Order } from './types.js';

export interface CheckoutClaimResult {
  claimed: true;
  claimId: string;
}

export interface CheckoutReplayResult {
  claimed: false;
  orderId: string;
  /** True when the committed order was placed with a different payload hash. */
  payloadHashMismatch: boolean;
}

/**
 * Claim (buyerId, quoteId) with payloadHash.
 * - free  → { claimed: true }
 * - same key already committed an order → { claimed: false, orderId }
 * - a pending (uncommitted) claim older than 30s is reclaimed once;
 *   otherwise a concurrent checkout is in flight → 409.
 */
export async function claimCheckoutOrder(
  buyerId: string,
  key: string,
  payloadHash: string,
): Promise<CheckoutClaimResult | CheckoutReplayResult> {
  const first = await repo.claimOrderCreationIdempotency(buyerId, key, payloadHash);
  if (first.claimed) return { claimed: true, claimId: first.record.id };
  if (first.record.orderId) {
    return { claimed: false, orderId: first.record.orderId, payloadHashMismatch: first.record.payloadHash !== payloadHash };
  }
  // Never erase an interrupted intent to make a different payload eligible.
  if (first.record.payloadHash !== payloadHash) {
    throw conflict('Checkout quote was already used with different checkout details', {
      code: 'CHECKOUT_QUOTE_USED',
    });
  }
  if (await repo.reclaimStaleOrderCreationIdempotency(buyerId, key, 30_000, payloadHash)) {
    const retry = await repo.claimOrderCreationIdempotency(buyerId, key, payloadHash);
    if (retry.claimed) return { claimed: true, claimId: retry.record.id };
    if (retry.record.orderId) {
      return { claimed: false, orderId: retry.record.orderId, payloadHashMismatch: retry.record.payloadHash !== payloadHash };
    }
  }
  throw conflict('Checkout already in progress', { code: 'CHECKOUT_IN_FLIGHT' });
}

/**
 * Read-only recovery probe for a buyer whose cart has already been cleared.
 * Never creates or reclaims a claim. Return only a linked order owned by
 * that buyer; callers should direct the buyer to the existing order screen.
 */
export async function lookupCommittedCheckoutOrder(buyerId: string, key: string): Promise<string | null> {
  const claim = await repo.findOrderCreationIdempotency(buyerId, key);
  if (!claim?.orderId) return null;
  const order = await repo.findOrderById(claim.orderId);
  if (!order || order.buyerId !== buyerId) {
    throw conflict('Committed checkout order is unavailable for recovery', {
      code: 'CHECKOUT_RECOVERY_UNAVAILABLE',
    });
  }
  return order.id;
}

/** @deprecated: legacy after-insert linkage; new checkout MUST use atomic create. */
export async function commitCheckoutOrder(buyerId: string, key: string, orderId: string): Promise<void> {
  await repo.commitOrderCreationIdempotency(buyerId, key, orderId);
}

/** Release a claimed-but-never-started claim (order creation failed). */
export async function releaseCheckoutOrder(buyerId: string, key: string, claimId: string): Promise<void> {
  await repo.releaseOrderCreationIdempotency(buyerId, key, claimId);
}

/**
 * Recover an order created by an interrupted quote checkout. The caller owns
 * payload-hash semantics: once an order exists for this (buyer, quote) it is
 * the only order this quote can ever return, committed payloads included.
 */
export async function recoverCheckoutOrder(
  buyerId: string,
  key: string,
  payloadHash: string,
): Promise<Order | null> {
  // Recovery is a read-only probe, not an opportunity to acquire or reclaim.
  const claim = await repo.findOrderCreationIdempotency(buyerId, key);
  if (!claim?.orderId) return null;
  if (claim.payloadHash !== payloadHash) {
    throw conflict('Checkout quote was already used with different checkout details', {
      code: 'CHECKOUT_QUOTE_USED',
    });
  }
  const order = await repo.findOrderById(claim.orderId);
  if (!order || order.buyerId !== buyerId) {
    throw conflict('Recovered order is unavailable. Contact support quote the order id or retry checkout.', {
      code: 'CHECKOUT_RECOVERY_UNAVAILABLE',
    });
  }
  return order;
}
