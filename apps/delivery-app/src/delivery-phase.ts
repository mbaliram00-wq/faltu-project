/**
 * Rider delivery phase + next action — the "what do I do NEXT" source of truth.
 * Mirrors the order state machine (packages/modules/order/src/state-machine.ts).
 */
export type DeliveryPhase =
  | 'ASSIGNMENT'
  | 'TO_PICKUP'
  | 'AT_PICKUP'
  | 'TO_CUSTOMER'
  | 'AT_DELIVERY'
  | 'EXCEPTION'
  | 'COMPLETE';

export type PrimaryActionId =
  | 'NAVIGATE_TO_PICKUP'
  | 'ARRIVED_AT_PICKUP'
  | 'CONFIRM_PICKUP'
  | 'START_DELIVERY'
  | 'ARRIVED_AT_CUSTOMER'
  | 'COMPLETE_DELIVERY'
  | 'RE_ATTEMPT'
  | 'RETURN_TO_STORE'
  | 'NONE';

export interface PrimaryAction {
  id: PrimaryActionId;
  label: string;
  /** Backend status transition; absent for local-only actions. */
  to?: string;
}

export interface DeliveryPosition {
  status: string;
  /** Rider tapped "I'm here" at the store (local until pickup confirmed). */
  atPickup?: boolean;
  /** Rider tapped "I'm here" at the customer. */
  atCustomer?: boolean;
}

const TERMINAL = new Set(['DELIVERED', 'RETURNED', 'CANCELLED', 'REFUNDED', 'SETTLED']);
const EXCEPTION = new Set(['FAILED_DELIVERY']);
const ACTIVE = new Set(['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'RE_ATTEMPT']);

export function isTerminalStatus(status: string): boolean {
  return TERMINAL.has(status);
}

export function isActiveDelivery(status: string): boolean {
  return ACTIVE.has(status);
}

/**
 * Outcome transitions close or harm a delivery (delivered, returned, failed).
 * They are never queued offline or shown optimistically: a rider who reads
 * "delivered" on screen while the server never heard it stops chasing the
 * order. Intermediate steps may be queued — they are re-tappable.
 */
export function requiresServerConfirm(to: string): boolean {
  return TERMINAL.has(to) || EXCEPTION.has(to);
}

export function deliveryPhase(p: DeliveryPosition): DeliveryPhase {
  const { status } = p;
  if (TERMINAL.has(status)) return 'COMPLETE';
  if (EXCEPTION.has(status)) return 'EXCEPTION';
  if (status === 'ASSIGNED') return p.atPickup ? 'AT_PICKUP' : 'TO_PICKUP';
  if (status === 'PICKED_UP') return 'TO_CUSTOMER';
  if (status === 'IN_TRANSIT' || status === 'RE_ATTEMPT') {
    return p.atCustomer ? 'AT_DELIVERY' : 'TO_CUSTOMER';
  }
  return 'ASSIGNMENT';
}

export function nextAction(p: DeliveryPosition): PrimaryAction {
  const { status } = p;
  if (status === 'ASSIGNED') {
    return p.atPickup
      ? { id: 'CONFIRM_PICKUP', label: 'Confirm pickup', to: 'PICKED_UP' }
      : { id: 'NAVIGATE_TO_PICKUP', label: 'Navigate to pickup' };
  }
  if (status === 'PICKED_UP') {
    return { id: 'START_DELIVERY', label: 'Start delivery', to: 'IN_TRANSIT' };
  }
  if (status === 'IN_TRANSIT' || status === 'RE_ATTEMPT') {
    return p.atCustomer
      ? { id: 'COMPLETE_DELIVERY', label: 'Complete delivery', to: 'DELIVERED' }
      : { id: 'ARRIVED_AT_CUSTOMER', label: "I'm here" };
  }
  if (status === 'FAILED_DELIVERY') {
    return { id: 'RE_ATTEMPT', label: 'Re-attempt delivery', to: 'RE_ATTEMPT' };
  }
  return { id: 'NONE', label: 'No action' };
}

export function secondaryActions(p: DeliveryPosition): PrimaryAction[] {
  const out: PrimaryAction[] = [];
  if (p.status === 'ASSIGNED' && !p.atPickup) {
    out.push({ id: 'ARRIVED_AT_PICKUP', label: "I'm here" });
  }
  if ((p.status === 'IN_TRANSIT' || p.status === 'RE_ATTEMPT') && !p.atCustomer) {
    out.push({ id: 'ARRIVED_AT_CUSTOMER', label: "I'm here" });
  }
  if (p.status === 'FAILED_DELIVERY') {
    out.push({ id: 'RETURN_TO_STORE', label: 'Return to store', to: 'RETURNED' });
  }
  return out;
}

export function canReportIssue(status: string): boolean {
  return ACTIVE.has(status);
}
