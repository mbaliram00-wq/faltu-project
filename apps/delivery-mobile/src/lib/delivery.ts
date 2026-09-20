/**
 * Delivery phase logic — the rider's next correct action.
 *
 * Pure and tested so the rider's workflow lives in one place rather than in
 * render code.
 *
 * TRUTHFULNESS — what the backend actually gives us:
 *   ✓ order status, and the rider transitions the server accepts
 *     (PICKED_UP, IN_TRANSIT, DELIVERED, FAILED_DELIVERY, RETURNED, RE_ATTEMPT)
 *   ✓ a real offer expiry timestamp
 *   ✗ NO ETA and NO distance on an assignment, so this module never shows a
 *     countdown to the customer — only elapsed time since assignment
 *   ✗ NO "arrived" status: arrival is a LOCAL waypoint the rider marks, and it
 *     never changes the order status
 *   ✗ NO failure reason field, so a failed delivery cannot carry a code
 */

import type { DispatchOffer, Order } from '@faltu/api-client';

export type DeliveryPhase = 'TO_PICKUP' | 'AT_PICKUP' | 'TO_CUSTOMER' | 'AT_CUSTOMER' | 'DONE';

export type RiderAction =
  | 'navigatePickup'
  | 'arrivedPickup'
  | 'confirmPickup'
  | 'startTransit'
  | 'navigateCustomer'
  | 'arrivedCustomer'
  | 'confirmDelivery'
  | 'reportFailed';

export interface DeliveryStep {
  phase: DeliveryPhase;
  action: RiderAction | null;
  /** Server status this action writes, when it is a real transition. */
  to: string | null;
  /** True when the action only moves a local waypoint. */
  local: boolean;
}

export interface ArrivalState {
  arrivedAtPickup: boolean;
  arrivedAtCustomer: boolean;
}

/** Statuses the rider still has work on. */
const ACTIVE = new Set(['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT']);
/** Statuses that close the delivery out. */
const CLOSED = new Set(['DELIVERED', 'FAILED_DELIVERY', 'RETURNED', 'CANCELLED']);

export function isActiveDelivery(status: string): boolean {
  return ACTIVE.has(String(status));
}

export function isClosedDelivery(status: string): boolean {
  return CLOSED.has(String(status));
}

export function phaseOf(status: string, arrival: ArrivalState): DeliveryPhase {
  switch (String(status)) {
    case 'ASSIGNED':
      return arrival.arrivedAtPickup ? 'AT_PICKUP' : 'TO_PICKUP';
    case 'PICKED_UP':
    case 'IN_TRANSIT':
      return arrival.arrivedAtCustomer ? 'AT_CUSTOMER' : 'TO_CUSTOMER';
    default:
      return 'DONE';
  }
}

/**
 * Exactly one next action per state (§9). Arrival steps are local waypoints;
 * everything else is a real server transition the rider role is allowed.
 */
export function nextStep(status: string, arrival: ArrivalState): DeliveryStep {
  switch (String(status)) {
    case 'ASSIGNED':
      return arrival.arrivedAtPickup
        ? { phase: 'AT_PICKUP', action: 'confirmPickup', to: 'PICKED_UP', local: false }
        : { phase: 'TO_PICKUP', action: 'navigatePickup', to: null, local: true };
    case 'PICKED_UP':
      return { phase: 'TO_CUSTOMER', action: 'startTransit', to: 'IN_TRANSIT', local: false };
    case 'IN_TRANSIT':
      return arrival.arrivedAtCustomer
        ? { phase: 'AT_CUSTOMER', action: 'confirmDelivery', to: 'DELIVERED', local: false }
        : { phase: 'TO_CUSTOMER', action: 'navigateCustomer', to: null, local: true };
    default:
      return { phase: 'DONE', action: null, to: null, local: false };
  }
}

/** Secondary actions valid for the current state, always visually subordinate. */
export function secondaryActions(status: string, arrival: ArrivalState): RiderAction[] {
  switch (String(status)) {
    case 'ASSIGNED':
      return arrival.arrivedAtPickup ? [] : ['arrivedPickup'];
    case 'IN_TRANSIT':
      return arrival.arrivedAtCustomer ? ['reportFailed'] : ['arrivedCustomer', 'reportFailed'];
    case 'PICKED_UP':
      return ['reportFailed'];
    default:
      return [];
  }
}

