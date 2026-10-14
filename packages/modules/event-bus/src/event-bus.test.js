import { describe, it, expect, vi } from 'vitest';
import { createBusProducer, createBusConsumer, encodeBusValue, decodeBusValue, BUS_TOPIC } from './index.js';
const memProducer = (log) => ({
    producer: {
        async send(input) {
            log.push(`${input.topic}:${input.messages.map((m) => m.value).join('|')}`);
        },
        async disconnect() { },
    },
});
const memConsumer = (handle) => ({
    consumer: {
        connect: vi.fn(async () => { }),
        disconnect: vi.fn(async () => { }),
        subscribe: vi.fn(async () => { }),
        run: vi.fn(async (input) => {
            // deliver two canned events: valid + malformed
            await input.eachMessage({ message: { value: Buffer.from(encodeBusValue({ channel: 'user:1', event: 'x' })) } });
            await input.eachMessage({ message: { value: Buffer.from('not-json{') } });
        }),
    },
});
describe('bus encoding', () => {
    it('round-trips values', () => {
        expect(decodeBusValue(Buffer.from(encodeBusValue({ a: 1 })))).toEqual({ a: 1 });
    });
    it('returns null on malformed payloads', () => {
        expect(decodeBusValue(Buffer.from('garbage'))).toBeNull();
        expect(decodeBusValue(null)).toBeNull();
    });
});
describe('createBusProducer', () => {
    it('publishes encoded JSON to topic', async () => {
        const log = [];
        const p = createBusProducer(['localhost:19092'], 'test', memProducer(log));
        await p.publish(BUS_TOPIC, { channel: 'user:1', event: 'order.status' });
        expect(log).toEqual([`${BUS_TOPIC}:${JSON.stringify({ channel: 'user:1', event: 'order.status' })}`]);
        await p.close();
    });
    it('swallows producer failures — bus is best-effort', async () => {
        const p = createBusProducer(['localhost:19092'], 'test', {
            producer: {
                async send() {
                    throw new Error('broker down');
                },
                async disconnect() { },
            },
        });
        await expect(p.publish(BUS_TOPIC, { x: 1 })).resolves.toBeUndefined();
        await p.close();
    });
    it('no-op after close', async () => {
        const log = [];
        const p = createBusProducer(['localhost:19092'], 'test', memProducer(log));
        await p.close();
        await p.publish(BUS_TOPIC, { x: 1 });
        expect(log).toEqual([]);
    });
});
describe('createBusConsumer', () => {
    it('routes decoded payloads, skipping malformed ones', async () => {
        const got = [];
        const c = createBusConsumer(['localhost:19092'], 'g1', BUS_TOPIC, (v) => got.push(v), memConsumer(() => { }));
        await new Promise((r) => setTimeout(r, 10));
        expect(got).toContainEqual({ channel: 'user:1', event: 'x' });
        expect(got).not.toContain(null);
        await c.close();
    });
    it('close disconnects', async () => {
        const deps = memConsumer(() => { });
        const c = createBusConsumer(['localhost:19092'], 'g1', BUS_TOPIC, () => { }, deps);
        await new Promise((r) => setTimeout(r, 10));
        await c.close();
        expect(deps.consumer.disconnect).toHaveBeenCalled();
    });
});
//# sourceMappingURL=event-bus.test.js.map