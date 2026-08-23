/**
 * Order status-change side effects, extracted from the monolith composition
 * root so each leg (analytics, notifier fan-out, welfare-fee compliance
 * accrual, partner-webhook outbox) is independently unit-testable.
 *
 * Leg isolation: a failure in any one leg is logged and must not skip the
 * others — previously the compliance + webhook legs sat inside the notifier's
 * catch, so a notification failure silently dropped them.
 */
export interface OrderReactionDeps {
  notifier(input: {
    userId: string;
    type: string;
    title: string;
    body: string;
    data?: Record<string, unknown>;
    deliverData?: Record<string, unknown>;
    event: string;
    wsData?: Record<string, unknown>;
    opsData?: Record<string, unknown>;
  }): Promise<unknown | null>;
  analytics(event: string, data: unknown): void;
  prisma: {
    dispatchAssignment: {
      findUnique(args: { where: { orderId: string } }): Promise<{
        riderId: string | null;
      } | null>;
    };
    partnerWebhook: {
      findMany(args: { where: { storeId: string; enabled: boolean } }): Promise<
        { id: string; storeId: string }[]
      >;
    };
  };
  getRiderLocation(riderId: string): Promise<{ vehicleType?: string } | null | undefined>;
  getStoreState(storeId: string): Promise<string>;
  accrueDelivery(input: {
    orderId: string;
    riderId: string;
    state: string;
    vehicleType?: string;
  }): Promise<unknown>;
  enqueueWebhookDelivery(
    webhook: { id: string },
    payload: Record<string, unknown>,
  ): Promise<unknown>;
  incCounter(name: string, labels?: Record<string, string | number>): void;
  logger: { warn(obj: unknown, msg: string): void };
  now?: () => Date;
}

export function createOrderStatusReaction(deps: OrderReactionDeps) {
  return async (
    order: { id: string; buyerId: string; storeId: string; status: string },
    fromStatus: string,
  ): Promise<void> => {
    if (fromStatus === 'PENDING_PAYMENT' && order.status === 'PAYMENT_CONFIRMED') {
      deps.analytics('order:placed', { orderId: order.id, storeId: order.storeId });
    }
    if (order.status === 'DELIVERED') {
      deps.analytics('order:delivered', { orderId: order.id, storeId: order.storeId });
    }
    // Notifier leg: durable inbox → channels → ws mirrors, best-effort.
    try {
      await deps.notifier({
        userId: order.buyerId,
        type: 'ORDER_STATUS',
        title: `Order ${order.status}`,
        body: `Status ${fromStatus} → ${order.status}`,
        data: { orderId: order.id, from: fromStatus, to: order.status },
        deliverData: { orderId: order.id },
        event: 'order.status',
        wsData: { orderId: order.id, from: fromStatus, to: order.status },
        opsData: { orderId: order.id, from: fromStatus, to: order.status },
      });
    } catch (err) {
      deps.logger.warn({ err, orderId: order.id }, 'Order status notification failed');
    }
    // Compliance leg: welfare fee accrual per delivered ride (Karnataka act).
    // Idempotent per orderId — a duplicate DELIVERED event cannot double-accrue.
    if (order.status === 'DELIVERED') {
      deps.incCounter('orders_delivered_total', {});
      try {
        const full = await deps.prisma.dispatchAssignment.findUnique({
          where: { orderId: order.id },
        });
        const riderId = full?.riderId;
        if (riderId) {
          const loc = await deps.getRiderLocation(riderId);
          const state = await deps.getStoreState(order.storeId);
          await deps.accrueDelivery({
            orderId: order.id,
            riderId,
            state,
            vehicleType: loc?.vehicleType,
          });
          deps.incCounter('welfare_accruals_total', { state });
        }
      } catch (err) {
        deps.logger.warn({ err, orderId: order.id }, 'Compliance accrual failed');
      }
    }
    // Outbound partner webhooks: signed POST via the durable outbox — the
    // worker retries with exponential backoff and auto-disables after 5
    // consecutive failures. Best-effort — never blocks the transition.
    try {
      const webhooks = await deps.prisma.partnerWebhook.findMany({
        where: { storeId: order.storeId, enabled: true },
      });
      const payload = {
        event: 'order.status.changed',
        orderId: order.id,
        storeId: order.storeId,
        from: fromStatus,
        to: order.status,
        timestamp: (deps.now ?? (() => new Date()))().toISOString(),
      };
      for (const wh of webhooks) {
        void deps.enqueueWebhookDelivery(wh, payload).catch((err) => {
          deps.logger.warn({ err, webhookId: wh.id }, 'Webhook enqueue failed');
        });
      }
    } catch (err) {
      deps.logger.warn({ err, orderId: order.id }, 'Partner webhook dispatch failed');
    }
  };
}
