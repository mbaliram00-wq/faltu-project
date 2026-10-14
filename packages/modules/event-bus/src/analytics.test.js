import { describe, it, expect, vi } from 'vitest';
import { createAnalyticsEmitter, createBusProducer, ANALYTICS_TOPIC, BUS_TOPIC } from './index.js';
describe('analytics emitter (analytics leg)', () => {
    it('publishes on the analytics topic, not the events topic', async () => {
        const publish = vi.fn(async (_topic, _value) => { });
        const producer = { publish, close: vi.fn() };
        const analytics = createAnalyticsEmitter(producer);
        await analytics.emit('order:placed', { orderId: 'o1', storeId: 's1' });
        expect(publish).toHaveBeenCalledWith(ANALYTICS_TOPIC, {
            event: 'order:placed',
            data: { orderId: 'o1', storeId: 's1' },
        });
        expect(publish.mock.calls[0][0]).not.toBe(BUS_TOPIC);
    });
    it('MUST NOT throw on producer failure (hot path contract)', async () => {
        const p = createBusProducer(['localhost:19092'], 'test', {
            producer: {
                async send() {
                    throw new Error('broker down');
                },
                async disconnect() { },
            },
        });
        const analytics = createAnalyticsEmitter(p);
        await expect(analytics.emit('order:delivered', {})).resolves.toBeUndefined();
        await p.close();
    });
});
//# sourceMappingURL=analytics.test.js.map