// ── Phase timeline (§23) ────────────────────────────────────────────────────

export const TIMELINE: { key: string; label: string }[] = [
  { key: 'ASSIGNED', label: 'Assigned' },
  { key: 'TO_PICKUP', label: 'Going to store' },
  { key: 'AT_PICKUP', label: 'At store' },
  { key: 'PICKED_UP', label: 'Picked up' },
  { key: 'IN_TRANSIT', label: 'In transit' },
  { key: 'AT_CUSTOMER', label: 'At customer' },
  { key: 'DELIVERED', label: 'Delivered' },
];

/**
 * Index into TIMELINE for the current real state + local arrival flags. The
 * timeline never advances on its own — only a server status or a rider tap
 * moves it.
 */
export function timelineIndex(status: string, arrival: ArrivalState): number {
  switch (String(status)) {
    case 'ASSIGNED':
      return arrival.arrivedAtPickup ? 2 : 1;
    case 'PICKED_UP':
      return 3;
    case 'IN_TRANSIT':
      return arrival.arrivedAtCustomer ? 5 : 4;
    case 'DELIVERED':
      return 6;
    default:
      return 0;
  }
}

// ── Offers (§7, §8) ─────────────────────────────────────────────────────────

export type OfferUrgency = 'calm' | 'soon' | 'critical' | 'expired';

export interface OfferView {
  orderId: string;
  expiresAtMs: number;
  secondsLeft: number;
  urgency: OfferUrgency;
  expired: boolean;
}

/** Real countdown from the server's `expiresAt`. Never a fabricated deadline. */
export function offerView(offer: Pick<DispatchOffer, 'orderId' | 'expiresAt'>, now: number): OfferView {
  const expiresAtMs = Date.parse(String(offer.expiresAt ?? ''));
  const valid = Number.isFinite(expiresAtMs);
  const secondsLeft = valid ? Math.max(0, Math.floor((expiresAtMs - now) / 1000)) : 0;
  const expired = !valid || secondsLeft <= 0;
  let urgency: OfferUrgency = 'calm';
  if (expired) urgency = 'expired';
  else if (secondsLeft <= 10) urgency = 'critical';
  else if (secondsLeft <= 30) urgency = 'soon';
  return { orderId: String(offer.orderId), expiresAtMs: expiresAtMs || 0, secondsLeft, urgency, expired };
}

export function offerUrgencyLabel(urgency: OfferUrgency): string {
  switch (urgency) {
    case 'critical':
      return 'Expiring';
    case 'soon':
      return 'Closing';
    case 'expired':
      return 'Expired';
    default:
      return 'Open';
  }
}

// ── Elapsed time (§22) ──────────────────────────────────────────────────────

/**
 * Minutes since the order was assigned, from the server's own timestamp. There
 * is no backend ETA, so this is what the rider sees — elapsed, not a promise.
 */
export function elapsedSinceAssigned(order: Pick<Order, 'updatedAt' | 'createdAt'>, now: number): number | null {
  const iso = order.updatedAt ?? order.createdAt;
  if (!iso) return null;
  const t = Date.parse(String(iso));
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.floor((now - t) / 60000));
}

/** Elapsed band. A display heuristic, not an SLA. */
export type TimeBand = 'calm' | 'attention' | 'late';
export const TIME_ATTENTION_MIN = 8;
export const TIME_LATE_MIN = 15;

export function timeBand(minutes: number | null): TimeBand {
  if (minutes == null) return 'calm';
  if (minutes >= TIME_LATE_MIN) return 'late';
  if (minutes >= TIME_ATTENTION_MIN) return 'attention';
  return 'calm';
}

// ── Availability (§6, §30) ──────────────────────────────────────────────────

/**
 * Availability is LOCAL ONLY. There is no server endpoint that records a rider
 * as on/off duty, so the app must never claim the server confirmed it. The
 * label says exactly what is true: this device is accepting work.
 */
export type Availability = 'offline' | 'online';

export function availabilityLabel(state: Availability): string {
  return state === 'online' ? 'Accepting deliveries' : 'Not accepting deliveries';
}
