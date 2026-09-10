/**
 * Status label map (C2: SCREAMING_SNAKE → human text).
 * ponytail: single source of truth for order status display strings.
 */

const STATUS_LABELS: Record<string, string> = {
  CREATED: 'Order placed',
  PENDING_PAYMENT: 'Awaiting payment',
  PAYMENT_CONFIRMED: 'Payment received',
  STORE_ACCEPTED: 'Store confirmed',
  PICKING: 'Being picked',
  PACKED: 'Packed & ready',
  ASSIGNED: 'Rider assigned',
  PICKED_UP: 'Out for delivery',
  IN_TRANSIT: 'On the way',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
  RETURNED: 'Returned',
  RETURN_REQUESTED: 'Return requested',
  SETTLED: 'Settled',
};

export function statusLabel(s: string): string {
  return STATUS_LABELS[s] ?? s;
}
