import { describe, expect, it, vi } from 'vitest';
import {
  createOrderEventsPublisher,
  type OrderEventRow,
  type OrderEventsPublisherDeps,
} from './order-events-publisher.js';

const row: OrderEventRow = {
  id: 'evt-1',
  orderId: 'order-1',
  fromStatus: 'PACKED',
  toStatus: 'ASSIGNED',
  actorId: 'system',
  note: null,
  createdAt: new Date('2026-01-01T10:00:00.000Z'),
};

function harness(overrides: Partial<OrderEventsPublisherDeps> = {}) {
  const redis = {
    set: vi.fn().mockResolvedValue('OK'),
    get: vi.fn().mockResolvedValue(null),
    eval: vi.fn().mockResolvedValue(1),
  };
  const findMany = vi.fn().mockResolvedValue([row]);
  const publish = vi.fn().mockResolvedValue(undefined);
  const interval = vi.fn().mockReturnValue({});
  const clear = vi.fn();
  const warn = vi.fn();
  const publisher = createOrderEventsPublisher({
    redis: redis as never,
    prisma: { orderEvent: { findMany } },
    busProducer: { publish },
    scheduler: { interval: interval as never, clear },
    logger: { warn },
    topic: 'faltu.events',
    ...overrides,
  });
  return { publisher, redis, findMany, publish, interval, clear, warn };
}

describe('createOrderEventsPublisher', () => {
  it('publishes one batch and advances the keyset cursor under its lease', async () => {
    const { publisher, redis, findMany, publish } = harness();
    await publisher.publishOnce();

    expect(redis.set).toHaveBeenCalledWith(
      'faltu:bus:order-events-lock',
      expect.any(String),
      'EX',
      30,
      'NX',
    );
    expect(findMany).toHaveBeenCalledWith({
      where: undefined,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 200,
    });
    expect(publish).toHaveBeenCalledWith('faltu.events', {
      event: 'order.transitions',
      data: {
        orderId: 'order-1',
        fromStatus: 'PACKED',
        toStatus: 'ASSIGNED',
        actorId: 'system',
        note: undefined,
        at: '2026-01-01T10:00:00.000Z',
      },
    });

    const advance = redis.eval.mock.calls.find(([script]) =>
      String(script).includes("redis.call('SET'"),
    )!;
    expect(advance[5]).toBe(`${row.createdAt.getTime()}|evt-1`);
  });

  it('does nothing when another replica holds the publisher lease', async () => {
    const { publisher, redis, findMany, publish } = harness();
    redis.set.mockResolvedValueOnce(null);
    await publisher.publishOnce();
    expect(findMany).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  });

  it('skips the tick when Redis is unavailable for the lease', async () => {
    const { publisher, redis, findMany, publish } = harness();
    redis.set.mockRejectedValueOnce(new Error('redis down'));
    await publisher.publishOnce();
    expect(findMany).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  });

  it('does not replay history when the cursor read fails', async () => {
    const { publisher, redis, findMany, publish } = harness();
    redis.get.mockRejectedValueOnce(new Error('redis down'));
    await expect(publisher.publishOnce()).rejects.toThrow('redis down');
    expect(findMany).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  });

  it('starts once, stops once, and never schedules without a bus', () => {
    const { publisher, interval, clear } = harness();
    publisher.start();
    publisher.start();
    expect(interval).toHaveBeenCalledTimes(1);
    publisher.stop();
    publisher.stop();
    expect(clear).toHaveBeenCalledTimes(1);

    const disabled = harness({ busProducer: null });
    disabled.publisher.start();
    expect(disabled.interval).not.toHaveBeenCalled();
    return disabled.publisher.publishOnce().then(() => {
      expect(disabled.findMany).not.toHaveBeenCalled();
      expect(disabled.publish).not.toHaveBeenCalled();
    });
  });
});
