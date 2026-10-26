/**
 * Admin control-plane action safety descriptors.
 *
 * The Admin App is a high-risk control plane: a mistaken mutation can affect
 * many users or the whole platform. Every privileged action must state its
 * impact and be explicitly confirmed before the request is sent.
 *
 * Canonical twin: `apps/admin-web/src/lib/action-safety.ts`. Kept app-local
 * because the two surfaces cannot import each other; the kinds below are a
 * superset (admin-mobile also drives dispatch assignment).
 *
 * Pure + unit-tested so the wording lives in one place, not in handlers.
 */

export type AdminActionKind =
  | 'ADVANCE_DELIVERED'
  | 'CANCEL_ORDER'
  | 'SETTLE_ORDER'
  | 'COMPLETE_RETURN'
  | 'REFUND_PAYMENT'
  | 'REFUND_RETURN'
  | 'REJECT_RETURN'
  | 'FLAG_KILL'
  | 'FLAG_DISABLE'
  | 'FLAG_ENABLE'
  | 'CITY_CONFIG'
  | 'PROMO_DISABLE'
  | 'PROMO_ENABLE'
  | 'ASSIGN_RIDER'
  | 'AUTO_ASSIGN'
  | 'RESTOCK';

/** How much friction the action earns. */
export type ActionTone = 'safe' | 'important' | 'destructive';

export interface ActionImpact {
  title: string;
  message: string;
  confirmLabel: string;
  tone: ActionTone;
  /** Irreversible or platform-wide — the confirm control gets danger styling. */
  irreversible: boolean;
}

export function actionImpact(kind: AdminActionKind, target: string): ActionImpact {
  switch (kind) {
    case 'ADVANCE_DELIVERED':
      return {
        title: 'Force order to DELIVERED?',
        message: `Order ${target} will be stepped through every remaining transition up to DELIVERED. This skips real fulfilment, cannot be undone, and leaves a permanent event trail.`,
        confirmLabel: 'Force delivered',
        tone: 'destructive',
        irreversible: true,
      };
    case 'CANCEL_ORDER':
      return {
        title: 'Cancel order?',
        message: `Order ${target} will be cancelled. A refund is not confirmed until the server returns a refunded payment status.`,
        confirmLabel: 'Cancel order',
        tone: 'destructive',
        irreversible: true,
      };
    case 'SETTLE_ORDER':
      return {
        title: 'Settle order?',
        message: `Order ${target} will be marked settled. Settlement is a financial step and is not reversible from this console.`,
        confirmLabel: 'Settle',
        tone: 'destructive',
        irreversible: true,
      };
    case 'COMPLETE_RETURN':
      return {
        title: 'Complete return?',
        message: `Return for order ${target} will be completed and its refund released.`,
        confirmLabel: 'Complete return',
        tone: 'destructive',
        irreversible: true,
      };
    case 'REFUND_PAYMENT':
      return {
        title: 'Refund payment?',
        message: `Payment ${target} will be sent for refund. Only the payment status the server returns is confirmation. This is not a provider receipt.`,
        confirmLabel: 'Refund',
        tone: 'destructive',
        irreversible: true,
      };
    case 'REFUND_RETURN':
      return {
        title: 'Refund return?',
        message: `Return ${target} will be resolved as REFUND and the buyer refunded through the PSP. This moves real money.`,
        confirmLabel: 'Refund return',
        tone: 'destructive',
        irreversible: true,
      };
    case 'REJECT_RETURN':
      return {
        title: 'Reject return?',
        message: `Return ${target} will be rejected. The buyer is not refunded and the decision is recorded against the order.`,
        confirmLabel: 'Reject return',
        tone: 'destructive',
        irreversible: true,
      };
    case 'FLAG_KILL':
      return {
        title: 'Engage kill switch?',
        message: `Flag ${target} will be killed platform-wide. Affected features stop immediately for every user.`,
        confirmLabel: 'Kill flag',
        tone: 'destructive',
        irreversible: true,
      };
    case 'FLAG_DISABLE':
      return {
        title: 'Disable flag?',
        message: `Flag ${target} will be turned off for all users until re-enabled.`,
        confirmLabel: 'Disable',
        tone: 'destructive',
        irreversible: false,
      };
    case 'FLAG_ENABLE':
      return {
        title: 'Enable flag?',
        message: `Flag ${target} will be turned on for its configured rollout scope. Confirm the scope is intended before proceeding.`,
        confirmLabel: 'Enable',
        tone: 'important',
        irreversible: false,
      };
    case 'CITY_CONFIG':
      return {
        title: 'Apply city configuration?',
        message: `Delivery fee / free-delivery threshold / SLA / hours for city ${target} will change for all future orders immediately.`,
        confirmLabel: 'Apply config',
        tone: 'destructive',
        irreversible: false,
      };
    case 'PROMO_DISABLE':
      return {
        title: 'Disable promo?',
        message: `Promo ${target} will stop being redeemable immediately.`,
        confirmLabel: 'Disable promo',
        tone: 'important',
        irreversible: false,
      };
    case 'PROMO_ENABLE':
      return {
        title: 'Enable promo?',
        message: `Promo ${target} becomes redeemable immediately for its configured scope.`,
        confirmLabel: 'Enable promo',
        tone: 'important',
        irreversible: false,
      };
    case 'ASSIGN_RIDER':
      return {
        title: 'Assign a rider?',
        message: `Order ${target} will be offered to the best-ranked rider now. A wrong assignment is correctable by re-dispatching.`,
        confirmLabel: 'Assign',
        tone: 'important',
        irreversible: false,
      };
    case 'AUTO_ASSIGN':
      return {
        title: 'Auto-assign the queue?',
        message: 'Every PACKED order with no rider will be matched by the ranking engine. Orders already assigned are untouched.',
        confirmLabel: 'Auto-assign',
        tone: 'important',
        irreversible: false,
      };
    case 'RESTOCK':
      return {
        title: 'Restock this SKU?',
        message: `Stock for ${target} at this facility will increase. This affects one facility only and is safe to reverse by selling through.`,
        confirmLabel: 'Restock',
        tone: 'important',
        irreversible: false,
      };
  }
}

/**
 * Does this action need a confirmation step at all?
 * Safe actions (refresh, filter, expand) must never be interrupted.
 */
export function needsConfirmation(tone: ActionTone): boolean {
  return tone !== 'safe';
}

/** Short human reference for an id used in a confirmation message. */
export function shortTarget(id: string): string {
  return id.length > 8 ? `${id.slice(0, 8)}…` : id;
}
