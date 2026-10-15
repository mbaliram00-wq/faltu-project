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
/** Activity names the monolith must implement — one per step of every saga. */
export const ACTIVITY = {
    reserveStock: 'fulfilment.reserveStock',
    releaseStock: 'fulfilment.releaseStock',
    refundPayment: 'payments.refund',
    payoutSettlement: 'payments.settlementCreate',
    transitionOrder: 'order.transition',
    notifyBuyer: 'notifications.send',
};
export const TASK_QUEUE = 'faltu-fulfilment';
//# sourceMappingURL=shared.js.map