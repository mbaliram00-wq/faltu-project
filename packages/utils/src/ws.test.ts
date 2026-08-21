import { describe, it, expect, vi } from 'vitest';
import { connectOpsSocket } from './ws.js';

/** Minimal fake WebSocket: records sent frames, fires handlers manually. */
class FakeSocket {
  static instances: FakeSocket[] = [];
  url: string;
  sent: string[] = [];
  handlers = new Map<string, (ev: { data?: unknown }) => void>();
  closed = false;
  constructor(url: string) {
    this.url = url;
    FakeSocket.instances.push(this);
  }
  send(data: string): void {
    this.sent.push(data);
  }
  close(): void {
    this.closed = true;
    this.handlers.get('close')?.({});
  }
  addEventListener(type: string, fn: (ev: { data?: unknown }) => void): void {
    this.handlers.set(type, fn);
  }
  emit(type: string, data?: unknown): void {
    this.handlers.get(type)?.({ data });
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
    expect(s.url).toBe('ws://gw?token=tok');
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

  it('reconnects after unexpected close; close() stops the loop', async () => {
    vi.useFakeTimers();
    try {
      const { sock } = setup('tok');
      const first = FakeSocket.instances[0]!;
      first.emit('close');
      await vi.advanceTimersByTimeAsync(5_000);
      expect(FakeSocket.instances.length).toBe(2); // reconnected
      sock.close();
      expect(FakeSocket.instances[1]!.closed).toBe(true); // current socket closed
      await vi.advanceTimersByTimeAsync(10_000);
      expect(FakeSocket.instances.length).toBe(2); // no further reconnect
    } finally {
      vi.useRealTimers();
    }
  });
});
