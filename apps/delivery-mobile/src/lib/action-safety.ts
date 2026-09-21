/**
 * Rider action safety descriptors.
 *
 * A rider action changes what a paying customer receives and what the platform
 * pays for, so every state-changing action states its consequence and is
 * confirmed before the request is sent.
 */

export type RiderActionKind =
  | 'ACCEPT_OFFER'
  | 'DECLINE_OFFER'
  | 'CONFIRM_PICKUP'
  | 'START_TRANSIT'
  | 'CONFIRM_DELIVERY'
  | 'REPORT_FAILED';

export type ActionTone = 'important' | 'destructive';

export interface ActionImpact {
  title: string;
  message: string;
  confirmLabel: string;
  tone: ActionTone;
}

export function actionImpact(kind: RiderActionKind, target: string): ActionImpact {
  switch (kind) {
    case 'ACCEPT_OFFER':
      return {
        title: 'Accept this delivery?',
        message: `Order ${target} becomes yours and the store is told to hand it to you. Other riders stop seeing it.`,
        confirmLabel: 'Accept',
        tone: 'important',
      };
    case 'DECLINE_OFFER':
      return {
        title: 'Decline this delivery?',
        message: `Order ${target} goes back to the dispatch pool for another rider. Declining often is visible to operations.`,
        confirmLabel: 'Decline',
        tone: 'destructive',
      };
    case 'CONFIRM_PICKUP':
      return {
        title: 'Confirm pickup?',
        message: `Order ${target} is recorded as collected from the store. Confirm only once the bag is physically with you.`,
        confirmLabel: 'Confirm pickup',
        tone: 'important',
      };
    case 'START_TRANSIT':
      return {
        title: 'Start delivery?',
        message: `Order ${target} moves to in-transit and the customer is told you are on the way.`,
        confirmLabel: 'Start delivery',
        tone: 'important',
      };
    case 'CONFIRM_DELIVERY':
      return {
        title: 'Confirm delivery?',
        message: `Order ${target} is recorded as delivered. This closes the delivery and starts payout for it.`,
        confirmLabel: 'Confirm delivery',
        tone: 'important',
      };
    case 'REPORT_FAILED':
      return {
        title: 'Report a failed delivery?',
        message: `Order ${target} will be marked failed and routed back to the store for a re-attempt or return. The customer will not receive it on this trip.`,
        confirmLabel: 'Report failed',
        tone: 'destructive',
      };
  }
}

/** Short human reference for an id used in a confirmation message. */
export function shortTarget(id: string): string {
  return id.length > 8 ? `${id.slice(0, 8)}…` : id;
}
