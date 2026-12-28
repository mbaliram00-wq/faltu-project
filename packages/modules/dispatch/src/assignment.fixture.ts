import type { Prisma } from '@faltu/db';
import type { DispatchServiceDeps } from './service.js';

/** Test-only order owner. The caller supplies mock delegates for the claim. */
export function assignmentFixture(
  tx: Pick<Prisma.TransactionClient, 'dispatchAssignment' | 'dispatchOffer'>,
): NonNullable<DispatchServiceDeps['commitAssignment']> {
  return async (id, _actorId, claim) => {
    await claim(tx);
    return { id, status: 'ASSIGNED' };
  };
}
