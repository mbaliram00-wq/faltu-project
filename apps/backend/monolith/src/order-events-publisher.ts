/**
 * OrderEvent → bus outbox publisher, extracted from the monolith composition
 * root (#174) with explicit dependencies and lifecycle.
 *
 * `order_events` is append-only, so polling mirrors every transition to the
 * bus as `order.transitions`. Two safety properties:
 *  1. Single publisher per tick across replicas — guarded by a Redis NX lease.
 *  2. Lossless cursor — `createdAtMs|id` keyset, never a bare timestamp.
 */
import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';
import {
  parseOrderEventsCursor,
  serializeOrderEventsCursor,
  orderEventsKeysetWhere,
} from './order-events-cursor.js';

export interface OrderEventRow {
  id: string;
  orderId: string;
  fromStatus: string;
  toStatus: string;
  actorId: string;
  note: string | null;
  createdAt: Date;
}

export interface OrderEventsPrisma {
  orderEvent: {
    findMany(args: {
      where?: Record<string, unknown>;
      orderBy: { createdAt?: 'asc'; id?: 'asc' }[];
      take: number;
    }): Promise<OrderEventRow[]>;
  };
}

export interface OrderEventsBusProducer {
  publish(topic: string, payload: unknown): Promise<unknown>;
}

export interface OrderEventsScheduler {
  interval(name: string, work: () => Promise<void>, ms: number): ReturnType<typeof setInterval>;
  clear(timer: ReturnType<typeof setInterval>): void;
}

export interface OrderEventsLogger {
  warn(event: unknown, message?: string): void;
}

export interface OrderEventsPublisherDeps {
  redis: Pick<Redis, 'set' | 'get' | 'eval'>;
  prisma: OrderEventsPrisma;
  /** Null disables the publisher entirely (no bus configured). */
  busProducer: OrderEventsBusProducer | null;
  scheduler: OrderEventsScheduler;
  logger: OrderEventsLogger;
  topic: string;
}

export interface OrderEventsPublisher {
  start(): void;
  stop(): void;
  /** One bounded tick; also used by tests. */
  publishOnce(): Promise<void>;
}

export const ORDER_EVENTS_INTERVAL_MS = 5_000;
const ORDER_EVENTS_BATCH = 200;
const CURSOR_KEY = 'faltu:bus:order-events-cursor';
const LOCK_KEY = 'faltu:bus:order-events-lock';
const LOCK_TTL_SEC = 30;
const ADVANCE_CURSOR_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  redis.call('SET', KEYS[2], ARGV[2])
  return 1
end
return 0
`;
const RELEASE_LEASE_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

export function createOrderEventsPublisher(
  deps: OrderEventsPublisherDeps,
): OrderEventsPublisher {
  let timer: ReturnType<typeof setInterval> | null = null;

  async function publishOnce(): Promise<void> {
    if (!deps.busProducer) return;
    const token = randomUUID();
    let acquired: string | null;
    try {
      acquired = await deps.redis.set(LOCK_KEY, token, 'EX', LOCK_TTL_SEC, 'NX');
    } catch {
      return; // Redis unavailable — skip, the durable cursor is unchanged.
    }
    if (acquired !== 'OK') return; // another replica is publishing

    try {
      // A failed read is not an absent cursor. Retry next tick instead of
      // replaying the entire history during a transient Redis failure.
      const raw = await deps.redis.get(CURSOR_KEY);
      const cursor = parseOrderEventsCursor(raw);
      const rows = await deps.prisma.orderEvent.findMany({
        where: orderEventsKeysetWhere(cursor),
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: ORDER_EVENTS_BATCH,
      });
      if (rows.length === 0) return;

      for (const row of rows) {
        await deps.busProducer.publish(deps.topic, {
          event: 'order.transitions',
          data: {
            orderId: row.orderId,
            fromStatus: row.fromStatus,
            toStatus: row.toStatus,
            actorId: row.actorId,
            note: row.note ?? undefined,
            at: row.createdAt.toISOString(),
          },
        });
      }

      const last = rows[rows.length - 1]!;
      // A slow publisher may have lost its lease; never overwrite the cursor
      // advanced by a newer owner. The ownership check and write are atomic.
      const advanced = await deps.redis.eval(
        ADVANCE_CURSOR_SCRIPT,
        2,
        LOCK_KEY,
        CURSOR_KEY,
        token,
        serializeOrderEventsCursor(last.createdAt.getTime(), last.id),
      );
      if (Number(advanced) !== 1) deps.logger.warn('Order-events publisher lost lease before cursor advance');
    } finally {
      // Release only our own lock; a failed release is covered by the TTL.
      try {
        await deps.redis.eval(RELEASE_LEASE_SCRIPT, 1, LOCK_KEY, token);
      } catch {
        /* TTL clears it */
      }
    }
  }

  return {
    async publishOnce() {
      await publishOnce();
    },
    start() {
      if (timer || !deps.busProducer) return;
      timer = deps.scheduler.interval('order-events', async () => {
        try {
          await publishOnce();
        } catch (err) {
          deps.logger.warn({ err }, 'Order-events bus publisher failed');
        }
      }, ORDER_EVENTS_INTERVAL_MS);
      (timer as { unref?: () => void }).unref?.();
    },
    stop() {
      if (!timer) return;
      deps.scheduler.clear(timer);
      timer = null;
    },
  };
}
