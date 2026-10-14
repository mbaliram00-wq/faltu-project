import { describe, it, expect, vi } from 'vitest';
import { createActivities } from './activities.js';
function deps(over = {}) {
    return {
        reserveStock: vi.fn(async () => true),
        releaseStock: vi.fn(async () => true),
        refundPayment: vi.fn(async () => ({ paymentId: 'pay_1' })),
        payoutSettlement: vi.fn(async () => ({})),
        transitionOrder: vi.fn(async () => ({})),
        notifyBuyer: vi.fn(async () => ({})),
        storeOf: vi.fn(async () => 'store-a'),
        ...over,
    };
}
describe('createActivities — idempotency', () => {
    it('releaseStock runs once per orderId', async () => {
        const seen = new Set();
        const a = createActivities(deps({
            markStep: async (k) => (seen.has(k) ? false : (seen.add(k), true)),
        }));
        const input = { orderId: 'o1', actorId: 'u1', storeId: 'store-a' };
        await a.releaseStock(input);
        const second = await a.releaseStock(input);
        expect(second).toEqual({ released: false });
    });
    it('refundPayment runs once per orderId + kind', async () => {
        const seen = new Set();
        const refundPayment = vi.fn(async () => ({ paymentId: 'pay_1' }));
        const a = createActivities(deps({ refundPayment, markStep: async (k) => (seen.has(k) ? false : (seen.add(k), true)) }));
        const input = { orderId: 'o1', actorId: 'u1', kind: 'cancel', pspRef: 'r1' };
        await a.refundPayment(input);
        await a.refundPayment(input);
        expect(refundPayment).toHaveBeenCalledTimes(1);
    });
    it('transitionOrder skips a re-delivered transition', async () => {
        const seen = new Set();
        const transitionOrder = vi.fn(async () => ({}));
        const a = createActivities(deps({ transitionOrder, markStep: async (k) => (seen.has(k) ? false : (seen.add(k), true)) }));
        const input = { orderId: 'o1', actorId: 'u1', to: 'CANCELLED' };
        await a.transitionOrder(input);
        await a.transitionOrder(input);
        expect(transitionOrder).toHaveBeenCalledTimes(1);
    });
});
describe('createActivities — wiring guards', () => {
    it('throws instead of silently skipping an unwired effect', async () => {
        const a = createActivities({});
        await expect(a.refundPayment({ orderId: 'o1', actorId: 'u1', kind: 'cancel', pspRef: 'r' })).rejects.toThrow(/refundPayment dep not wired/);
        await expect(a.transitionOrder({ orderId: 'o1', actorId: 'u1', to: 'CANCELLED' })).rejects.toThrow(/transitionOrder dep not wired/);
    });
});
//# sourceMappingURL=activities.test.js.map