/**
 * Presentation helpers for the support shell — pure, unit-tested.
 * No backend changes: everything here is derived from payloads the API already returns.
 */

/** Statuses the order state machine allows a cancel from (modules/order/src/state-machine.ts). */
const CANCELABLE = [
  'CREATED',
  'PENDING_PAYMENT',
  'PAYMENT_CONFIRMED',
  'STORE_ACCEPTED',
  'PICKING',
  'PACKING',
  'PACKED',
] as const;

/** Settlement is only reachable from SETTLEMENT_PENDING. */
const SETTLEABLE = ['SETTLEMENT_PENDING'] as const;

export function canCancel(status: string): boolean {
  return (CANCELABLE as readonly string[]).includes(status);
}

export function canSettle(status: string): boolean {
  return (SETTLEABLE as readonly string[]).includes(status);
}

/** True when the cancel flow is definitely done and cannot be retried. */
export function isTerminalCancelled(status: string): boolean {
  return ['CANCELLED', 'REFUNDED', 'SETTLED', 'REJECTED', 'SETTLEMENT_PENDING'].includes(status);
}

export function isActiveDelivery(status: string): boolean {
  return ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'].includes(status);
}

export function short(id: string): string {
  return id.length > 8 ? `${id.slice(0, 8)}…` : id;
}

export function looksLikeUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.trim());
}

const STATUS_PHRASES: Record<string, string> = {
  CREATED: 'Order placed',
  PENDING_PAYMENT: 'Awaiting payment',
  PAYMENT_CONFIRMED: 'Payment confirmed',
  STORE_ACCEPTED: 'Store accepted the order',
  PICKING: 'Picking started',
  PACKING: 'Packing started',
  PACKED: 'Order packed',
  ASSIGNED: 'Rider assigned',
  PICKED_UP: 'Rider picked up the order',
  IN_TRANSIT: 'Out for delivery',
  DELIVERED: 'Delivered',
  FAILED_DELIVERY: 'Delivery failed',
  RE_ATTEMPT: 'Re-attempting delivery',
  RETURNED: 'Returned to store',
  RETURN_REQUESTED: 'Return requested',
  REJECTED: 'Return rejected',
  CANCELLED: 'Order cancelled',
  REFUNDED: 'Refunded',
  SETTLEMENT_PENDING: 'Settlement pending',
  SETTLED: 'Settled',
};

/** Readable label for a terminal order status. Unknown statuses pass through unchanged. */
export function statusPhrase(status: string): string {
  return STATUS_PHRASES[status] ?? status;
}

const SEED_ROLES: Record<string, string> = {
  '11111111-1111-4111-8111-111111111111': 'buyer',
  '99999999-9999-4999-8999-999999999999': 'admin',
  '88888888-8888-4888-8888-888888888888': 'partner',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa': 'picker',
  'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1': 'packer',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb': 'rider',
  'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2': 'rider',
  'dddddddd-dddd-4ddd-8ddd-dddddddddddd': 'manager',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee': 'support',
};

/**
 * Role label for an event actor. Seed ids map to their seeded role; anything
 * else is "staff". Never invent a personal name from an opaque id.
 */
export function actorLabel(actorId: string): string {
  return SEED_ROLES[actorId] ?? 'staff';
}

/** Item line: API product name when hydrated, else a neutral label. */
export function itemLabel(item: { productId: string; name?: string | null }): string {
  return item.name?.trim() || 'Item';
}

export function formatDateTime(value: string | Date): string {
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatDate(value: string | Date): string {
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}
