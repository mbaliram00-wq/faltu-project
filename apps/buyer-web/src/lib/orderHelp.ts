/**
 * Order help gating for the buyer-web order pages.
 * Cancel set mirrors packages/modules/order/src/state-machine.ts (CREATED…PACKED).
 */

const CANCELLABLE = new Set([
  'CREATED',
  'PENDING_PAYMENT',
  'PAYMENT_CONFIRMED',
  'STORE_ACCEPTED',
  'PICKING',
  'PACKING',
  'PACKED',
]);

const POST_PICKUP = new Set([
  'ASSIGNED',
  'PICKED_UP',
  'IN_TRANSIT',
  'FAILED_DELIVERY',
  'RE_ATTEMPT',
]);

export function canCancelOrder(status: string): boolean {
  return CANCELLABLE.has(status);
}

export function isPostPickup(status: string): boolean {
  return POST_PICKUP.has(status);
}

/** Return intake only for DELIVERED orders with a live window (server re-checks). */
export function canRequestReturn(status: string, returnWindowMsRemaining = 0): boolean {
  return status === 'DELIVERED' && returnWindowMsRemaining > 0;
}
