import { prisma } from '@faltu/db';
import { canManageStore } from '@faltu/modules/inventory';
import type { AuthPayload } from '@faltu/utils/auth';

/**
 * Resolve the order's store from PostgreSQL, then authorize the actor against
 * that persisted store. Never treat the request's order ID or JWT storeId as
 * proof of store ownership.
 */
export async function canManageOrderStore(
  user: AuthPayload,
  orderId: string,
): Promise<boolean> {
  const target = await prisma.order.findUnique({
    where: { id: orderId },
    select: { storeId: true },
  });
  if (!target) return false;
  return canManageStore(user, target.storeId);
}
