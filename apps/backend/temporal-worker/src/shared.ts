/**
 * ETERNAL_SPLIT sagas (ADR-035).
 *
 * Temporal orchestrates the three long-running flows that currently run
 * in-process inside the order module. Every activity is idempotent on
 * `orderId + step`, and every state change still goes through the order
 * state machine's `canTransition` — these workflows do not own a status enum.
 *
 * Composition boundaries (ADR-013): this package imports the order module for
 * the transition functions the monolith already injects, and reaches payments,
 * payout and dispatch only through injected activity deps. The monolith is the
 * composition root; this worker is a second process that hosts the same deps.
 */

export interface RefundSagaInput {
  orderId: string;
  actorId: string;
  /** `cancel` fires the payment-refund activity; `return` the return-refund one. */
  kind: 'cancel' | 'return';
  refundAmountPaisa?: number;
}

export interface FailedDeliverySagaInput {
  orderId: string;
  actorId: string;
  /** Delivered so far in this chain — 2 attempts max before RETURNED. */
  attempt?: number;
}

export interface MultiStoreSagaInput {
  orderId: string;
  buyerId: string;
  /** One entry per store the order spans; each maps to its own stock reserve. */
  legs: { storeId: string; lines: { productId: string; quantity: number }[] }[];
}

/** Activity names the monolith must implement — one per step of every saga. */
export const ACTIVITY = {
  reserveStock: 'fulfilment.reserveStock',
  releaseStock: 'fulfilment.releaseStock',
  refundPayment: 'payments.refund',
  payoutSettlement: 'payments.settlementCreate',
  transitionOrder: 'order.transition',
  notifyBuyer: 'notifications.send',
} as const;

export const TASK_QUEUE = 'faltu-fulfilment';
