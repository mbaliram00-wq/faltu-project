import { prisma } from '@faltu/db';
import type { DispatchOffer } from './types.js';

// ponytail: single-rider assignment, full Delivery Matching engine when > 1000 concurrent orders
export async function assignRider(orderId: string): Promise<DispatchOffer> {
  const dispatch = await prisma.dispatchAssignment.create({
    data: { orderId, riderId: 'rider_default', status: 'CREATED' },
  });
  const updated = await prisma.dispatchAssignment.update({
    where: { id: dispatch.id },
    data: { status: 'ACCEPTED' },
  });
  return {
    id: updated.id,
    orderId: updated.orderId,
    riderId: updated.riderId ?? 'rider_default',
    status: updated.status as DispatchOffer['status'],
  };
}
