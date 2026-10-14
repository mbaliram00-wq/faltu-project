export function createOrderStatusReaction(deps) {
    return async (order, fromStatus) => {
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
        }
        catch (err) {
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
            }
            catch (err) {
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
        }
        catch (err) {
            deps.logger.warn({ err, orderId: order.id }, 'Partner webhook dispatch failed');
        }
    };
}
//# sourceMappingURL=order-reactions.js.map