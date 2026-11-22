import { describe, expect, it, vi } from 'vitest';
import { createOrderStatusReaction, type OrderReactionDeps } from './order-reactions.js';

const DELIVERED = { id: 'o1', buyerId: 'u1', storeId: 's1', status: 'DELIVERED' };

function makeDeps(over: Partial<OrderReactionDeps> = {}) {
  const deps = {
    notifier: vi.fn().mockResolvedValue(null),
    analytics: vi.fn(),
    prisma: {
      store: { findUnique: vi.fn().mockResolvedValue({ partnerId: 'p1' }) },
      dispatchAssignment: { findUnique: vi.fn().mockResolvedValue({ riderId: 'r1' }) },
      partnerWebhook: {
        findMany: vi.fn().mockResolvedValue([
          { id: 'w1', storeId: 's1' },
          { id: 'w2', storeId: 's1' },
        ]),
      },
    },
    getRiderLocation: vi.fn().mockResolvedValue({ vehicleType: 'auto rickshaw' }),
    getStoreState: vi.fn().mockResolvedValue('Karnataka'),
    accrueDelivery: vi.fn().mockResolvedValue(null),
    enqueueWebhookDelivery: vi.fn().mockResolvedValue(null),
    incCounter: vi.fn(),
    logger: { warn: vi.fn() },
    now: () => new Date('2026-08-01T00:00:00.000Z'),
    offerOnReady: vi.fn().mockResolvedValue(null),
  };
  return Object.assign(deps, over) as typeof deps;
}

