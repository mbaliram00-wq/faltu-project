import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createAnalyticsClient, type AnalyticsClientOpts } from './client.js';

/** Base opts with a mocked transport — spread overrides per test. */
function opts(overrides: Partial<AnalyticsClientOpts> = {}) {
  const base = {
    appName: 'buyer-web',
    send: vi.fn<(payload: { events: unknown[] }) => Promise<void>>(async () => {}),
    now: () => new Date('2026-08-22T10:00:00Z'),
    newEventId: () => 'evt_1',
    fetchFn: vi.fn(),
  };
  return Object.assign(base, overrides) as typeof base & Partial<AnalyticsClientOpts>;
}

function run(o: ReturnType<typeof opts>): ReturnType<typeof createAnalyticsClient> {
  return createAnalyticsClient(o as AnalyticsClientOpts);
}

describe('createAnalyticsClient — batching', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('buffers events and flushes at maxBatchSize', async () => {
    const o = opts({ maxBatchSize: 3 });
    const c = run(o);
    c.track('cart_viewed', { sku: 'p1' });
    c.track('cart_viewed', { sku: 'p2' });
    expect(o.send).not.toHaveBeenCalled();
    c.track('cart_viewed', { sku: 'p3' });
    await vi.waitFor(() => expect(o.send).toHaveBeenCalledTimes(1));
    const batch = o.send.mock.calls[0]![0] as { events: { event_id: string }[] };
    expect(batch.events).toHaveLength(3);
    expect(batch.events[0]).toMatchObject({
      event_id: 'evt_1',
      timestamp: '2026-08-22T10:00:00.000Z',
      event: 'cart_viewed',
      app_name: 'buyer-web',
      properties: { sku: 'p1' },
    });
  });

  it('flushes on the interval before the batch fills', async () => {
    const o = opts({ maxBatchSize: 100, flushIntervalMs: 30_000 });
    const c = run(o);
    c.track('app_opened');
    await vi.advanceTimersByTimeAsync(30_000);
    expect(o.send).toHaveBeenCalledTimes(1);
  });

  it('flush() drains immediately; close() stops the loop', async () => {
    const o = opts();
    const c = run(o);
    c.track('search_executed', { query: 'milk' });
    await c.flush();
    expect(o.send).toHaveBeenCalledTimes(1);
    await c.close();
    c.track('search_executed', { query: 'more' }); // after close → dropped, no timer revival
    expect(o.send).toHaveBeenCalledTimes(1);
  });

  it('requeues events when send rejects (offline tolerance)', async () => {
    const send = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    const o = opts({ send, maxBatchSize: 2 });
    const c = run(o);
    c.track('order_started');
    c.track('order_completed');
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    c.track('order_delivered'); // buffer has the 2 requeued + this one ≥ 2 → next flush
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    const second = send.mock.calls[1]![0] as { events: unknown[] };
    expect(second.events).toHaveLength(3); // retried pair + new event
  });
});

describe('createAnalyticsClient — SDK rules', () => {
  it('drops non-snake_case event names (rule 2)', () => {
    const o = opts();
    const c = run(o);
    expect(c.track('OrderPlaced')).toBe(false);
    expect(c.track('orderPlaced')).toBe(false);
    expect(c.track('order_placed')).toBe(true);
    expect(o.send).not.toHaveBeenCalled();
  });

  it('strips nested-object and array property values (rule 3)', async () => {
    const o = opts({ maxBatchSize: 1 });
    const c = run(o);
    c.track('product_viewed', { sku: 'p1', nested: { a: 1 }, tags: ['x'], ok: null });
    await c.flush();
    const batch = o.send.mock.calls[0]![0] as { events: { properties: Record<string, unknown> }[] };
    expect(batch.events[0]!.properties).toEqual({ sku: 'p1', ok: null });
  });

  it('scrubs PII-looking property keys (rule 1)', async () => {
    const o = opts({ maxBatchSize: 1 });
    const c = run(o);
    c.track('checkout_completed', { total_amount: 349, phone: '9876543210', email: 'a@b.c', shipping_address: 'x' });
    await c.flush();
    const batch = o.send.mock.calls[0]![0] as { events: { properties: Record<string, unknown> }[] };
    expect(batch.events[0]!.properties).toEqual({ total_amount: 349 });
  });

  it('identify sets user context on subsequent events', async () => {
    const o = opts({ maxBatchSize: 1 });
    const c = run(o);
    c.identify('usr_hashed_1', { city: 'gurgaon', tier: 'premium' });
    c.track('catalog_viewed');
    await c.flush();
    const batch = o.send.mock.calls[0]![0] as { events: Record<string, unknown>[] };
    expect(batch.events[0]).toMatchObject({
      user_id: 'usr_hashed_1',
      city: 'gurgaon',
      tier: 'premium',
    });
  });

  it('screen emits app:viewed-style screen event; time() measures until stop()', async () => {
    vi.useFakeTimers();
    try {
      // Real Date.now under fake timers so the elapsed-time assertion works;
      // interval held past the advance so one batch carries both events.
      const o = opts({ maxBatchSize: 2, flushIntervalMs: 60_000, now: () => new Date() });
      const c = run(o);
      c.screen('Catalog', { category: 'Dairy' });
      const t = c.time('checkout_flow');
      await vi.advanceTimersByTimeAsync(42_000);
      t.stop({ success: true });
      await vi.waitFor(() => expect(o.send).toHaveBeenCalled());
      const batch = o.send.mock.calls[0]![0] as { events: Record<string, unknown>[] };
      expect(batch.events[0]!.event).toBe('screen_viewed');
      expect(batch.events[1]!.event).toBe('checkout_flow_stopped');
      expect((batch.events[1]!.properties as Record<string, unknown>).total_seconds).toBe(42);
    } finally {
      vi.useRealTimers();
    }
  });
});
