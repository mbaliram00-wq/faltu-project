import { describe, expect, it, vi } from 'vitest';
import { createOrderStatusReaction } from './order-reactions.js';
const DELIVERED = { id: 'o1', buyerId: 'u1', storeId: 's1', status: 'DELIVERED' };
function makeDeps(over = {}) {
    const deps = {
        notifier: vi.fn().mockResolvedValue(null),
        analytics: vi.fn(),
        prisma: {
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
    };
    return Object.assign(deps, over);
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
        const deliveredAt = deps.incCounter.mock.invocationCallOrder[deps.incCounter.mock.calls.findIndex((c) => c[0] === 'orders_delivered_total')];
        const welfareAt = deps.incCounter.mock.invocationCallOrder[deps.incCounter.mock.calls.findIndex((c) => c[0] === 'welfare_accruals_total')];
        const accrualAt = deps.accrueDelivery.mock.invocationCallOrder[0];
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
        expect(deps.logger.warn).toHaveBeenCalledWith(expect.objectContaining({ err: expect.anything(), orderId: 'o1' }), 'Order status notification failed');
        expect(deps.accrueDelivery).toHaveBeenCalledTimes(1);
        expect(deps.enqueueWebhookDelivery).toHaveBeenCalledTimes(2);
    });
    it('accrual rejection does not block webhook dispatch', async () => {
        const deps = makeDeps({
            accrueDelivery: vi.fn().mockRejectedValue(new Error('compliance db down')),
        });
        const react = createOrderStatusReaction(deps);
        await react(DELIVERED, 'OUT_FOR_DELIVERY');
        expect(deps.logger.warn).toHaveBeenCalledWith(expect.objectContaining({ err: expect.anything(), orderId: 'o1' }), 'Compliance accrual failed');
        expect(deps.enqueueWebhookDelivery).toHaveBeenCalledTimes(2);
        expect(deps.enqueueWebhookDelivery.mock.calls[0][1]).toMatchObject({ to: 'DELIVERED' });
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
        await createOrderStatusReaction(deps)({ id: 'o2', buyerId: 'u1', storeId: 's1', status: 'PICKING' }, 'STORE_ACCEPTED');
        expect(deps.prisma.dispatchAssignment.findUnique).not.toHaveBeenCalled();
        expect(deps.accrueDelivery).not.toHaveBeenCalled();
        expect(deps.enqueueWebhookDelivery).toHaveBeenCalledTimes(2);
        expect(deps.notifier).toHaveBeenCalledTimes(1);
    });
    it('per-webhook enqueue rejection logs and does not break the loop', async () => {
        const deps = makeDeps();
        deps.enqueueWebhookDelivery
            .mockRejectedValueOnce(new Error('outbox down'))
            .mockResolvedValueOnce(null);
        await createOrderStatusReaction(deps)(DELIVERED, 'IN_TRANSIT');
        expect(deps.logger.warn).toHaveBeenCalledWith(expect.objectContaining({ webhookId: 'w1', err: expect.any(Error) }), 'Webhook enqueue failed');
        expect(deps.enqueueWebhookDelivery).toHaveBeenCalledTimes(2); // loop survived
    });
});
//# sourceMappingURL=order-reactions.test.js.map