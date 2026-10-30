import { describe, it, expect, vi } from 'vitest';
import { connectOpsSocket } from './ws.js';

/** Minimal fake WebSocket: records sent frames, fires handlers manually. */
class FakeSocket {
  static instances: FakeSocket[] = [];
  url: string;
  sent: string[] = [];
  protocols?: string | string[];
  handlers = new Map<string, (ev: { data?: unknown; code?: number; reason?: string }) => void>();
  closed = false;
  constructor(url: string, protocols?: string | string[]) {
    this.url = url;
    this.protocols = protocols;
    FakeSocket.instances.push(this);
  }
  send(data: string): void {
    this.sent.push(data);
  }
  close(): void {
    this.closed = true;
    this.handlers.get('close')?.({});
  }
  addEventListener(type: string, fn: (ev: { data?: unknown; code?: number; reason?: string }) => void): void {
    this.handlers.set(type, fn);
  }
  emit(type: string, data?: unknown, extra?: { code?: number; reason?: string }): void {
    this.handlers.get(type)?.({ data, ...extra });
  }
}

function setup(token?: string | null) {
  FakeSocket.instances.length = 0;
  const onEvent = vi.fn();
  const sock = connectOpsSocket({
    url: 'ws://gw',
    getToken: () => token ?? null,
    onEvent,
    socketCtor: FakeSocket,
  });
  return { onEvent, sock };
}

describe('connectOpsSocket', () => {
  it('no token → no connection', () => {
    setup(undefined);
    expect(FakeSocket.instances).toHaveLength(0);
  });

  it('subscribes to ops:orders on open', () => {
    setup('tok');
    const s = FakeSocket.instances[0]!;
    expect(s.url).toBe('ws://gw');
    s.emit('open');
    expect(s.sent).toEqual([JSON.stringify({ type: 'subscribe', channel: 'ops:orders' })]);
  });

  it('parses messages and forwards event + data', () => {
    const { onEvent } = setup('tok');
    const s = FakeSocket.instances[0]!;
    s.emit('message', JSON.stringify({ event: 'order.status', data: { orderId: 'o1' } }));
    s.emit('message', 'not-json');
    s.emit('message', JSON.stringify({ noEvent: true }));
    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(onEvent).toHaveBeenCalledWith('order.status', { orderId: 'o1' });
  });

  it('subscribes to the channel from getChannel on each connect', async () => {
    let channel: string | undefined = 'ops:orders';
    FakeSocket.instances.length = 0;
    const sock = connectOpsSocket({
      url: 'ws://gw',
      getToken: () => 'tok',
      getChannel: () => channel,
      onEvent: () => undefined,
      socketCtor: FakeSocket,
    });
    const first = FakeSocket.instances[0]!;
    first.emit('open');
    expect(first.sent).toEqual([JSON.stringify({ type: 'subscribe', channel: 'ops:orders' })]);
    // token paste changes the channel → next (re)connect picks it up
    channel = 'user:r-9';
    vi.useFakeTimers();
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      first.emit('close');
      await vi.advanceTimersByTimeAsync(6_000);
      FakeSocket.instances[1]!.emit('open');
      expect(FakeSocket.instances[1]!.sent).toEqual([
        JSON.stringify({ type: 'subscribe', channel: 'user:r-9' }),
      ]);
    } finally {
      randomSpy.mockRestore();
      vi.useRealTimers();
      sock.close();
    }
  });

  it('forces an immediate reconnect and stops retries from the superseded socket', () => {
    let token = 'first-token';
    FakeSocket.instances.length = 0;
    const sock = connectOpsSocket({
      url: 'ws://gw',
      getToken: () => token,
      getChannel: () => 'ops:orders',
      onEvent: () => undefined,
      socketCtor: FakeSocket,
    });
    const first = FakeSocket.instances[0]!;
    first.emit('open');
    token = 'second-token';
    sock.reconnect();
    expect(first.closed).toBe(true);
    expect(FakeSocket.instances).toHaveLength(2);
    const second = FakeSocket.instances[1]!;
    second.emit('open');
    expect(second.protocols).toEqual(['faltu-auth', 'second-token']);
    expect(second.sent).toEqual([JSON.stringify({ type: 'subscribe', channel: 'ops:orders' })]);
    sock.close();
  });

  it('does not retry from a superseded socket after explicit reconnect', async () => {
    vi.useFakeTimers();
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      const { sock } = setup('tok');
      const first = FakeSocket.instances[0]!;
      sock.reconnect();
      expect(FakeSocket.instances).toHaveLength(2);
      first.emit('close');
      first.emit('message', JSON.stringify({ event: 'stale', data: {} }));
      await vi.advanceTimersByTimeAsync(60_000);
      expect(FakeSocket.instances).toHaveLength(2);
      sock.close();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(FakeSocket.instances).toHaveLength(2);
    } finally {
      randomSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it('reports connection lifecycle via onStatus', () => {
    FakeSocket.instances.length = 0;
    const onStatus = vi.fn();
    const sock = connectOpsSocket({
      url: 'ws://gw',
      getToken: () => 'tok',
      onEvent: () => undefined,
      onStatus,
      socketCtor: FakeSocket,
    });
    const s = FakeSocket.instances[0]!;
    s.emit('open');
    expect(onStatus).toHaveBeenLastCalledWith('open');
    s.emit('close', undefined, { code: 1008, reason: 'origin not allowed' });
    expect(onStatus).toHaveBeenLastCalledWith('closed', { code: 1008, reason: 'origin not allowed' });
    sock.close();
  });

  it('reconnects after unexpected close; close() stops the loop', async () => {
    vi.useFakeTimers();
    // Pin jitter (ws.ts adds Math.random()*base*0.3) so 6s always covers the 5s
    // first retry — otherwise this test flakes when jitter exceeds the slack.
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      const { sock } = setup('tok');
      const first = FakeSocket.instances[0]!;
      first.emit('close');
      await vi.advanceTimersByTimeAsync(6_000); // first retry: 5s base + jitter
      expect(FakeSocket.instances.length).toBe(2); // reconnected
      FakeSocket.instances[1]!.emit('close');
      await vi.advanceTimersByTimeAsync(9_000); // second delay 10s+ — not yet
      expect(FakeSocket.instances.length).toBe(2);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(FakeSocket.instances.length).toBe(3); // backoff grew, then fired
      sock.close();
      expect(FakeSocket.instances[2]!.closed).toBe(true); // current socket closed
      await vi.advanceTimersByTimeAsync(60_000);
      expect(FakeSocket.instances.length).toBe(3); // no further reconnect
    } finally {
      randomSpy.mockRestore();
      vi.useRealTimers();
    }
  });
});