describe('createOrderStatusReaction', () => {
  it('fires order:placed analytics only on the PENDING_PAYMENT→PAYMENT_CONFIRMED pair', async () => {
    const deps = makeDeps();
    const react = createOrderStatusReaction(deps);

    await react({ id: 'o1', buyerId: 'u1', storeId: 's1', status: 'PAYMENT_CONFIRMED' }, 'PENDING_PAYMENT');
    expect(deps.analytics).toHaveBeenCalledTimes(1);
    expect(deps.analytics).toHaveBeenCalledWith('order:placed', { orderId: 'o1', storeId: 's1' });

    deps.analytics.mockClear();
    await react({ id: 'o2', buyerId: 'u1', storeId: 's1', status: 'PAYMENT_CONFIRMED' }, 'CREATED');
    await react({ id: 'o3', buyerId: 'u1', storeId: 's1', status: 'CONFIRMED' }, 'PENDING_PAYMENT');
    expect(deps.analytics).not.toHaveBeenCalled();
  });

  it('revokes masked customer-call sessions when a delivery reaches a terminal operational outcome', async () => {
    const onDeliveryEnded = vi.fn().mockResolvedValue(undefined);
    const deps = makeDeps({ onDeliveryEnded });
    const react = createOrderStatusReaction(deps);

    await react(DELIVERED, 'IN_TRANSIT');
    await react({ ...DELIVERED, status: 'RETURNED' }, 'FAILED_DELIVERY');
    await react({ ...DELIVERED, status: 'CANCELLED' }, 'ASSIGNED');

    expect(onDeliveryEnded).toHaveBeenCalledTimes(3);
    expect(onDeliveryEnded).toHaveBeenNthCalledWith(1, 'o1');
  });

  it('does not revoke masked customer-call sessions while the rider is still retrying delivery', async () => {
    const onDeliveryEnded = vi.fn().mockResolvedValue(undefined);
    const react = createOrderStatusReaction(makeDeps({ onDeliveryEnded }));

    await react({ ...DELIVERED, status: 'FAILED_DELIVERY' }, 'IN_TRANSIT');
    await react({ ...DELIVERED, status: 'RE_ATTEMPT' }, 'FAILED_DELIVERY');
    await react({ ...DELIVERED, status: 'IN_TRANSIT' }, 'RE_ATTEMPT');

    expect(onDeliveryEnded).not.toHaveBeenCalled();
  });

  it('fires order:delivered analytics when status is DELIVERED only', async () => {
    const deps = makeDeps();
    const react = createOrderStatusReaction(deps);

    await react(DELIVERED, 'OUT_FOR_DELIVERY');
    expect(deps.analytics).toHaveBeenCalledWith('order:delivered', { orderId: 'o1', storeId: 's1' });

    deps.analytics.mockClear();
    await react({ ...DELIVERED, status: 'OUT_FOR_DELIVERY' }, 'PACKED');
    expect(deps.analytics).not.toHaveBeenCalled();
  });

  it('happy DELIVERED with rider: accrues with resolved state/vehicle and counts both counters in order', async () => {
    const deps = makeDeps();
    const react = createOrderStatusReaction(deps);

    await react(DELIVERED, 'OUT_FOR_DELIVERY');

    expect(deps.prisma.dispatchAssignment.findUnique).toHaveBeenCalledWith({ where: { orderId: 'o1' } });
    expect(deps.getRiderLocation).toHaveBeenCalledWith('r1');
    expect(deps.getStoreState).toHaveBeenCalledWith('s1');
    expect(deps.accrueDelivery).toHaveBeenCalledWith({
      orderId: 'o1',
      riderId: 'r1',
      state: 'Karnataka',
      vehicleType: 'auto rickshaw',
    });

    const deliveredAt = deps.incCounter.mock.invocationCallOrder[
      deps.incCounter.mock.calls.findIndex((c) => c[0] === 'orders_delivered_total')
    ]!;
    const welfareAt = deps.incCounter.mock.invocationCallOrder[
      deps.incCounter.mock.calls.findIndex((c) => c[0] === 'welfare_accruals_total')
    ]!;
    const accrualAt = deps.accrueDelivery.mock.invocationCallOrder[0]!;
    expect(deliveredAt).toBeLessThan(accrualAt); // counted before the accrual attempt
    expect(welfareAt).toBeGreaterThan(accrualAt);
    expect(deps.incCounter).toHaveBeenCalledWith('welfare_accruals_total', { state: 'Karnataka' });
  });

  it('notification rejection still runs compliance + webhooks (leg isolation)', async () => {
    const deps = makeDeps({
      notifier: vi.fn().mockRejectedValue(new Error('fanout down')),
    });
    const react = createOrderStatusReaction(deps);

    await react(DELIVERED, 'OUT_FOR_DELIVERY');

    expect(deps.logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.anything(), orderId: 'o1' }),
      'Order status notification failed',
    );
    expect(deps.accrueDelivery).toHaveBeenCalledTimes(1);
    expect(deps.enqueueWebhookDelivery).toHaveBeenCalledTimes(2);
  });

  it('accrual rejection does not block webhook dispatch', async () => {
    const deps = makeDeps({
      accrueDelivery: vi.fn().mockRejectedValue(new Error('compliance db down')),
    });
    const react = createOrderStatusReaction(deps);

    await react(DELIVERED, 'OUT_FOR_DELIVERY');

    expect(deps.logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.anything(), orderId: 'o1' }),
      'Compliance accrual failed',
    );
    expect(deps.enqueueWebhookDelivery).toHaveBeenCalledTimes(2);
    expect(deps.enqueueWebhookDelivery.mock.calls[0]![1]).toMatchObject({ to: 'DELIVERED' });
  });

  it('webhook payload shape + enabled-only selection', async () => {
    const deps = makeDeps();
    const react = createOrderStatusReaction(deps);

    await react(DELIVERED, 'OUT_FOR_DELIVERY');

    expect(deps.prisma.partnerWebhook.findMany).toHaveBeenCalledWith({
      where: { storeId: 's1', enabled: true },
    });
    const payload = {
      event: 'order.status.changed',
      orderId: 'o1',
      storeId: 's1',
      from: 'OUT_FOR_DELIVERY',
      to: 'DELIVERED',
      timestamp: '2026-08-01T00:00:00.000Z',
    };
    expect(deps.enqueueWebhookDelivery).toHaveBeenCalledWith({ id: 'w1', storeId: 's1' }, payload);
    expect(deps.enqueueWebhookDelivery).toHaveBeenCalledWith({ id: 'w2', storeId: 's1' }, payload);
  });

  it('no rider found → accrueDelivery not called, webhooks still dispatched', async () => {
    const deps = makeDeps();
    deps.prisma.dispatchAssignment.findUnique.mockResolvedValue(null);
    const react = createOrderStatusReaction(deps);

    await react(DELIVERED, 'OUT_FOR_DELIVERY');

    expect(deps.getRiderLocation).not.toHaveBeenCalled();
    expect(deps.getStoreState).not.toHaveBeenCalled();
    expect(deps.accrueDelivery).not.toHaveBeenCalled();
    expect(deps.incCounter).not.toHaveBeenCalledWith('welfare_accruals_total', expect.anything());
    expect(deps.enqueueWebhookDelivery).toHaveBeenCalledTimes(2);
  });

  it('non-DELIVERED transition skips compliance leg but still notifies + dispatches webhooks', async () => {
    const deps = makeDeps();
    await createOrderStatusReaction(deps)(
      { id: 'o2', buyerId: 'u1', storeId: 's1', status: 'PICKING' },
      'STORE_ACCEPTED',
    );
    expect(deps.prisma.dispatchAssignment.findUnique).not.toHaveBeenCalled();
    expect(deps.accrueDelivery).not.toHaveBeenCalled();
    expect(deps.enqueueWebhookDelivery).toHaveBeenCalledTimes(2);
    expect(deps.notifier).toHaveBeenCalledTimes(1);
    expect(deps.notifier).toHaveBeenCalledWith(
      expect.objectContaining({ inbox: true, title: 'Picking your items', body: 'Picking your items' }),
    );
  });

  it('same-status fire (parked/denied buyer cancel) mirrors ops sockets only', async () => {
    const deps = makeDeps();
    await createOrderStatusReaction(deps)(
      { id: 'o4', buyerId: 'u1', storeId: 's1', status: 'PACKED' },
      'PACKED',
    );
    expect(deps.notifier).toHaveBeenCalledTimes(1);
    expect(deps.notifier).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'order.status',
        inbox: false, // no duplicate buyer copy
        opsData: { orderId: 'o4', storeId: 's1', from: 'PACKED', to: 'PACKED' },
      }),
    );
    expect(deps.offerOnReady).not.toHaveBeenCalled(); // no rider re-offer
    expect(deps.enqueueWebhookDelivery).not.toHaveBeenCalled(); // no no-op status.changed
  });

  it('dark STORE_ACCEPTED is socket-only (inbox: false) — auto-accept, no buyer push', async () => {
    const deps = makeDeps({ isMenuStore: vi.fn().mockResolvedValue(false) });
    await createOrderStatusReaction(deps)(
      { id: 'o3', buyerId: 'u1', storeId: 's1', status: 'STORE_ACCEPTED' },
      'PAYMENT_CONFIRMED',
    );
    expect(deps.notifier).toHaveBeenCalledTimes(1);
    expect(deps.notifier).toHaveBeenCalledWith(
      expect.objectContaining({ inbox: false, title: '', body: '' }),
    );
    expect(deps.enqueueWebhookDelivery).toHaveBeenCalledTimes(2);
  });

  it('menu STORE_ACCEPTED pushes "Restaurant accepted" to buyer', async () => {
    const deps = makeDeps({ isMenuStore: vi.fn().mockResolvedValue(true) });
    await createOrderStatusReaction(deps)(
      { id: 'o4', buyerId: 'u1', storeId: 's1', status: 'STORE_ACCEPTED' },
      'PAYMENT_CONFIRMED',
    );
    expect(deps.notifier).toHaveBeenCalledTimes(1);
    expect(deps.notifier).toHaveBeenCalledWith(
      expect.objectContaining({ inbox: true, title: 'Restaurant accepted', body: 'Restaurant accepted' }),
    );
  });

  it('menu PICKING pushes "Preparing your order"', async () => {
    const deps = makeDeps({ isMenuStore: vi.fn().mockResolvedValue(true) });
    await createOrderStatusReaction(deps)(
      { id: 'o5', buyerId: 'u1', storeId: 's1', status: 'PICKING' },
      'STORE_ACCEPTED',
    );
    expect(deps.notifier).toHaveBeenCalledWith(
      expect.objectContaining({ inbox: true, title: 'Preparing your order', body: 'Preparing your order' }),
    );
  });

  it('dark PICKING pushes "Picking your items"', async () => {
    const deps = makeDeps({ isMenuStore: vi.fn().mockResolvedValue(false) });
    await createOrderStatusReaction(deps)(
      { id: 'o6', buyerId: 'u1', storeId: 's1', status: 'PICKING' },
      'STORE_ACCEPTED',
    );
    expect(deps.notifier).toHaveBeenCalledWith(
      expect.objectContaining({ inbox: true, title: 'Picking your items', body: 'Picking your items' }),
    );
  });

  it('isMenuStore rejection falls back to dark-store copy', async () => {
    const deps = makeDeps({
      isMenuStore: vi.fn().mockRejectedValue(new Error('catalog down')),
    });
    await createOrderStatusReaction(deps)(
      { id: 'o7', buyerId: 'u1', storeId: 's1', status: 'PICKING' },
      'STORE_ACCEPTED',
    );
    expect(deps.notifier).toHaveBeenCalledWith(
      expect.objectContaining({ inbox: true, title: 'Picking your items', body: 'Picking your items' }),
    );
  });

  it('IN_TRANSIT pushes "On the way" in both modes', async () => {
    const deps = makeDeps({ isMenuStore: vi.fn().mockResolvedValue(true) });
    await createOrderStatusReaction(deps)(
      { id: 'o8', buyerId: 'u1', storeId: 's1', status: 'IN_TRANSIT' },
      'PICKED_UP',
    );
    expect(deps.notifier).toHaveBeenCalledWith(
      expect.objectContaining({ inbox: true, title: 'On the way', body: 'On the way' }),
    );
  });

  it('FAILED_DELIVERY increments counter and notifies buyer', async () => {
    const deps = makeDeps();
    await createOrderStatusReaction(deps)(
      { id: 'o9', buyerId: 'u1', storeId: 's1', status: 'FAILED_DELIVERY' },
      'IN_TRANSIT',
    );
    expect(deps.incCounter).toHaveBeenCalledWith('orders_failed_delivery_total', {});
    expect(deps.notifier).toHaveBeenCalledWith(
      expect.objectContaining({ inbox: true, title: 'Delivery failed', body: 'Delivery failed' }),
    );
  });

  it('RE_ATTEMPT increments counter and notifies buyer', async () => {
    const deps = makeDeps();
    await createOrderStatusReaction(deps)(
      { id: 'o10', buyerId: 'u1', storeId: 's1', status: 'RE_ATTEMPT' },
      'FAILED_DELIVERY',
    );
    expect(deps.incCounter).toHaveBeenCalledWith('orders_reattempt_total', {});
    expect(deps.notifier).toHaveBeenCalledWith(
      expect.objectContaining({ inbox: true, title: 'Trying again', body: 'Trying again' }),
    );
  });

  it('per-webhook enqueue rejection logs and does not break the loop', async () => {
    const deps = makeDeps();
    deps.enqueueWebhookDelivery
      .mockRejectedValueOnce(new Error('outbox down'))
      .mockResolvedValueOnce(null);
    await createOrderStatusReaction(deps)(DELIVERED, 'IN_TRANSIT');
    expect(deps.logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ webhookId: 'w1', err: expect.any(Error) }),
      'Webhook enqueue failed',
    );
    expect(deps.enqueueWebhookDelivery).toHaveBeenCalledTimes(2); // loop survived
  });

  it('fires offerOnReady on PACKED transition', async () => {
    const deps = makeDeps();
    const react = createOrderStatusReaction(deps);
    await react({ ...DELIVERED, status: 'PACKED' }, 'PICKING');
    expect(deps.offerOnReady).toHaveBeenCalledTimes(1);
    expect(deps.offerOnReady).toHaveBeenCalledWith('o1');
    expect(deps.notifier).toHaveBeenCalledWith(
      expect.objectContaining({ inbox: true, title: 'Packed', body: 'Packed' }),
    );
  });

  it('does not fire offerOnReady on PICKING transition', async () => {
    const deps = makeDeps();
    const react = createOrderStatusReaction(deps);
    await react({ ...DELIVERED, status: 'PICKING' }, 'STORE_ACCEPTED');
    expect(deps.offerOnReady).not.toHaveBeenCalled();
  });

  it('offerOnReady rejection logs and does not block webhooks', async () => {
    const deps = makeDeps({
      offerOnReady: vi.fn().mockRejectedValue(new Error('dispatch down')),
    });
    const react = createOrderStatusReaction(deps);
    await react({ ...DELIVERED, status: 'PACKED' }, 'PICKING');
    expect(deps.logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error), orderId: 'o1' }),
      'Ready offer failed',
    );
    expect(deps.enqueueWebhookDelivery).toHaveBeenCalledTimes(2);
  });

  const PAID = { id: 'o20', buyerId: 'u1', storeId: 's1', status: 'PAYMENT_CONFIRMED' };

  const storeCalls = (deps: ReturnType<typeof makeDeps>) =>
    deps.notifier.mock.calls.filter((c) => c[0].userId === 'p1');

  it('fresh paid order on a menu store alerts the owner with high-priority push', async () => {
    const deps = makeDeps({ isMenuStore: vi.fn().mockResolvedValue(true) });
    await createOrderStatusReaction(deps)(PAID, 'PENDING_PAYMENT');

    expect(deps.prisma.store.findUnique).toHaveBeenCalledWith({ where: { id: 's1' } });
    expect(storeCalls(deps)).toHaveLength(1);
    expect(deps.notifier).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'p1',
        type: 'ORDER_STATUS',
        title: 'New order',
        priority: 'high',
        data: { orderId: 'o20' },
        deliverData: { orderId: 'o20' },
      }),
    );
    // Ops mirror already carries the buyer leg — the store leg must not duplicate it.
    expect(storeCalls(deps)[0]![0].opsData).toBeUndefined();
  });

  it('dark store auto-accepts — no store alert, no store lookup', async () => {
    const deps = makeDeps({ isMenuStore: vi.fn().mockResolvedValue(false) });
    await createOrderStatusReaction(deps)(PAID, 'PENDING_PAYMENT');
    expect(storeCalls(deps)).toHaveLength(0);
    expect(deps.prisma.store.findUnique).not.toHaveBeenCalled();
  });

  it('store leg fires only on the PENDING_PAYMENT→PAYMENT_CONFIRMED pair', async () => {
    const deps = makeDeps({ isMenuStore: vi.fn().mockResolvedValue(true) });
    const react = createOrderStatusReaction(deps);
    await react({ ...PAID, status: 'STORE_ACCEPTED' }, 'PAYMENT_CONFIRMED');
    await react({ ...PAID, status: 'PAYMENT_CONFIRMED' }, 'CREATED');
    expect(storeCalls(deps)).toHaveLength(0);
  });

  it('each pending paid order alerts once (multiple pending orders)', async () => {
    const deps = makeDeps({ isMenuStore: vi.fn().mockResolvedValue(true) });
    const react = createOrderStatusReaction(deps);
    await react(PAID, 'PENDING_PAYMENT');
    await react({ ...PAID, id: 'o21' }, 'PENDING_PAYMENT');
    expect(storeCalls(deps).map((c) => c[0].data)).toEqual([
      { orderId: 'o20' },
      { orderId: 'o21' },
    ]);
  });

  it('store lookup failure is isolated — buyer leg and webhooks still run', async () => {
    const deps = makeDeps({ isMenuStore: vi.fn().mockResolvedValue(true) });
    deps.prisma.store.findUnique.mockRejectedValue(new Error('db down'));
    await createOrderStatusReaction(deps)(PAID, 'PENDING_PAYMENT');
    expect(deps.logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error), orderId: 'o20' }),
      'Store new-order notification failed',
    );
    expect(deps.notifier).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1' }));
    expect(deps.enqueueWebhookDelivery).toHaveBeenCalledTimes(2);
  });

  it('store without partnerId gets no alert and no warning', async () => {
    const deps = makeDeps({ isMenuStore: vi.fn().mockResolvedValue(true) });
    deps.prisma.store.findUnique.mockResolvedValue(null);
    await createOrderStatusReaction(deps)(PAID, 'PENDING_PAYMENT');
    expect(storeCalls(deps)).toHaveLength(0);
    expect(deps.logger.warn).not.toHaveBeenCalledWith(
      expect.objectContaining({ orderId: 'o20' }),
      'Store new-order notification failed',
    );
  });
});
