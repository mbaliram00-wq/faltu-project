/**
 * Order help hub actions — status-gated chips for the Help screen.
 * Cancel set mirrors packages/modules/order/src/state-machine.ts (CREATED…PACKED).
 */

export type HelpActionId = 'track' | 'cancel' | 'delay' | 'itemProblem' | 'refundStatus' | 'openCase';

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

/**
 * Gated help actions for an order. `returnWindowMsRemaining` comes from the
 * order payload (DELIVERED only); 0/undefined hides the item-problem entry —
 * the returns API enforces the window regardless.
 */
export function helpActions(status: string, returnWindowMsRemaining = 0): HelpActionId[] {
  const actions: HelpActionId[] = ['track'];
  if (CANCELLABLE.has(status)) actions.push('cancel');
  else if (POST_PICKUP.has(status)) actions.push('delay');
  else if (status === 'DELIVERED' && returnWindowMsRemaining > 0) actions.push('itemProblem');
  actions.push('refundStatus');
  actions.push('openCase');
  return actions;
}
