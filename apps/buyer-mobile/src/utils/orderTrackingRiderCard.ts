/**
 * Pure decision helper for the live-rider UI on OrderTrackingScreen.
 *
 * The rider card / map must NEVER appear for a terminal order (DELIVERED,
 * CANCELLED, REFUNDED, …): the dispatch assignment row persists in the DB
 * after delivery, so a flag like `assigned = true` alone would keep the
 * "Rider assigned — locating…" card (and the map) on a completed order.
 *
 * Extracted + unit-tested so the rule lives in one place (house pattern:
 * `statusLabel.ts`, `checkoutGate.ts`).
 */
export const TERMINAL_ORDER_STATUSES = new Set([
  'DELIVERED',
  'CANCELLED',
  'REFUNDED',
  'RETURNED',
  'SETTLED',
  'FAILED_DELIVERY',
]);

export type RiderCardMode = 'map' | 'locating' | null;

/**
 * Which rider UI to render.
 *
 * @param status   the order's current status
 * @param hasTimeline whether the timeline payload has loaded
 * @param assigned  whether a rider is assigned to this order
 * @param hasRiderPos whether we have a live rider position
 */
export function riderCardMode(
  status: string,
  hasTimeline: boolean,
  assigned: boolean,
  hasRiderPos: boolean,
): RiderCardMode {
  if (!hasTimeline) return null;
  if (TERMINAL_ORDER_STATUSES.has(status)) return null;
  if (hasRiderPos) return 'map';
  if (assigned) return 'locating';
  return null;
}
