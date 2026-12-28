import { prisma } from '@faltu/db';
import type { DispatchServiceDeps } from '@faltu/modules/dispatch';
import { transitionOrder, type OrderServiceDeps } from '@faltu/modules/order';

type AssignmentTransitions = Required<Pick<DispatchServiceDeps, 'commitAssignment' | 'transitionOrder'>>;

/** Fresh dispatch writes join the canonical Order transaction. The recovery
 * sweep can still advance an older assignment that was persisted separately. */
export function dispatchOrderTransitions(
  stock: OrderServiceDeps,
  recordAssignment: (delaySeconds: number | undefined) => void,
): AssignmentTransitions {
  async function advance(
    orderId: string,
    status: string,
    actorId: string,
    claimAssignment?: Parameters<AssignmentTransitions['commitAssignment']>[2],
  ) {
    const before = status === 'ASSIGNED'
      ? await prisma.order.findUnique({ where: { id: orderId }, select: { updatedAt: true } })
      : null;
    const order = await transitionOrder(orderId, status, actorId, stock,
      claimAssignment ? { claimAssignment } : {});
    if (!order) return null;
    if (order.status === 'ASSIGNED') {
      // Capture elapsed time from the last PACKED write, counting only commits.
      recordAssignment(before ? Math.max(0, Date.now() - before.updatedAt.getTime()) / 1000 : undefined);
    }
    return { id: order.id, status: order.status };
  }

  return {
    transitionOrder: advance,
    commitAssignment: (id, actor, claim) => advance(id, 'ASSIGNED', actor, claim),
  };
}
