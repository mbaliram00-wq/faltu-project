/**
 * Picker action safety descriptors.
 *
 * Picking actions change what a paying customer receives, and packing an order
 * with an unfulfilled line is a real error. Wording and friction live here so
 * they are consistent and testable.
 */

/**
 * Actions that warrant a confirmation sheet. A per-line quantity change is
 * deliberately NOT here: confirming every stepper tap would add a dialog to the
 * picker's highest-frequency action. Order-level and money-touching changes are.
 */
export type PickerActionKind = 'START_PICK' | 'PACK_ORDER' | 'PACK_WITH_SHORTFALL' | 'APPLY_SUBSTITUTE' | 'RESTOCK';

export type ActionTone = 'important' | 'destructive';

export interface ActionImpact {
  title: string;
  message: string;
  confirmLabel: string;
  tone: ActionTone;
}

export function actionImpact(kind: PickerActionKind, target: string): ActionImpact {
  switch (kind) {
    case 'START_PICK':
      return {
        title: 'Start picking this order?',
        message: `Order ${target} moves to PICKING and the customer is told preparation has begun.`,
        confirmLabel: 'Start picking',
        tone: 'important',
      };
    case 'PACK_ORDER':
      return {
        title: 'Mark this order packed?',
        message: `Order ${target} moves to PACKED and becomes ready for a rider. Confirm every line is physically in the bag.`,
        confirmLabel: 'Mark packed',
        tone: 'important',
      };
    case 'PACK_WITH_SHORTFALL':
      return {
        title: 'Pack with items missing?',
        message: `Order ${target} still has lines that cannot be fulfilled. Packing now marks it ready for a rider with those items absent. The customer will not receive them.`,
        confirmLabel: 'Pack anyway',
        tone: 'destructive',
      };
    case 'APPLY_SUBSTITUTE':
      return {
        title: 'Apply this substitution?',
        message: `${target} will be recorded against the order. The customer’s order total stays unchanged.`,
        confirmLabel: 'Apply substitute',
        tone: 'important',
      };
    case 'RESTOCK':
      return {
        title: 'Restock this item?',
        message: `Stock for ${target} will increase. Safe to reverse by selling through.`,
        confirmLabel: 'Restock',
        tone: 'important',
      };
  }
}

/** Short human reference for an id used in a confirmation message. */
export function shortTarget(id: string): string {
  return id.length > 8 ? `${id.slice(0, 8)}…` : id;
}

/** Server conflict guidance only; it does not prove stock reconciliation. */
export function substitutionRefreshMessage(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null;
  const e = error as { status?: unknown; code?: unknown; details?: unknown };
  if (e.status !== 409 || e.code !== 'CONFLICT' || !e.details ||
      typeof e.details !== 'object' || Array.isArray(e.details)) return null;
  const details = e.details as { code?: unknown; refreshRequired?: unknown; sameTarget?: unknown };
  if (details.code !== 'ALREADY_SUBSTITUTED' || details.refreshRequired !== true ||
      typeof details.sameTarget !== 'boolean') return null;
  return details.sameTarget
    ? 'Replacement already recorded. Check the refreshed order before continuing.'
    : 'A different replacement is recorded. Check the refreshed order before continuing.';
}
