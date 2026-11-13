/**
 * Admin control-plane action safety descriptors.
 *
 * The Admin App is a high-risk control plane: a mistaken mutation can affect many
 * users or the whole platform. Every privileged action must state its impact and
 * be explicitly confirmed before the request is sent (see prompt §2 / §31).
 *
 * Pure + unit-tested so the wording lives in one place rather than in handlers.
 */

export type AdminActionKind =
  | 'ADVANCE_DELIVERED'
  | 'CANCEL_ORDER'
  | 'SETTLE_ORDER'
  | 'COMPLETE_RETURN'
  | 'REFUND_PAYMENT'
  | 'REFUND_RETURN'
  | 'FLAG_KILL'
  | 'FLAG_DISABLE'
  | 'FLAG_ENABLE'
  | 'CITY_CONFIG'
  | 'PROMO_DISABLE'
  | 'PROMO_ENABLE'
  | 'AUTO_ASSIGN'
  | 'ASSIGN_RIDER'
  | 'RESTOCK_INVENTORY'
  | 'FLAG_UNKILL'
  | 'RESOLVE_SUPPORT_CASE'
  | 'CLOSE_SUPPORT_CASE'
  | 'REOPEN_SUPPORT_CASE'
  | 'REPLY_SUPPORT_CASE'
  | 'MODERATION_APPROVE'
  | 'MODERATION_REJECT'
  | 'MODERATION_ESCALATE';

export interface ActionImpact {
  title: string;
  message: string;
  confirmLabel: string;
  /** danger = irreversible or platform-wide; primary = recoverable/standard. */
  tone: 'danger' | 'primary';
}

export function actionImpact(kind: AdminActionKind, target: string): ActionImpact {
  switch (kind) {
    case 'ADVANCE_DELIVERED':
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
    case 'SETTLE_ORDER':
      return {
        title: 'Settle order?',
        message: `Order ${target} will be marked settled. Settlement is a financial step and is not reversible from this console.`,
        confirmLabel: 'Settle',
        tone: 'danger',
      };
    case 'COMPLETE_RETURN':
      return {
        title: 'Complete return?',
        message: `Return for order ${target} will be completed and its refund released.`,
        confirmLabel: 'Complete return',
        tone: 'danger',
      };
    case 'REFUND_PAYMENT':
      return {
        title: 'Refund payment?',
        message: `Payment ${target} will be refunded through the PSP. This moves real money.`,
        confirmLabel: 'Refund',
        tone: 'danger',
      };
    case 'REFUND_RETURN':
      return {
        title: 'Refund return?',
        message: `Return ${target} will be resolved as REFUND and the buyer refunded through the PSP. This moves real money.`,
        confirmLabel: 'Refund return',
        tone: 'danger',
      };
    case 'FLAG_KILL':
      return {
        title: 'Engage kill switch?',
        message: `Flag ${target} will be killed platform-wide. Affected features stop immediately for all users.`,
        confirmLabel: 'Kill flag',
        tone: 'danger',
      };
    case 'FLAG_DISABLE':
      return {
        title: 'Disable flag?',
        message: `Flag ${target} will be turned off for all users until re-enabled.`,
        confirmLabel: 'Disable',
        tone: 'danger',
      };
    case 'FLAG_ENABLE':
      return {
        title: 'Enable flag?',
        message: `Flag ${target} will be turned on. Confirm its rollout scope is intended before proceeding.`,
        confirmLabel: 'Enable',
        tone: 'primary',
      };
    case 'CITY_CONFIG':
      return {
        title: 'Apply city configuration?',
        message: `Delivery fee / free-delivery threshold / SLA / hours for city ${target} will change for all future orders immediately.`,
        confirmLabel: 'Apply config',
        tone: 'danger',
      };
    case 'PROMO_DISABLE':
      return {
        title: 'Disable promo?',
        message: `Promo ${target} will stop being redeemable immediately.`,
        confirmLabel: 'Disable promo',
        tone: 'primary',
      };
    case 'PROMO_ENABLE':
      return {
        title: 'Enable promo?',
        message: `Promo ${target} will become redeemable immediately. Verify its discount, minimum order and validity before proceeding.`,
        confirmLabel: 'Enable promo',
        tone: 'primary',
      };
    case 'AUTO_ASSIGN':
      return {
        title: 'Auto-assign packed orders?',
        message: `${target} will be passed to the dispatch matcher. Rider offers may be sent immediately; confirm the queue is ready.`,
        confirmLabel: 'Auto-assign queue',
        tone: 'primary',
      };
    case 'ASSIGN_RIDER':
      return {
        title: 'Offer order to a rider?',
        message: `Order ${target} will be offered to an eligible rider. Confirm that the order is packed and ready for handoff.`,
        confirmLabel: 'Offer to rider',
        tone: 'primary',
      };
    case 'RESTOCK_INVENTORY':
      return {
        title: 'Change inventory quantity?',
        message: `Inventory for ${target} will increase. Confirm the physical count and selected facility before writing stock.`,
        confirmLabel: 'Confirm restock',
        tone: 'primary',
      };
    case 'FLAG_UNKILL':
      return {
        title: 'Restore this feature flag?',
        message: `Flag ${target} will be removed from kill-switch state and enabled for its configured rollout scope.`,
        confirmLabel: 'Restore flag',
        tone: 'danger',
      };
    case 'RESOLVE_SUPPORT_CASE':
      return {
        title: 'Resolve support case?',
        message: `Support case ${target} will be marked RESOLVED. Confirm the buyer or rider issue has been addressed.`,
        confirmLabel: 'Mark resolved',
        tone: 'primary',
      };
    case 'CLOSE_SUPPORT_CASE':
      return {
        title: 'Close support case?',
        message: `Support case ${target} will be marked CLOSED and removed from the active support queue.`,
        confirmLabel: 'Close case',
        tone: 'primary',
      };
    case 'REOPEN_SUPPORT_CASE':
      return {
        title: 'Reopen support case?',
        message: `Support case ${target} will return to the OPEN queue for follow-up.`,
        confirmLabel: 'Reopen case',
        tone: 'primary',
      };
    case 'MODERATION_APPROVE':
      return {
        title: 'Approve marketplace content?',
        message: `Review ${target} will be approved and the moderation result changed to ALLOW. Confirm that the content is appropriate for Faltu's grocery or restaurant-delivery marketplace.`,
        confirmLabel: 'Approve content',
        tone: 'danger',
      };
    case 'MODERATION_REJECT':
      return {
        title: 'Reject marketplace content?',
        message: `Review ${target} will be marked REJECTED. Confirm the moderation reasons and applicable marketplace policy before proceeding.`,
        confirmLabel: 'Reject content',
        tone: 'danger',
      };
    case 'MODERATION_ESCALATE':
      return {
        title: 'Escalate marketplace content?',
        message: `Review ${target} will be marked ESCALATED for further investigation. It will remain in the moderation history.`,
        confirmLabel: 'Escalate review',
        tone: 'primary',
      };
    case 'REPLY_SUPPORT_CASE':
      return {
        title: 'Send support reply?',
        message: `A message will be sent to the customer or rider on support case ${target}.`,
        confirmLabel: 'Send reply',
        tone: 'primary',
      };
  }
}

/** Short human reference for an id used in a confirmation message. */
export function shortTarget(id: string): string {
  return id.length > 8 ? `${id.slice(0, 8)}…` : id;
}
