/**
 * Saga 2 — failed delivery → re-attempt → returned → settlement.
 *
 * The order state machine already allows FAILED_DELIVERY → RE_ATTEMPT |
 * RETURNED and RETURNED → SETTLEMENT_PENDING; this saga only decides which
 * branch fires, so the transition rules stay in the order module (ADR-002/010).
 */
import { proxyActivities } from '@temporalio/workflow';
const { transitionOrder, releaseStock, payoutSettlement, notifyBuyer } = proxyActivities({
    startToCloseTimeout: '2 minutes',
    retry: { maximumAttempts: 3, initialInterval: '5s', backoffCoefficient: 2 },
});
export const MAX_DELIVERY_ATTEMPTS = 2;
export async function failedDeliverySaga(input) {
    const attempt = input.attempt ?? 1;
    if (attempt > MAX_DELIVERY_ATTEMPTS) {
        await releaseStock({ orderId: input.orderId, actorId: input.actorId });
        await transitionOrder({ orderId: input.orderId, actorId: input.actorId, to: 'RETURNED' });
        await payoutSettlement({ orderId: input.orderId, actorId: input.actorId });
        await notifyBuyer({
            userId: input.actorId,
            type: 'ORDER',
            title: 'Order returned',
            body: `We could not deliver order ${input.orderId} after ${MAX_DELIVERY_ATTEMPTS} attempts. It is on its way back.`,
            data: { orderId: input.orderId },
        });
        return { outcome: 'RETURNED' };
    }
    // Re-attempt: the rider takes the same order out again.
    await transitionOrder({ orderId: input.orderId, actorId: input.actorId, to: 'RE_ATTEMPT' });
    await transitionOrder({ orderId: input.orderId, actorId: input.actorId, to: 'IN_TRANSIT' });
    return { outcome: `RE_ATTEMPT_${attempt}` };
}
//# sourceMappingURL=failed-delivery-saga.js.map