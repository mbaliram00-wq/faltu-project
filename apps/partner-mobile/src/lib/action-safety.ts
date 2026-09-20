/**
 * Partner action safety descriptors.
 *
 * A merchant action changes what a paying customer receives, so every action
 * that affects a live order states its consequence and is confirmed before the
 * request is sent. Safe actions (refresh, search, filter) never route here.
 *
 * Pure + tested so the wording lives in one place, not in handlers.
 */

export type PartnerActionKind = 'ACCEPT_ORDER' | 'COMPLETE_RETURN' | 'RESTOCK' | 'RESTOCK_BULK';

/** How much friction the action earns. */
export type ActionTone = 'important' | 'destructive';

export interface ActionImpact {
  title: string;
  message: string;
  confirmLabel: string;
  tone: ActionTone;
}

export function actionImpact(kind: PartnerActionKind, target: string): ActionImpact {
  switch (kind) {
    case 'ACCEPT_ORDER':
      return {
        title: 'Accept this order?',
        message: `Order ${target} will move to accepted and preparation starts. The customer is notified immediately.`,
        confirmLabel: 'Accept order',
        tone: 'important',
      };
    case 'COMPLETE_RETURN':
      return {
        title: 'Complete this return?',
        message: `Order ${target} will be marked returned and the refund is released to the customer. This cannot be undone from this app.`,
        confirmLabel: 'Complete return',
        tone: 'destructive',
      };
    case 'RESTOCK':
      return {
        title: 'Restock this item?',
        message: `Stock for ${target} will increase by the selected quantity. This is safe to reverse by selling through.`,
        confirmLabel: 'Restock',
        tone: 'important',
      };
    case 'RESTOCK_BULK':
      return {
        title: 'Restock these items?',
        message: `${target} will be restocked one by one. Each item is a separate update, so some may succeed while others fail — the result will say which. Safe to reverse by selling through.`,
        confirmLabel: 'Restock all',
        tone: 'important',
      };
  }
}

/** Short human reference for an id used in a confirmation message. */
export function shortTarget(id: string): string {
  return id.length > 8 ? `${id.slice(0, 8)}…` : id;
}
