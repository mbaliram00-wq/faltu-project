/**
 * Event bus (Redpanda integration, roadmap 126): Kafka producer/consumer
 * wrappers over kafkajs. Lazy + best-effort: the bus must never break the
 * hot path — publish failures are swallowed. Redis ws:broadcast is a separate
 * live-update path, not a durable event log; Kafka is an optional projection.
 */

export interface BusProducer {
  publish(topic: string, value: unknown): Promise<void>;
  close(): Promise<void>;
}

export interface BusConsumer {
  close(): Promise<void>;
}

/**
 * Optional domain-event sink modules accept. Modules never import kafkajs —
 * the monolith wires a producer-backed emitter; tests inject fakes.
 * CONTRACT: implementers MUST NOT throw — module hot paths await emit().
 */
export interface BusEvents {
  emit(event: string, data: unknown): Promise<void>;
}

/**
 * Producer-backed BusEvents. Envelope matches bcast(): { event, data } on the
 * shared topic; consumers filter by event name.
 */
export function createBusEmitter(producer: BusProducer): BusEvents {
  return {
    emit(event: string, data: unknown): Promise<void> {
      return producer.publish(BUS_TOPIC, { event, data });
    },
  };
}

export interface BusDeps {
  producer?: {
    send(input: { topic: string; messages: { value: string }[] }): Promise<void>;
    disconnect(): Promise<void>;
  };
  consumer?: {
    run(input: { eachMessage: (m: { message: { value: Buffer | null } }) => Promise<void> }): Promise<void>;
    subscribe(input: { topic: string; fromBeginning?: boolean }): Promise<void>;
    connect(): Promise<void>;
    disconnect(): Promise<void>;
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
export function createAnalyticsEmitter(producer: BusProducer): BusEvents {
  return {
    emit(event: string, data: unknown): Promise<void> {
      return producer.publish(ANALYTICS_TOPIC, { event, data });
    },
  };
}

export function encodeBusValue(v: unknown): string {
  return JSON.stringify(v);
}

/** Null on malformed JSON — consumers skip, never crash. */
export function decodeBusValue(buf: Buffer | null): unknown {
  if (!buf) return null;
  try {
    return JSON.parse(buf.toString()) as unknown;
  } catch {
    return null;
  }
}

/** Best-effort Kafka producer. Without injected deps, loads kafkajs lazily. */
export function createBusProducer(brokers: string[], clientId: string, deps: BusDeps = {}): BusProducer {
  let producer = deps.producer ?? null;
  let closed = false;
  return {
    async publish(topic: string, value: unknown) {
      if (closed) return;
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
          producer = p as unknown as NonNullable<BusDeps['producer']>;
        }
        await producer!.send({ topic, messages: [{ value: encodeBusValue(value) }] });
      } catch (err) {
        // bus is best-effort — Redis ws:broadcast is the source of truth
        console.error(`[event-bus] publish to ${topic} failed:`, err);
      }
    },
    async close() {
      closed = true;
      try {
        await producer?.disconnect();
      } catch {
        // ignore
      }
    },
  };
}

/** Kafka consumer for the bus topic. onMessage(decoded) per event; best-effort start. */
export function createBusConsumer(
  brokers: string[],
  groupId: string,
  topic: string,
  onMessage: (value: unknown) => void | Promise<void>,
  deps: BusDeps = {},
): BusConsumer {
  let consumer = deps.consumer ?? null;
  let closed = false;
  const start = async (): Promise<void> => {
    if (closed) return;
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
          if (value === null) return;
          // This consumer is for best-effort projections/monitors only.
          // A poison event must not stop unrelated later events in the topic.
          // Never use this path for critical order, stock or payment effects.
          try {
            await onMessage(value);
          } catch (err) {
            console.error(`[event-bus] consumer ${groupId} handler on ${topic} failed:`, err);
          }
        },
      });
    } catch (err) {
      console.error(`[event-bus] consumer ${groupId} run() failed:`, err);
    }
  };
  void start().catch((err) => console.error(`[event-bus] consumer ${groupId} start() failed:`, err));

  return {
    async close() {
      closed = true;
      try {
        await consumer?.disconnect();
      } catch {
        // ignore
      }
    },
  };
}
