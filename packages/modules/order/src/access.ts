import type { AuthPayload } from '@faltu/utils/auth';
import { canTransition } from './state-machine.js';

/** Store-scoped operational roles (JWT must include storeId). */
const STORE_STAFF = new Set(['partner', 'picker', 'rider', 'kitchen', 'manager']);

/** Stage 1: owner, admin, support, or store-scoped staff. */
export function canAccessOrder(
  user: AuthPayload,
  order: { buyerId: string; storeId: string },
): boolean {
  if (user.role === 'admin' || user.role === 'support') return true;
  if (order.buyerId === user.sub) return true;
  if (STORE_STAFF.has(user.role) && user.storeId && user.storeId === order.storeId) return true;
  return false;
}

/** Roles that list orders for their JWT storeId. */
export function listsStoreOrders(role: string): boolean {
  return STORE_STAFF.has(role);
}

/** Roles that list all orders (optional buyerId filter). */
export function listsAllOrders(role: string): boolean {
  return role === 'admin' || role === 'support';
}

const PARTNER_TO = new Set([
  'STORE_ACCEPTED',
  'PICKING',
  'PACKED',
  'ASSIGNED',
  'RETURNED', // Stage 6: complete post-delivery return
  'REJECTED', // Stage 6: ops rejects a return request
]);
const PICKER_TO = new Set(['PICKING', 'PACKED']);
const RIDER_TO = new Set([
  'PICKED_UP',
  'IN_TRANSIT',
  'DELIVERED',
  'FAILED_DELIVERY',
  'RETURNED', // reverse logistics; releases HARD stock
  'REJECTED', // Stage 6: ops rejects a return request
  'RE_ATTEMPT',
]);
const KITCHEN_TO = new Set(['STORE_ACCEPTED', 'PICKING', 'PACKED']);
const MANAGER_TO = new Set([
  'CANCELLED',
  'STORE_ACCEPTED',
  'PICKING',
  'PACKED',
  'ASSIGNED',
  'PICKED_UP',
  'IN_TRANSIT',
  'DELIVERED',
  'FAILED_DELIVERY',
  'RETURNED',
  'REJECTED',
  'RE_ATTEMPT',
]);
/** Support: cancel, refund, complete/reject post-delivery return. */
const SUPPORT_TO = new Set(['CANCELLED', 'REFUNDED', 'RETURNED', 'REJECTED']);

/**
 * Buyers: CANCELLED + RETURN_REQUESTED (post-delivery return).
 * Support: CANCELLED / REFUNDED / RETURNED when machine allows.
 * Store staff: role-specific edges when store matches.
 * Admins: any legal transition.
 */
export function canRequestTransition(
  user: AuthPayload,
  fromStatus: string,
  toStatus: string,
  order?: { storeId: string },
): boolean {
  if (!canTransition(fromStatus, toStatus)) return false;
  if (user.role === 'admin') return true;
  if (user.role === 'buyer') {
    return toStatus === 'CANCELLED' || toStatus === 'RETURN_REQUESTED';
  }
  if (user.role === 'support') return SUPPORT_TO.has(toStatus);

  const storeOk = Boolean(user.storeId && order?.storeId === user.storeId);
  if (!storeOk) return false;

  if (user.role === 'partner') return PARTNER_TO.has(toStatus);
  if (user.role === 'picker') return PICKER_TO.has(toStatus);
  if (user.role === 'rider') return RIDER_TO.has(toStatus);
  if (user.role === 'kitchen') return KITCHEN_TO.has(toStatus);
  if (user.role === 'manager') return MANAGER_TO.has(toStatus);
  return false;
}
