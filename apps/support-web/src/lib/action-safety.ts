/**
 * Support action safety descriptors.
 *
 * Support agents can reach financial and irreversible order actions. Every such
 * action must state its impact and be explicitly confirmed before the request is
 * sent (prompt §26 / §31). Pure + unit-tested so wording lives in one place.
 *
 * Support cases are backed by the Support module. These descriptors cover
 * order/payment/return actions and case-linked refund/audit operations exposed
 * by the API; authorization remains server-enforced.
 */

export type SupportActionKind =
  | 'FORCE_DELIVERED'
  | 'CANCEL_ORDER'
  | 'CANCEL_REFUND'
  | 'COMPLETE_RETURN'
  | 'SETTLE_ORDER'
  | 'REFUND_PAYMENT'
  | 'RECORD_REFUND_AUDIT'
  | 'RETURN_APPROVE'
  | 'RETURN_REJECT'
  | 'CLOSE_CASE';

export interface ActionImpact {
  title: string;
  message: string;
  confirmLabel: string;
  /** danger = moves money or is irreversible; primary = recoverable/standard. */
  tone: 'danger' | 'primary';
}

export function actionImpact(kind: SupportActionKind, target: string): ActionImpact {
  switch (kind) {
    case 'FORCE_DELIVERED':
      return {
        title: 'Force order to DELIVERED?',
        message: `Order ${target} will be stepped through every remaining transition up to DELIVERED. This skips real fulfilment and cannot be undone.`,
        confirmLabel: 'Force delivered',
        tone: 'danger',
      };
    case 'CANCEL_ORDER':
      return {
        title: 'Cancel order?',
        message: `Order ${target} will be cancelled and any captured payment refunded per policy.`,
        confirmLabel: 'Cancel order',
        tone: 'danger',
      };
    case 'CANCEL_REFUND':
      return {
        title: 'Cancel and refund?',
        message: `Order ${target} will be cancelled, then its confirmed payment refunded through the PSP. Two irreversible steps run in sequence.`,
        confirmLabel: 'Cancel + refund',
        tone: 'danger',
      };
    case 'COMPLETE_RETURN':
      return {
        title: 'Complete return?',
        message: `Return for order ${target} will be completed and its refund released to the buyer.`,
        confirmLabel: 'Complete return',
        tone: 'danger',
      };
    case 'SETTLE_ORDER':
      return {
        title: 'Settle order?',
        message: `Order ${target} will be marked settled. Settlement is a financial step and is not reversible here.`,
        confirmLabel: 'Settle',
        tone: 'danger',
      };
    case 'REFUND_PAYMENT':
      return {
        title: 'Refund payment?',
        message: `Payment ${target} will be refunded through the PSP. This moves real money.`,
        confirmLabel: 'Refund',
        tone: 'danger',
      };
    case 'RECORD_REFUND_AUDIT':
      return {
        title: 'Record refund audit?',
        message: `Payment ${target} is already refunded. This records the Support case audit note and does not send another PSP request.`,
        confirmLabel: 'Record audit',
        tone: 'primary',
      };
    case 'RETURN_APPROVE':
      return {
        title: 'Approve return?',
        message: `Return ${target} will be verified — the buyer is refunded and stock restocked.`,
        confirmLabel: 'Approve',
        tone: 'danger',
      };
    case 'RETURN_REJECT':
      return {
        title: 'Reject return?',
        message: `Return ${target} will be rejected. No refund or restock will occur.`,
        confirmLabel: 'Reject',
        tone: 'primary',
      };
    case 'CLOSE_CASE':
      return {
        title: 'Close case?',
        message: `Support case ${target} will be closed permanently. No further replies are accepted.`,
        confirmLabel: 'Close case',
        tone: 'primary',
      };
  }
}

/** Short human reference for an id used in a confirmation message. */
export function shortTarget(id: string): string {
  return id.length > 8 ? `${id.slice(0, 8)}…` : id;
}

/**
 * Describe the durable refund outcome, not only the Payment.status. A payment
 * can remain CONFIRMED while the PSP refund ledger is PENDING or FAILED.
 */
export function refundOutcomeMessage(
  refund: {
    paymentStatus: string;
    ledgerStatus?: 'PENDING' | 'FAILED' | 'PROCESSED' | null;
  } | null | undefined,
): string | null {
  if (!refund) return null;
  if (refund.paymentStatus === 'REFUND_BLOCKED') {
    return 'Refund blocked: no provider request was sent. Review the linked case before retrying.';
  }
  if (refund.ledgerStatus === 'PENDING') {
    return 'Refund pending provider confirmation. Do not submit another refund; wait for webhook reconciliation and verify the ledger.';
  }
  if (refund.ledgerStatus === 'FAILED') {
    return 'Provider refund failed. Check the refund ledger and provider response before any new attempt.';
  }
  if (refund.ledgerStatus === 'PROCESSED' || refund.paymentStatus === 'REFUNDED') {
    return 'Refund processed.';
  }
  return `Refund outcome unconfirmed (payment status ${refund.paymentStatus}). Verify the refund ledger before retrying.`;
}
