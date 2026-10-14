/**
 * Event bus (Redpanda integration, roadmap 126): Kafka producer/consumer
 * wrappers over kafkajs. Lazy + best-effort: the bus must never break the
 * hot path — publish failures are swallowed (Redis ws:broadcast remains the
 * reliable path; Kafka is the mirror/projection).
 */
/**
 * Producer-backed BusEvents. Envelope matches bcast(): { event, data } on the
 * shared topic; consumers filter by event name.
 */
export function createBusEmitter(producer) {
    return {
        emit(event, data) {
            return producer.publish(BUS_TOPIC, { event, data });
        },
    };
}
export const BUS_TOPIC = 'faltu.events';
/** Analytics events leg: separate topic so `domain:action` telemetry never
 * crosses the ws mirror or domain-event streams. No consumer yet beyond the
 * monolith analytics monitor — ScyllaDB/warehouse projection is deferred. */
export const ANALYTICS_TOPIC = 'faltu.analytics';
/**
 * Producer-backed BusEvents for analytics telemetry (`domain:action`
 * taxonomy per ANALYTICS_INSTRUMENTATION.md). Same no-throw contract as
 * createBusEmitter — emission must never break the hot path.
 */
export function createAnalyticsEmitter(producer) {
    return {
        emit(event, data) {
            return producer.publish(ANALYTICS_TOPIC, { event, data });
        },
    };
}
export function encodeBusValue(v) {
    return JSON.stringify(v);
}
/** Null on malformed JSON — consumers skip, never crash. */
export function decodeBusValue(buf) {
    if (!buf)
        return null;
    try {
        return JSON.parse(buf.toString());
    }
    catch {
        return null;
    }
}
/** Best-effort Kafka producer. Without injected deps, loads kafkajs lazily. */
export function createBusProducer(brokers, clientId, deps = {}) {
    let producer = deps.producer ?? null;
    let closed = false;
    return {
        async publish(topic, value) {
            if (closed)
                return;
            try {
                if (!producer) {
                    const { Kafka } = await import('kafkajs');
                    const kafka = new Kafka({
                        clientId,
                        brokers,
                        // Bus is a mirror — a dead broker must fail fast, not stall the
                        // hot path with KafkaJS default retry (5 backoff tries ≈ 9s).
                        retry: { retries: 0, initialRetryTime: 100, maxRetryTime: 1000 },
                        connectionTimeout: 1000,
                    });
                    const p = kafka.producer();
                    await p.connect();
                    producer = p;
                }
                await producer.send({ topic, messages: [{ value: encodeBusValue(value) }] });
            }
            catch (err) {
                // bus is best-effort — Redis ws:broadcast is the source of truth
                console.error(`[event-bus] publish to ${topic} failed:`, err);
            }
        },
        async close() {
            closed = true;
            try {
                await producer?.disconnect();
            }
            catch {
                // ignore
            }
        },
    };
}
/** Kafka consumer for the bus topic. onMessage(decoded) per event; best-effort start. */
export function createBusConsumer(brokers, groupId, topic, onMessage, deps = {}) {
    let consumer = deps.consumer ?? null;
    let closed = false;
    const start = async () => {
        if (closed)
            return;
        if (!consumer) {
            const { Kafka } = await import('kafkajs');
            const kafka = new Kafka({ clientId: `${groupId}-consumer`, brokers });
            const c = kafka.consumer({ groupId });
            await c.connect();
            consumer = c;
        }
        await consumer.subscribe({ topic, fromBeginning: false });
        try {
            await consumer.run({
                eachMessage: async ({ message }) => {
                    const value = decodeBusValue(message.value);
                    if (value !== null)
                        onMessage(value);
                },
            });
        }
        catch (err) {
            console.error(`[event-bus] consumer ${groupId} run() failed:`, err);
        }
    };
    void start().catch((err) => console.error(`[event-bus] consumer ${groupId} start() failed:`, err));
    return {
        async close() {
            closed = true;
            try {
                await consumer?.disconnect();
            }
            catch {
                // ignore
            }
        },
    };
}
//# sourceMappingURL=index.js.map