/**
 * Buyer-facing push copy per status, forked by mode. Returns null when the
 * status has no buyer-facing message (socket-only — buyer app polls timeline).
 * Dark store = Blinkit shape (auto-accept, no kitchen language).
 * Menu store = Zomato shape (restaurant accept, kitchen prep).
 */
function buyerCopy(status, menu) {
    if (status === 'PAYMENT_CONFIRMED') {
        return menu
            ? { title: 'Waiting for the restaurant', body: 'Waiting for the restaurant' }
            : { title: 'Order placed', body: 'Order placed' };
    }
    if (status === 'STORE_ACCEPTED') {
        return menu
            ? { title: 'Restaurant accepted', body: 'Restaurant accepted' }
            : null; // dark store auto-accepts — buyer already got "Order placed"
    }
    if (status === 'PICKING') {
        return menu
            ? { title: 'Preparing your order', body: 'Preparing your order' }
            : { title: 'Picking your items', body: 'Picking your items' };
    }
    if (status === 'PACKED') {
        return menu
            ? { title: 'Food is ready', body: 'Food is ready' }
            : { title: 'Packed', body: 'Packed' };
    }
    if (status === 'ASSIGNED') {
        return { title: 'Rider assigned', body: 'Rider assigned' };
    }
    if (status === 'PICKED_UP' || status === 'IN_TRANSIT') {
        return { title: 'On the way', body: 'On the way' };
    }
    if (status === 'DELIVERED') {
        return { title: 'Delivered', body: 'Delivered' };
    }
    if (status === 'FAILED_DELIVERY') {
        return { title: 'Delivery failed', body: 'Delivery failed' };
    }
    if (status === 'RE_ATTEMPT') {
        return { title: 'Trying again', body: 'Trying again' };
    }
    if (status === 'CANCELLED') {
        return { title: 'Cancelled', body: 'Cancelled' };
    }
    if (status === 'REFUNDED') {
        return { title: 'Refund started', body: 'Refund started' };
    }
    return null;
}
export function createOrderStatusReaction(deps) {
    const countedFailures = new Set();
    return async (order, fromStatus) => {
        if (fromStatus === 'PENDING_PAYMENT' && order.status === 'PAYMENT_CONFIRMED') {
            deps.analytics('order:placed', { orderId: order.id, storeId: order.storeId });
        }
        if (order.status === 'DELIVERED') {
            deps.analytics('order:delivered', { orderId: order.id, storeId: order.storeId });
        }
        if (order.status === 'FAILED_DELIVERY' && !countedFailures.has(order.id)) {
            countedFailures.add(order.id);
            deps.incCounter('orders_failed_delivery_total', {});
        }
        if (order.status === 'RE_ATTEMPT' && !countedFailures.has(order.id)) {
            countedFailures.add(order.id);
            deps.incCounter('orders_reattempt_total', {});
        }
        // Notifier leg: durable inbox → channels → ws mirrors, best-effort.
        // Always fires (socket-only when copy is null). inbox=false skips the
        // durable record + push channels but still broadcasts user + ops sockets.
        try {
            const menu = deps.isMenuStore ? await deps.isMenuStore(order.storeId).catch(() => false) : false;
            const copy = buyerCopy(order.status, menu);
            await deps.notifier({
                userId: order.buyerId,
                type: 'ORDER_STATUS',
                title: copy?.title ?? '',
                body: copy?.body ?? '',
                data: { orderId: order.id, from: fromStatus, to: order.status },
                deliverData: { orderId: order.id },
                event: 'order.status',
                wsData: { orderId: order.id, from: fromStatus, to: order.status },
                opsData: { orderId: order.id, from: fromStatus, to: order.status },
                inbox: copy != null,
            });
        }
        catch (err) {
            deps.logger.warn({ err, orderId: order.id }, 'Order status notification failed');
        }
        // Dispatch leg: PACKED = bag or food is ready → offer riders. Both modes.
        // Blinkit/Zomato skip the operator button. A thrown offer is logged and
        // never rolls back the status write.
        if (order.status === 'PACKED' && deps.offerOnReady) {
            try {
                await deps.offerOnReady(order.id);
            }
            catch (err) {
                deps.logger.warn({ err, orderId: order.id }, 'Ready offer failed');
            }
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