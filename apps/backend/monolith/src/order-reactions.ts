/**
 * Order status-change side effects, extracted from the monolith composition
 * root so each leg (analytics, notifier fan-out, welfare-fee compliance
 * accrual, dark-store-webhook outbox) is independently unit-testable.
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
    /** FCM priority for push ('high' = immediate wake). */
    priority?: 'high';
    event: string;
    wsData?: Record<string, unknown>;
    opsData?: Record<string, unknown>;
    inbox?: boolean;
  }): Promise<unknown | null>;
  analytics(event: string, data: unknown): void;
  prisma: {
    store: {
      findUnique(args: { where: { id: string } }): Promise<{ partnerId: string | null } | null>;
    };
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
  /**
   * Dispatch seam — fires when the order is PACKED. Late-bound: the monolith
   * sets `readyOffer.run` after the dispatch deps are assembled. A thrown offer
   * is caught inside the reaction and never rolls back the status write.
   */
  offerOnReady?: (orderId: string) => Promise<unknown>;
  /**
   * ETERNAL_SPLIT fork: true when the store is a restaurant (Store.cuisine set).
   * Missing → dark-store copy. Injected at the composition root (order must
   * not import catalog).
   */
  isMenuStore?: (storeId: string) => Promise<boolean>;
  /** Revoke short-lived rider-to-customer masked-call sessions when delivery ends. */
  onDeliveryEnded?: (orderId: string) => Promise<void>;
}

/**
 * Buyer-facing push copy per status, forked by mode. Returns null when the
 * status has no buyer-facing message (socket-only — buyer app polls timeline).
 * Dark store = Blinkit shape (auto-accept, no kitchen language).
 * Menu store = Zomato shape (restaurant accept, kitchen prep).
 */
function buyerCopy(status: string, menu: boolean): { title: string; body: string } | null {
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

export function createOrderStatusReaction(deps: OrderReactionDeps) {
  const countedFailures = new Set<string>();
  return async (
    order: { id: string; buyerId: string; storeId: string; status: string },
    fromStatus: string,
  ): Promise<void> => {
    // The set exists only to stop park/deny re-fires double-counting metrics;
    // cap it so a long-lived server doesn't grow unbounded. A cleared set can
    // re-count one parked legacy order — an acceptable metric blip.
    if (countedFailures.size >= 20000) countedFailures.clear();
    // A park/deny fires with fromStatus === order.status — not a transition. It
    // exists so open boards refresh: buyer copy and partner effects must not
    // re-run, the ops mirror must.
    const sameStatus = fromStatus === order.status;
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
      const copy = sameStatus ? null : buyerCopy(order.status, menu);
      await deps.notifier({
        userId: order.buyerId,
        type: 'ORDER_STATUS',
        title: copy?.title ?? '',
        body: copy?.body ?? '',
        data: { orderId: order.id, from: fromStatus, to: order.status },
        deliverData: { orderId: order.id },
        event: 'order.status',
        wsData: { orderId: order.id, from: fromStatus, to: order.status },
        opsData: { orderId: order.id, storeId: order.storeId, from: fromStatus, to: order.status },
        inbox: copy != null,
      });
    } catch (err) {
      deps.logger.warn({ err, orderId: order.id }, 'Order status notification failed');
    }
    // Parks/denies stop here: no rider re-offer PACKED would trigger, no
    // accrual, no partner no-op "status.changed" webhook.
    if (sameStatus) return;
    if (['DELIVERED', 'RETURNED', 'CANCELLED'].includes(order.status) && deps.onDeliveryEnded) {
      try {
        await deps.onDeliveryEnded(order.id);
      } catch {
        deps.logger.warn({ orderId: order.id }, 'Masked customer-call revocation failed after delivery end');
      }
    }
    // Store leg: a fresh paid order alerts the kitchen owner's registered
    // devices (menu stores only — dark stores auto-accept, no partner action).
    // Transition CAS guarantees one fire per order; replayed events carry the
    // same orderId so clients dedupe. Best-effort, never blocks other legs.
    if (fromStatus === 'PENDING_PAYMENT' && order.status === 'PAYMENT_CONFIRMED') {
      try {
        const menu = deps.isMenuStore ? await deps.isMenuStore(order.storeId).catch(() => false) : false;
        if (menu) {
          const st = await deps.prisma.store.findUnique({ where: { id: order.storeId } });
          if (st?.partnerId) {
            await deps.notifier({
              userId: st.partnerId,
              type: 'ORDER_STATUS',
              title: 'New order',
              body: `Order ${order.id.slice(0, 8)} is waiting for acceptance`,
              data: { orderId: order.id },
              deliverData: { orderId: order.id },
              priority: 'high',
              event: 'order.status',
              wsData: { orderId: order.id, from: fromStatus, to: order.status },
            });
          }
        }
      } catch (err) {
        deps.logger.warn({ err, orderId: order.id }, 'Store new-order notification failed');
      }
    }
    // Dispatch leg: PACKED = bag or food is ready → offer riders. Both modes.
    // Blinkit/Zomato skip the operator button. A thrown offer is logged and
    // never rolls back the status write.
    if (order.status === 'PACKED' && deps.offerOnReady) {
      try {
        await deps.offerOnReady(order.id);
      } catch (err) {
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
