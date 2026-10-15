/**
 * Saga 1 — refund after a cancel or a post-delivery return.
 *
 * Today the monolith calls `onOrderCancelled` / `onReturnCompleted` inline and
 * swallows a PSP failure. Here the PSP ack is an activity, so a slow or flaky
 * gateway no longer holds the request thread, and the order transition is
 * sequenced after a durable acknowledgement.
 */
import { proxyActivities, condition, defineSignal, setHandler } from '@temporalio/workflow';
import type { FulfilmentActivities } from './activity-types.js';

const { transitionOrder, refundPayment, notifyBuyer } = proxyActivities<FulfilmentActivities>({
  startToCloseTimeout: '2 minutes',
  retry: { maximumAttempts: 5, initialInterval: '2s', backoffCoefficient: 2 },
});

export interface RefundSagaInput {
  orderId: string;
  actorId: string;
  kind: 'cancel' | 'return';
  refundAmountPaisa?: number;
}

/** Ops may attach a manual PSP reference when the webhook was missed. */
export const refundConfirmationSignal = defineSignal<[string]>('refundConfirmation');

export async function refundSaga(input: RefundSagaInput): Promise<{ paymentId: string | null }> {
  let pspRef = '';

  setHandler(refundConfirmationSignal, (ref: string) => {
    pspRef = ref;
  });

  // Wait for the PSP to ack before advancing — bounded so a silent gateway
  // cannot park the saga forever.
  const acked = await condition(() => pspRef !== '', '10 minutes');
  if (!acked) {
    await notifyBuyer({
      userId: input.actorId,
      type: 'ORDER',
      title: 'Refund delayed',
      body: `Refund for order ${input.orderId} is still processing with the payment provider.`,
      data: { orderId: input.orderId },
    });
    return { paymentId: null };
  }

  const result = await refundPayment({
    orderId: input.orderId,
    actorId: input.actorId,
    kind: input.kind,
    refundAmountPaisa: input.refundAmountPaisa,
    pspRef,
  });

  // Idempotent: re-delivering the same orderId never double-refunds.
  await transitionOrder({
    orderId: input.orderId,
    actorId: input.actorId,
    to: 'REFUNDED',
  });

  return { paymentId: result.paymentId };
}
