import { STORE_SCOPED_ROLES, type AuthPayload } from '@faltu/utils/auth';
import { prisma } from '@faltu/db';
import { canTransition } from './state-machine.js';

/** Store-scoped operational roles (JWT must include storeId). */
const STORE_STAFF = new Set(['partner', 'picker', 'packer', 'rider', 'kitchen', 'manager']);

/**
 * Stage 1: owner, admin, support, or store-scoped staff.
 * Optional `enforce` (ROADMAP 150): role-matrix gate bound to the actor's
 * claims. Ownership stays local — order tuple carries buyerId/storeId but no
 * Store.partnerId, so buyer-own + store-claim matching above is the ReBAC
 * dimension; the matrix adds the role dimension on top.
 */
export function canAccessOrder(
  user: AuthPayload,
  order: { buyerId: string; storeId: string },
  enforce?: (resource: string, action: string) => boolean,
): boolean {
  const base =
    user.role === 'admin' ||
    user.role === 'support' ||
    order.buyerId === user.sub ||
    (STORE_STAFF.has(user.role) && user.storeId && user.storeId === order.storeId);
  if (!base) return false;
  return enforce ? enforce('order', 'read') : true;
}

/**
 * Delivery-transition ownership. A rider may act only on the delivery assigned
 * to them — sharing a store with another rider is not ownership. Non-riders pass
 * through (their role matrix already gates them). `assignedRiderId` is the
 * server-resolved assignment rider (null when the order has no active assignment).
 */
/** Only the picker who claimed a PICKING order may edit line quantities. */
export function canUpdatePicklist(
  user: AuthPayload,
  order: { status: string; pickerId?: string | null },
): boolean {
  return user.role === 'picker' && order.status === 'PICKING' && order.pickerId === user.sub;
}

/** A store-scoped picker token alone does not confer ownership of another task. */
export function ownsPickTask(
  user: AuthPayload,
  order: { pickerId?: string | null },
): boolean {
  return user.role === 'picker' && order.pickerId === user.sub;
}

export function riderOwnsAssignment(
  user: AuthPayload,
  assignedRiderId: string | null,
): boolean {
  if (user.role !== 'rider') return true;
  return assignedRiderId !== null && assignedRiderId === user.sub;
}

/** Roles that list orders for their JWT storeId. */
export function listsStoreOrders(role: string): boolean {
  return STORE_STAFF.has(role);
}

/** Roles that list all orders (optional buyerId filter). */
export function listsAllOrders(role: string): boolean {
  return role === 'admin' || role === 'support';
}

/**
 * ETERNAL_SPLIT: a menu store (`Store.cuisine` set) is a restaurant kitchen —
 * the partner owns its food, so there is no floor work. Pickers and packers have
 * no line to play on; kitchen/partner own accept → prep → ready instead.
 * `menuStore` false (absence included) means the dark-store pick floor is live.
 */
export function pickFloorBlocked(role: string, menuStore: boolean): boolean {
  if (!menuStore) return false;
  return role === 'picker' || role === 'packer';
}

const KITCHEN_VERBS = new Set(['STORE_ACCEPTED', 'PICKING', 'PACKING', 'PACKED']);

export function kitchenFloorBlocked(role: string, menuStore: boolean, toStatus: string): boolean {
  if (menuStore) return false;
  if (role !== 'partner' && role !== 'kitchen') return false;
  return KITCHEN_VERBS.has(toStatus);
}

export const MAX_FAILED_DELIVERIES = 3;

export function reattemptBlocked(failedCount: number): boolean {
  return failedCount >= MAX_FAILED_DELIVERIES;
}

const PARTNER_TO = new Set([
  'STORE_ACCEPTED',
  'ASSIGNED',
  'RETURNED', // Stage 6: complete post-delivery return
  'CANCELLED', // decline paid order (machine gates legal from-states)
]);
// Restaurant/menu-store partners retain restaurant accept → prep → ready.
// Grocery/dark-store partners use PARTNER_TO above and cannot perform floor work.
const MENU_PARTNER_TO = new Set([
  'STORE_ACCEPTED',
  'PICKING',
  'PACKING',
  'PACKED',
  'ASSIGNED',
  'RETURNED',
  'CANCELLED',
]);
const PICKER_TO = new Set(['PICKING', 'PACKING', 'PACKED']);
/** Pack station only. Starting a pick is the picker's job. */
const PACKER_TO = new Set(['PACKING', 'PACKED']);
const RIDER_TO = new Set([
  'PICKED_UP',
  'IN_TRANSIT',
  // Delivery completion must use submitDeliveryProof, never generic status PATCH.
  'FAILED_DELIVERY',
  'RETURNED', // reverse logistics; releases HARD stock
  'RE_ATTEMPT',
]);
const KITCHEN_TO = new Set(['STORE_ACCEPTED', 'PICKING', 'PACKING', 'PACKED', 'CANCELLED']);
const MANAGER_TO = new Set([
  'CANCELLED',
  'STORE_ACCEPTED',
  'ASSIGNED',
  'FAILED_DELIVERY',
  'RETURNED',
  'RE_ATTEMPT',
]);
/** Support: cancel and complete/reject post-delivery return. Refund status is payment-owned. */
const SUPPORT_TO = new Set(['CANCELLED', 'RETURNED', 'REJECTED']);

