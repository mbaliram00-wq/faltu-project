// mirrors CONTEXT.md allowed transitions
const TRANSITIONS: Record<string, string[]> = {
  CREATED: ['PENDING_PAYMENT', 'CANCELLED'],
  PENDING_PAYMENT: ['PAYMENT_CONFIRMED', 'CANCELLED'],
  PAYMENT_CONFIRMED: ['STORE_ACCEPTED', 'CANCELLED'],
  STORE_ACCEPTED: ['PICKING', 'CANCELLED'],
  PICKING: ['PACKING', 'PACKED', 'CANCELLED'],
  PACKING: ['PACKED', 'CANCELLED'],
  PACKED: ['ASSIGNED', 'CANCELLED'],
  ASSIGNED: ['PICKED_UP'],
  PICKED_UP: ['IN_TRANSIT'],
  IN_TRANSIT: ['DELIVERED', 'FAILED_DELIVERY'],
  FAILED_DELIVERY: ['RE_ATTEMPT', 'RETURNED'],
  RE_ATTEMPT: ['IN_TRANSIT', 'RETURNED'],
  RETURNED: ['SETTLEMENT_PENDING'],
  CANCELLED: ['REFUNDED'],
  REFUNDED: ['SETTLEMENT_PENDING'],
  SETTLEMENT_PENDING: ['SETTLED'],
  SETTLED: [],
  /** Stage 6 lite: buyer quality return after delivery. */
  DELIVERED: ['RETURN_REQUESTED'],
  RETURN_REQUESTED: ['RETURNED', 'REJECTED', 'DELIVERED'],
  /** Ops rejected the return request (terminal; order stays delivered). */
  REJECTED: [],
};

export function canTransition(from: string, to: string): boolean {
  // Reject inherited Object.prototype keys, not just absent status strings.
  if (!Object.hasOwn(TRANSITIONS, from)) return false;
  const allowed = TRANSITIONS[from];
  return Array.isArray(allowed) && allowed.includes(to);
}

export function isValidStatus(s: string): boolean {
  return Object.hasOwn(TRANSITIONS, s);
}
