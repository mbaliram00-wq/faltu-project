/**
 * Saga 3 — multi-store order: one payment, N stock reserves.
 *
 * Each leg reserves independently. A reserve failure only compensates the legs
 * that already succeeded — a grocery leg must not be released because a
 * restaurant leg failed.
 */
import { proxyActivities } from '@temporalio/workflow';
import type { FulfilmentActivities } from './activity-types.js';

const { reserveStock, releaseStock, transitionOrder, notifyBuyer } = proxyActivities<FulfilmentActivities>({
  startToCloseTimeout: '1 minute',
  retry: { maximumAttempts: 2, initialInterval: '1s', backoffCoefficient: 2 },
});

export interface MultiStoreSagaInput {
  orderId: string;
  buyerId: string;
  legs: { storeId: string; lines: { productId: string; quantity: number }[] }[];
}

export async function multiStoreSaga(input: MultiStoreSagaInput): Promise<{ outcome: string }> {
  const reserved: string[] = [];

  for (const leg of input.legs) {
    const ok = await reserveStock({ storeId: leg.storeId, lines: leg.lines });
    if (!ok) {
      // Compensate only what this saga reserved. Mode F (menu) legs report
      // success without touching StockSlot, so they never need compensating.
      for (const storeId of reserved) {
        await releaseStock({ storeId, orderId: input.orderId, actorId: input.buyerId });
      }
      await transitionOrder({ orderId: input.orderId, actorId: input.buyerId, to: 'CANCELLED' });
      await notifyBuyer({
        userId: input.buyerId,
        type: 'ORDER',
        title: 'Order cancelled',
        body: `We could not reserve items from one of the stores in your order.`,
        data: { orderId: input.orderId },
      });
      return { outcome: 'COMPENSATED' };
    }
    reserved.push(leg.storeId);
  }

  return { outcome: 'RESERVED' };
}