/**
 * Buyers: CANCELLED + RETURN_REQUESTED (post-delivery return).
 * Support: CANCELLED / RETURNED when machine allows. REFUNDED is payment-workflow-owned.
 * Store staff: role-specific edges when store matches.
 * Admins: any legal transition.
 */
export function canRequestTransition(
  user: AuthPayload,
  fromStatus: string,
  toStatus: string,
  order?: { storeId: string; pickerId?: string | null },
  menuStore = false,
): boolean {
  if (!canTransition(fromStatus, toStatus)) return false;
  // Admins may not manufacture fulfillment evidence: pickup/transit/delivery
  // must go through the rider + delivery-proof path, not a generic status edit.
  if (user.role === 'admin') {
    if (toStatus === 'PICKED_UP' || toStatus === 'IN_TRANSIT' || toStatus === 'DELIVERED') return false;
    return true;
  }
  if (user.role === 'buyer') {
    return toStatus === 'CANCELLED' || toStatus === 'RETURN_REQUESTED';
  }
  if (user.role === 'support') return SUPPORT_TO.has(toStatus);
  // Rider is dispatch-attached, not store-scoped (no storeId claim); ownership
  // lives in riderOwnsAssignment + the assignment seam, not store matching.
  if (user.role === 'rider') return RIDER_TO.has(toStatus);

  const storeOk = Boolean(user.storeId && order?.storeId === user.storeId);
  if (!storeOk) return false;

  if (user.role === 'partner') return (menuStore ? MENU_PARTNER_TO : PARTNER_TO).has(toStatus);
  if (user.role === 'picker') return PICKER_TO.has(toStatus);
  // A packer may seal only work that has actually been claimed by a picker.
  if (user.role === 'packer') return Boolean(order?.pickerId) && PACKER_TO.has(toStatus);
  if (user.role === 'kitchen') return KITCHEN_TO.has(toStatus);
  if (user.role === 'manager') return MANAGER_TO.has(toStatus);
  return false;
}


/**
 * Database-backed access check for order reads/mutations.
 *
 * `canAccessOrder` keeps the fast synchronous role/store/buyer checks. For
 * partners, this additionally verifies the order's store is still owned by the
 * authenticated partner in PostgreSQL, defeating stale or mismatched storeId
 * claims without changing the synchronous API used by callers.
 */
export async function canAccessOrderSecure(
  user: AuthPayload,
  order: { buyerId: string; storeId: string },
  enforce?: (resource: string, action: string) => boolean,
): Promise<boolean> {
  if (!canAccessOrder(user, order, enforce)) return false;
  if (user.role === 'partner') {
    const store = await prisma.store.findUnique({
      where: { id: order.storeId },
      select: { partnerId: true },
    });
    return store?.partnerId === user.sub;
  }
  // Store-scoped access requires an explicit active Staff assignment.
  // Missing mappings fail closed; legacy JWT storeId claims are not authorization.
  if (!STORE_SCOPED_ROLES.has(user.role)) return true;
  const rows = await prisma.staff.findMany({
    where: { userId: user.sub, role: user.role },
    select: { storeId: true, active: true },
  });
  return rows.some((r) => r.active && r.storeId === order.storeId);
}

/**
 * List authorization for store-scoped order boards. A JWT storeId is a routing
 * hint, not proof of current staff membership; require an active DB assignment
 * before returning a store's entire order collection.
 */
export async function canListStoreOrdersSecure(user: AuthPayload, storeId: string): Promise<boolean> {
  if (!STORE_SCOPED_ROLES.has(user.role) || !user.storeId || user.storeId !== storeId) return false;
  const rows = await prisma.staff.findMany({
    where: { userId: user.sub, role: user.role },
    select: { storeId: true, active: true },
  });
  return rows.some((r) => r.active && r.storeId === storeId);
}
