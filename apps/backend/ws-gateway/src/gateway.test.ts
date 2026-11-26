import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { WebSocket } from 'ws';
import { createWsGateway, fleetOpsChannel, type WsGateway } from './gateway.js';
import type { AuthPayload } from '@faltu/utils/auth';

// Kafka/Redpanda mirror fake — captures the onMessage callback the gateway
// registers so tests can inject bus envelopes.
const busHandlers: ((value: unknown) => void)[] = [];
vi.mock('@faltu/modules/event-bus', () => ({
  BUS_TOPIC: 'faltu.events',
  createBusConsumer: (
    _brokers: unknown,
    _groupId: string,
    _topic: string,
    onMessage: (value: unknown) => void,
  ) => {
    busHandlers.push(onMessage);
    return { close: async () => {} };
  },
}));

const gateways: WsGateway[] = [];

async function startGateway(
  verifyToken: (t: string) => Promise<AuthPayload | null>,
  opts: {
    allowedOrigins?: string[];
    heartbeatMs?: number;
    authorizeConnection?: (user: AuthPayload) => Promise<boolean>;
    authorizationCheckMs?: number;
    authorizationTimeoutMs?: number;
  } = {},
): Promise<{
  gw: WsGateway;
  port: number;
  publishRaw: (raw: string) => Promise<number>;
}> {
  const bus = fakeRedisBus();
  const publisher = bus.connect();
  const gw = createWsGateway({
    verifyToken,
    redis: bus.connect(),
    subscriber: bus.connect(),
    allowedOrigins: opts.allowedOrigins,
    heartbeatMs: opts.heartbeatMs,
    // Unit tests isolate channel behavior; production supplies the live DB/Redis policy.
    authorizeConnection: opts.authorizeConnection ?? (async () => true),
    authorizationCheckMs: opts.authorizationCheckMs,
    authorizationTimeoutMs: opts.authorizationTimeoutMs,
  });
  gateways.push(gw);
  await new Promise<void>((res) => gw.server.listen(0, res));
  const addr = gw.server.address() as { port: number };
  return { gw, port: addr.port, publishRaw: (raw) => publisher.publish('ws:broadcast', raw) };
}

/** Models ioredis: connections share a channel bus, but a connection in
 * subscriber mode rejects PUBLISH — guards against collapsing pub+sub onto one
 * connection (the old code's fatal regression). */
function fakeRedisBus(): {
  connect(): {
    subscribe(ch: string): void;
    on(event: 'message', listener: (ch: string, msg: string) => void): void;
    publish(ch: string, msg: string): Promise<number>;
  };
} {
  const subs = new Map<string, Set<(ch: string, msg: string) => void>>();
  return {
    connect() {
      let subscribed = false;
      return {
        subscribe(ch: string) {
          subscribed = true;
          if (!subs.has(ch)) subs.set(ch, new Set());
        },
        on(_ev: 'message', cb: (ch: string, msg: string) => void) {
          (subs.get('ws:broadcast') ?? subs.set('ws:broadcast', new Set()).get('ws:broadcast')!).add(cb);
        },
        async publish(ch: string, msg: string) {
          if (subscribed) throw new Error('Connection in subscriber mode, only subscriber commands may be used');
          const cbs = subs.get(ch);
          if (cbs) for (const cb of cbs) cb(ch, msg);
          return cbs?.size ?? 0;
        },
      };
    },
  };
}

interface Client {
  ws: WebSocket;
  next(): Promise<string>;
  nextRaw(): Promise<string>;
}

function connect(port: number, qs: string, headers?: Record<string, string>): Promise<Client> {
  return new Promise((resolve, reject) => {
    const queue: string[] = [];
    const waiters: ((m: string) => void)[] = [];
    const ws = new WebSocket(`ws://127.0.0.1:${port}${qs}`, { headers });
    ws.on('message', (d) => {
      const m = String(d);
      const w = waiters.shift();
      if (w) w(m);
      else queue.push(m);
    });
    ws.on('open', () => {
      const nextRaw = () =>
        queue.length > 0
          ? Promise.resolve(queue.shift()!)
          : new Promise<string>((r) => waiters.push(r));
      const next = async (): Promise<string> => {
        while (true) {
          const raw = await nextRaw();
          let message: unknown;
          try {
            message = JSON.parse(raw);
          } catch {
            return raw;
          }
          const type = (message as { type?: string } | null)?.type;
          if (type === 'subscribed' || type === 'subscription_denied' || type === 'unsubscribed') {
            continue;
          }
          return raw;
        }
      };
      resolve({ ws, next, nextRaw });
    });
    ws.on('error', reject);
  });
}

async function closeCode(ws: WebSocket): Promise<number> {
  return new Promise((resolve) => {
    ws.on('close', (code) => resolve(code));
    if (ws.readyState === WebSocket.CLOSED) resolve(1006);
  });
}

const valid = { sub: 'u1', role: 'buyer' } as AuthPayload;
const verifyValid = async (t: string) => (t === 'good-token' ? valid : null);

afterEach(() => {
  for (const gw of gateways.splice(0)) gw.close();
});

describe('ws-gateway', () => {
  it('serves /health with connection count', async () => {
    const { gw, port } = await startGateway(verifyValid);
    const res = await fetch(`http://127.0.0.1:${port}/health`);
    expect(res.status).toBe(200);
    // ops consoles poll cross-origin from the Vite dev ports
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    const body = (await res.json()) as { status: string; connections: number };
    expect(body.status).toBe('ok');
    expect(body.connections).toBe(0);
    void gw;
  });

  it('terminates live sockets on shutdown and supports repeated close calls', async () => {
    const { gw, port } = await startGateway(verifyValid, { heartbeatMs: 40 });
    const { ws, next } = await connect(port, '?token=good-token');
    await next();
    const disconnected = closeCode(ws);
    await Promise.all([gw.close(), gw.close()]);
    expect(await disconnected).toBe(1006);
    expect(gw.server.listening).toBe(false);
  });

  it('rejects a connection with no token', async () => {
    const { port } = await startGateway(verifyValid);
    const { ws } = await connect(port, '?userId=u1');
    expect(await closeCode(ws)).toBe(4001);
  });

  it('rejects an invalid token', async () => {
    const { port } = await startGateway(verifyValid);
    const { ws } = await connect(port, '?token=bad');
    expect(await closeCode(ws)).toBe(4001);
  });

  it('accepts a valid token and announces the verified userId', async () => {
    const { port } = await startGateway(verifyValid);
    const { ws, next } = await connect(port, '?token=good-token');
    const msg = JSON.parse(await next()) as { type: string; userId: string };
    expect(msg).toEqual({ type: 'connected', userId: 'u1' });
    ws.close();
  });

  it('acknowledges allowed subscriptions and denies unowned shared channels', async () => {
    const { port } = await startGateway(verifyValid);
    const { ws, nextRaw } = await connect(port, '?token=good-token');

    ws.send(JSON.stringify({ type: 'subscribe', channel: 'user:u1' }));
    let allowed: { type?: string; channel?: string } | undefined;
    while (!allowed || allowed.type !== 'subscribed') {
      allowed = JSON.parse(await nextRaw()) as { type?: string; channel?: string };
    }
    expect(allowed).toMatchObject({ type: 'subscribed', channel: 'user:u1' });

    ws.send(JSON.stringify({ type: 'subscribe', channel: 'ops:fleet' }));
    let denied: { type?: string; channel?: string; reason?: string } | undefined;
    while (!denied || denied.type !== 'subscription_denied') {
      denied = JSON.parse(await nextRaw()) as { type?: string; channel?: string; reason?: string };
    }
    expect(denied).toMatchObject({
      type: 'subscription_denied',
      channel: 'ops:fleet',
      reason: 'not_allowed',
    });
    ws.close();
  });

  it('delivers broadcast events on subscribed channels', async () => {
    const { gw, port } = await startGateway(verifyValid);
    const { ws, next } = await connect(port, '?token=good-token');
    await next();
    ws.send(JSON.stringify({ type: 'subscribe', channel: 'user:u1' }));
    const payload = { channel: 'user:u1', event: 'order.status', data: { orderId: 'o1' } };
    await new Promise((r) => setTimeout(r, 30));
    gw.broadcast(payload);
    const got = JSON.parse(await next()) as typeof payload;
    expect(got).toEqual(payload);
    ws.close();
  });

  it('does not deliver events for channels the user did not subscribe to', async () => {
    const { gw, port } = await startGateway(verifyValid);
    const { ws, next } = await connect(port, '?token=good-token');
    await next();
    ws.send(JSON.stringify({ type: 'subscribe', channel: 'user:u1' }));
    await new Promise((r) => setTimeout(r, 30));
    let received = false;
    ws.on('message', () => {
      received = true;
    });
    gw.broadcast({ channel: 'user:u2', event: 'order.status', data: {} });
    await new Promise((r) => setTimeout(r, 50));
    expect(received).toBe(false);
    ws.close();
  });

  it('sendToUser delivers to the matching verified user', async () => {
    const { gw, port } = await startGateway(verifyValid);
    const { ws, next } = await connect(port, '?token=good-token');
    await next();
    gw.sendToUser('u1', { channel: 'user:u1', event: 'dispatch.assigned', data: { orderId: 'o2' } });
    const got = JSON.parse(await next()) as { event: string };
    expect(got.event).toBe('dispatch.assigned');
    ws.close();
  });

  it('rejects subscribing to another user channel (channel authorization)', async () => {
    const { gw, port } = await startGateway(verifyValid);
    const { ws, next } = await connect(port, '?token=good-token');
    await next();
    ws.send(JSON.stringify({ type: 'subscribe', channel: 'user:u2' }));
    ws.send(JSON.stringify({ type: 'subscribe', channel: 'user:u1' }));
    await new Promise((r) => setTimeout(r, 30));
    gw.broadcast({ channel: 'user:u2', event: 'order.status', data: {} });
    gw.broadcast({ channel: 'user:u1', event: 'order.status', data: { orderId: 'mine' } });
    const got = JSON.parse(await next()) as { event: string; channel: string };
    expect(got).toEqual({ channel: 'user:u1', event: 'order.status', data: { orderId: 'mine' } });
    ws.close();
  });

  it('buffers subscribe sent immediately on open (auth race)', async () => {
    const { gw, port } = await startGateway(verifyValid);
    const { ws, next } = await connect(port, '?token=good-token');
    ws.send(JSON.stringify({ type: 'subscribe', channel: 'user:u1' }));
    await next();
    await new Promise((r) => setTimeout(r, 30));
    gw.broadcast({ channel: 'user:u1', event: 'order.status', data: { orderId: 'early' } });
    const got = JSON.parse(await next()) as { data: { orderId: string } };
    expect(got.data.orderId).toBe('early');
    ws.close();
  });

  it('supports multiple sockets for one user; close of one does not ghost the other', async () => {
    const { gw, port } = await startGateway(verifyValid);
    const a = await connect(port, '?token=good-token');
    await a.next();
    const b = await connect(port, '?token=good-token');
    await b.next();
    gw.sendToUser('u1', { channel: 'user:u1', event: 'order.status', data: { orderId: 'both' } });
    const ga = JSON.parse(await a.next()) as { data: { orderId: string } };
    const gb = JSON.parse(await b.next()) as { data: { orderId: string } };
    expect(ga.data.orderId).toBe('both');
    expect(gb.data.orderId).toBe('both');
    a.ws.close();
    await new Promise((r) => setTimeout(r, 30));
    gw.sendToUser('u1', { channel: 'user:u1', event: 'order.status', data: { orderId: 'survivor' } });
    const gb2 = JSON.parse(await b.next()) as { data: { orderId: string } };
    expect(gb2.data.orderId).toBe('survivor');
    b.ws.close();
  });

  it('survives malformed client messages and stays healthy', async () => {
    const { port } = await startGateway(verifyValid);
    const { ws } = await connect(port, '?token=good-token');
    ws.send('{not json');
    await new Promise((r) => setTimeout(r, 30));
    const res = await fetch(`http://127.0.0.1:${port}/health`);
    expect(res.status).toBe(200);
    ws.close();
  });

  it('ignores valid JSON with invalid client message shapes', async () => {
    const { port } = await startGateway(verifyValid);
    const { ws, next, nextRaw } = await connect(port, '?token=good-token');
    await next();
    for (const raw of ['null', '[]', '42', '{"type":"subscribe","channel":42}']) {
      ws.send(raw);
    }
    ws.send(JSON.stringify({ type: 'subscribe', channel: 'user:u1' }));
    expect(JSON.parse(await nextRaw())).toMatchObject({ type: 'subscribed', channel: 'user:u1' });
    ws.close();
  });

  it('ignores malformed Redis envelopes and still delivers a valid event', async () => {
    const user = { ...valid, sessionId: 'session-redis', jti: 'family-redis' };
    const { port, publishRaw } = await startGateway(async () => user);
    const { ws, next, nextRaw } = await connect(port, '?token=good-token');
    try {
      await next();
      ws.send(JSON.stringify({ type: 'subscribe', channel: 'user:u1' }));
      expect(JSON.parse(await nextRaw())).toMatchObject({ type: 'subscribed' });
      for (const raw of ['null', '[]', '42', '{"channel":"user:u1"}', '{"channel":"user:u1","event":42}']) {
        await publishRaw(raw);
      }
      const payload = { channel: 'user:u1', event: 'order.status', data: { orderId: 'valid' } };
      await publishRaw(JSON.stringify(payload));
      expect(JSON.parse(await next())).toEqual(payload);
    } finally {
      ws.close();
    }
  });

  it('rejects a malformed percent-encoded query token without an unhandled rejection', async () => {
    const { port } = await startGateway(verifyValid);
    const { ws } = await connect(port, '?token=%ZZ');
    expect(await closeCode(ws)).toBe(4001);
  });

  it('rejects a connection with a disallowed Origin (1008)', async () => {
    const { port } = await startGateway(verifyValid, { allowedOrigins: ['http://localhost:5173'] });
    const { ws } = await connect(port, '?token=good-token', { Origin: 'https://evil.example' });
    expect(await closeCode(ws)).toBe(1008);
  });

  it('accepts an allowed Origin', async () => {
    const { port } = await startGateway(verifyValid, { allowedOrigins: ['http://localhost:5173'] });
    const { ws, next } = await connect(port, '?token=good-token', { Origin: 'http://localhost:5173' });
    const msg = JSON.parse(await next()) as { type: string };
    expect(msg.type).toBe('connected');
    ws.close();
  });

  it('accepts clients without an Origin header (native apps)', async () => {
    const { port } = await startGateway(verifyValid, { allowedOrigins: ['http://localhost:5173'] });
    const { ws, next } = await connect(port, '?token=good-token');
    const msg = JSON.parse(await next()) as { type: string };
    expect(msg.type).toBe('connected');
    ws.close();
  });

  it('heartbeat reaps sockets that miss 2 pongs', async () => {
    // Pause the client TCP socket: it stops reading, so it never answers the
    // server ping while the TCP connection stays up — a dead-peer stand-in
    // (close event never fires; only the heartbeat can reap it). 40ms
    // interval, miss limit 2 → reaped within ~120ms.
    const { gw, port } = await startGateway(verifyValid, { heartbeatMs: 40 });
    const { ws } = await connect(port, '?token=good-token');
    (ws as unknown as { _socket?: { pause(): void } })._socket?.pause();
    await new Promise((r) => setTimeout(r, 250));
    const res = await fetch(`http://127.0.0.1:${port}/health`);
    const body = (await res.json()) as { connections: number };
    expect(body.connections).toBe(0);
    void gw;
  });

  it('does not reap sockets that answer pongs', async () => {
    const { gw, port } = await startGateway(verifyValid, { heartbeatMs: 40 });
    const { ws, next } = await connect(port, '?token=good-token');
    await next();
    ws.on('pong', () => undefined);
    await new Promise((r) => setTimeout(r, 200));
    const res = await fetch(`http://127.0.0.1:${port}/health`);
    const body = (await res.json()) as { connections: number };
    expect(body.connections).toBe(1);
    ws.close();
    void gw;
  });
});

describe('ops channel authorization (role-scoped shared channels)', () => {
  const staff = { sub: 'a1', role: 'admin' } as AuthPayload;
  const verifyStaff = async (t: string) => (t === 'staff-token' ? staff : null);

  beforeEach(() => {
    busHandlers.length = 0;
  });

  it('admin role subscribes to ops:orders and receives broadcasts on it', async () => {
    const { gw, port } = await startGateway(verifyStaff);
    const { ws, next } = await connect(port, '?token=staff-token');
    await next(); // connected
    ws.send(JSON.stringify({ type: 'subscribe', channel: 'ops:orders' }));
    await new Promise((r) => setTimeout(r, 30));
    const payload = { channel: 'ops:orders', event: 'order.status', data: { orderId: 'o1' } };
    gw.broadcast(payload);
    const got = JSON.parse(await next()) as typeof payload;
    expect(got).toEqual(payload);
    ws.close();
  });

  it('buyer role is denied ops:* (no delivery)', async () => {
    const { gw, port } = await startGateway(verifyValid);
    const { ws } = await connect(port, '?token=good-token');
    await new Promise((r) => setTimeout(r, 20));
    ws.send(JSON.stringify({ type: 'subscribe', channel: 'ops:orders' }));
    await new Promise((r) => setTimeout(r, 30));
    let received = false;
    ws.on('message', () => {
      received = true;
    });
    gw.broadcast({ channel: 'ops:orders', event: 'order.status', data: {} });
    await new Promise((r) => setTimeout(r, 50));
    expect(received).toBe(false);
    ws.close();
  });

  it('scopes order events to the caller store and keeps global fleet GPS internal', async () => {
    const partner = { sub: 'p1', role: 'partner', storeId: 'store-1' } as AuthPayload;
    const partnerWithoutScope = { sub: 'p2', role: 'partner' } as AuthPayload;
    // Legacy `store` is accepted by the role vocabulary but current auth does not
    // bind it to a DB-verified Staff assignment/store scope. Fail closed on shared events.
    const legacyStore = { sub: 'legacy-store-1', role: 'store', storeId: 'store-1' } as AuthPayload;
    const packer = { sub: 'packer-1', role: 'packer', storeId: 'store-1' } as AuthPayload;
    const manager = { sub: 'm1', role: 'manager', storeId: 'store-1' } as AuthPayload;
    const ops = { sub: 'ops1', role: 'ops' } as AuthPayload;
    const verifyRole = async (token: string) =>
      token === 'partner-token' ? partner
        : token === 'partner-unscoped-token' ? partnerWithoutScope
          : token === 'legacy-store-token' ? legacyStore
            : token === 'packer-token' ? packer
            : token === 'manager-token' ? manager
            : token === 'ops-token' ? ops
              : null;
    const { gw, port } = await startGateway(verifyRole);

    const p = await connect(port, '?token=partner-token');
    const pu = await connect(port, '?token=partner-unscoped-token');
    const ls = await connect(port, '?token=legacy-store-token');
    const pk = await connect(port, '?token=packer-token');
    const m = await connect(port, '?token=manager-token');
    const o = await connect(port, '?token=ops-token');
    await Promise.all([p.next(), pu.next(), ls.next(), pk.next(), m.next(), o.next()]);

    const partnerEvents: { channel: string; event: string; data: unknown }[] = [];
    const unscopedPartnerEvents: { channel: string; event: string; data: unknown }[] = [];
    const legacyStoreEvents: { channel: string; event: string; data: unknown }[] = [];
    const packerEvents: { channel: string; event: string; data: unknown }[] = [];
    const managerEvents: { channel: string; event: string; data: unknown }[] = [];
    const opsEvents: { channel: string; event: string; data: unknown }[] = [];
    // Control frames (subscribed/denied/unsubscribed) are handshake state,
    // not business events. Keep this assertion focused on actual fan-out data.
    const collectEvent = (
      target: { channel: string; event: string; data: unknown }[],
      raw: unknown,
    ) => {
      const message = JSON.parse(String(raw)) as { channel?: string; event?: string; data?: unknown };
      if (typeof message.event === 'string' && typeof message.channel === 'string') {
        target.push(message as { channel: string; event: string; data: unknown });
      }
    };
    p.ws.on('message', (d) => collectEvent(partnerEvents, d));
    pu.ws.on('message', (d) => collectEvent(unscopedPartnerEvents, d));
    ls.ws.on('message', (d) => collectEvent(legacyStoreEvents, d));
    pk.ws.on('message', (d) => collectEvent(packerEvents, d));
    m.ws.on('message', (d) => collectEvent(managerEvents, d));
    o.ws.on('message', (d) => collectEvent(opsEvents, d));

    p.ws.send(JSON.stringify({ type: 'subscribe', channel: 'ops:orders' }));
    p.ws.send(JSON.stringify({ type: 'subscribe', channel: 'ops:fleet' }));
    pu.ws.send(JSON.stringify({ type: 'subscribe', channel: 'ops:orders' }));
    ls.ws.send(JSON.stringify({ type: 'subscribe', channel: 'ops:orders' }));
    pk.ws.send(JSON.stringify({ type: 'subscribe', channel: 'ops:orders' }));
    m.ws.send(JSON.stringify({ type: 'subscribe', channel: 'ops:orders' }));
    m.ws.send(JSON.stringify({ type: 'subscribe', channel: 'ops:fleet' }));
    o.ws.send(JSON.stringify({ type: 'subscribe', channel: 'ops:orders' }));
    o.ws.send(JSON.stringify({ type: 'subscribe', channel: 'ops:fleet' }));
    o.ws.send(JSON.stringify({ type: 'subscribe', channel: 'ops:unknown' }));
    await new Promise((resolve) => setTimeout(resolve, 30));

    gw.broadcast({ channel: 'ops:orders', event: 'order.status', data: { orderId: 'cross-store', storeId: 'store-2', from: 'NEW', to: 'ACCEPTED' } });
    gw.broadcast({ channel: 'ops:orders', event: 'order.status', data: { orderId: 'missing-scope', from: 'NEW', to: 'ACCEPTED' } });
    gw.broadcast({ channel: 'ops:orders', event: 'order.status', data: { orderId: 'same-store', storeId: 'store-1', from: 'NEW', to: 'ACCEPTED' } });
    gw.broadcast({ channel: 'ops:fleet', event: 'location.ping', data: { riderId: 'r-1', lat: 28.46, lng: 77.03 } });
    gw.broadcast({ channel: 'ops:unknown', event: 'unexpected', data: { secret: true } });
    await new Promise((resolve) => setTimeout(resolve, 60));

    expect(partnerEvents).toMatchObject([
      { channel: 'ops:orders', event: 'order.status', data: { orderId: 'same-store', storeId: 'store-1' } },
    ]);
    expect(managerEvents).toMatchObject([
      { channel: 'ops:orders', event: 'order.status', data: { orderId: 'same-store', storeId: 'store-1' } },
    ]);
    expect(unscopedPartnerEvents).toEqual([]);
    expect(legacyStoreEvents).toEqual([]);
    expect(packerEvents).toEqual([]);
    expect(opsEvents.map((event) => event.channel + ':' + event.event)).toEqual([
      'ops:orders:order.status',
      'ops:orders:order.status',
      'ops:orders:order.status',
      'ops:fleet:location.ping',
    ]);
    expect(partnerEvents.some((event) => event.channel === 'ops:fleet')).toBe(false);
    expect(managerEvents.some((event) => event.channel === 'ops:fleet')).toBe(false);

    p.ws.close();
    pu.ws.close();
    ls.ws.close();
    pk.ws.close();
    m.ws.close();
    o.ws.close();
  });
});

describe('fleet-ops bridge (location stream → ops:fleet)', () => {
  beforeEach(() => {
    busHandlers.length = 0;
  });

  describe('fleetOpsChannel mapping', () => {
    it('maps the location stream events onto ops:fleet', () => {
      expect(fleetOpsChannel('location.ping')).toBe('ops:fleet');
      expect(fleetOpsChannel('location.matched')).toBe('ops:fleet');
    });

    it('ignores everything else', () => {
      expect(fleetOpsChannel('order.status')).toBeNull();
      expect(fleetOpsChannel('fraud.verdict')).toBeNull();
      expect(fleetOpsChannel(42)).toBeNull();
      expect(fleetOpsChannel(undefined)).toBeNull();
    });
  });

  it('fans channel-less location bus events out to ops:fleet subscribers', async () => {
    const staff = { sub: 'a1', role: 'admin' } as AuthPayload;
    const verifyStaff = async (t: string) => (t === 'staff-token' ? staff : null);
    const bus = fakeRedisBus();
    const gw = createWsGateway({
      verifyToken: verifyStaff,
      redis: bus.connect(),
      subscriber: bus.connect(),
      authorizeConnection: async () => true,
      kafkaBrokers: ['fake:9092'],
    });
    gateways.push(gw);
    await new Promise<void>((res) => gw.server.listen(0, res));
    const port = (gw.server.address() as { port: number }).port;

    const { ws, next } = await connect(port, '?token=staff-token');
    await next(); // connected
    ws.send(JSON.stringify({ type: 'subscribe', channel: 'ops:fleet' }));
    ws.send(JSON.stringify({ type: 'subscribe', channel: 'user:a1' })); // direct path check
    await new Promise((r) => setTimeout(r, 30));

    // dynamic import of the (mocked) event-bus resolves async — wait for the
    // consumer registration before feeding envelopes
    await vi.waitFor(() => expect(busHandlers.length).toBeGreaterThan(0));

    // channel-less domain event → bridged
    busHandlers[0]!({ event: 'location.ping', data: { riderId: 'r-1', lat: 28.46, lng: 77.03 } });
    const got = JSON.parse(await next()) as { channel: string; event: string; data: unknown };
    expect(got.channel).toBe('ops:fleet');
    expect(got.event).toBe('location.ping');

    // channel-carrying payloads keep flowing through the normal path
    busHandlers[0]!({ channel: 'user:a1', event: 'order.status', data: {} });
    const direct = JSON.parse(await next()) as { channel: string };
    expect(direct.channel).toBe('user:a1');

    // non-fleet channel-less events stay off the wire
    let extra = false;
    ws.on('message', () => {
      extra = true;
    });
    busHandlers[0]!({ event: 'fraud.verdict', data: {} });
    await new Promise((r) => setTimeout(r, 50));
    expect(extra).toBe(false);
    ws.close();
  });
});

describe('subprotocol handshake', () => {
  it('does not echo the token as the selected subprotocol', async () => {
    const { port } = await startGateway(async (t) => (t === 'secret-token' ? { sub: 'u1', role: 'buyer' } as AuthPayload : null));
    const WebSocket = (await import('ws')).WebSocket;
    const ws = new WebSocket(`ws://localhost:${port}`, ['faltu-auth', 'secret-token']);
    await new Promise<void>((resolve, reject) => {
      ws.on('open', () => {
        expect(ws.protocol).toBe('faltu-auth');
        resolve();
      });
      ws.on('error', reject);
    });
    ws.close();
  });
});


describe('explicit ops role authorization', () => {
  it('allows ops to subscribe to order and fleet channels', async () => {
    const ops = { sub: 'ops-1', role: 'ops' } as AuthPayload;
    const verifyOps = async (token: string) => (token === 'ops-token' ? ops : null);
    const { gw, port } = await startGateway(verifyOps);
    const { ws, next } = await connect(port, '?token=ops-token');
    await next(); // connected

    ws.send(JSON.stringify({ type: 'subscribe', channel: 'ops:orders' }));
    ws.send(JSON.stringify({ type: 'subscribe', channel: 'ops:fleet' }));
    await new Promise((resolve) => setTimeout(resolve, 30));

    gw.broadcast({ channel: 'ops:orders', event: 'order.status', data: { orderId: 'o-1' } });
    expect(JSON.parse(await next())).toMatchObject({ channel: 'ops:orders', event: 'order.status' });

    gw.broadcast({ channel: 'ops:fleet', event: 'location.ping', data: { riderId: 'r-1' } });
    expect(JSON.parse(await next())).toMatchObject({ channel: 'ops:fleet', event: 'location.ping' });
    ws.close();
  });
});


describe('live authorization checks', () => {
  it('requires live authorization and bounds the polling/timeout to the documented revocation SLA', () => {
    const bus = fakeRedisBus();
    expect(() => createWsGateway({
      redis: bus.connect(),
      subscriber: bus.connect(),
    } as never)).toThrow('createWsGateway requires authorizeConnection');

    const zeroIntervalBus = fakeRedisBus();
    expect(() => createWsGateway({
      redis: zeroIntervalBus.connect(),
      subscriber: zeroIntervalBus.connect(),
      authorizeConnection: async () => true,
      authorizationCheckMs: 0,
    })).toThrow('authorizationCheckMs must be an integer from 1 to 3000');

    const longIntervalBus = fakeRedisBus();
    expect(() => createWsGateway({
      redis: longIntervalBus.connect(),
      subscriber: longIntervalBus.connect(),
      authorizeConnection: async () => true,
      authorizationCheckMs: 3001,
    })).toThrow('authorizationCheckMs must be an integer from 1 to 3000');

    const longTimeoutBus = fakeRedisBus();
    expect(() => createWsGateway({
      redis: longTimeoutBus.connect(),
      subscriber: longTimeoutBus.connect(),
      authorizeConnection: async () => true,
      authorizationTimeoutMs: 1501,
    })).toThrow('authorizationTimeoutMs must be an integer from 1 to 1500');
  });

  const liveUser = {
    sub: 'user-1', role: 'buyer', jti: 'family-1', sessionId: 'session-hash-1',
  } as AuthPayload;

  it('rejects a valid token when the live entitlement check denies it', async () => {
    const { port } = await startGateway(async () => liveUser, {
      authorizeConnection: async () => false,
    });
    const { ws } = await connect(port, '?token=good-token');
    expect(await closeCode(ws)).toBe(4001);
  });

  it('disconnects an established socket when its session entitlement is revoked', async () => {
    let authorized = true;
    const { gw, port } = await startGateway(async () => liveUser, {
      authorizeConnection: async () => authorized,
      authorizationCheckMs: 20,
      authorizationTimeoutMs: 50,
    });
    const { ws, next } = await connect(port, '?token=good-token');
    const connected = JSON.parse(await next()) as { type?: string };
    expect(connected.type).toBe('connected');
    ws.send(JSON.stringify({ type: 'subscribe', channel: 'user:user-1' }));
    await new Promise((resolve) => setTimeout(resolve, 20));

    authorized = false;
    expect(await closeCode(ws)).toBe(4001);
    const health = await fetch(`http://127.0.0.1:${port}/health`);
    expect((await health.json() as { connections: number }).connections).toBe(0);

    const reconnect = await connect(port, '?token=good-token');
    expect(await closeCode(reconnect.ws)).toBe(4001);
    void gw;
  });

  it('revalidates differing restricted claims separately within one session', async () => {
    let changed = false;
    const { port } = await startGateway(async (token) => ({
      ...liveUser, restricted: token === 'restricted-token',
    }), {
      authorizeConnection: async (user) => !changed || user.restricted !== true,
      authorizationCheckMs: 20,
      authorizationTimeoutMs: 50,
    });
    const unrestricted = await connect(port, '?token=good-token');
    const restricted = await connect(port, '?token=restricted-token');
    try {
      await Promise.all([unrestricted.next(), restricted.next()]);
      const revoked = closeCode(restricted.ws);
      changed = true;
      expect(await revoked).toBe(4001);
      expect(unrestricted.ws.readyState).toBe(WebSocket.OPEN);
      const health = await fetch(`http://127.0.0.1:${port}/health`);
      expect((await health.json() as { connections: number }).connections).toBe(1);
    } finally {
      unrestricted.ws.close();
      restricted.ws.close();
    }
  });

  it('fails closed when a live authorization check throws', async () => {
    let checks = 0;
    const { port } = await startGateway(async () => liveUser, {
      authorizeConnection: async () => {
        checks += 1;
        if (checks > 1) throw new Error('database unavailable');
        return true;
      },
      authorizationCheckMs: 20,
      authorizationTimeoutMs: 50,
    });
    const { ws, next } = await connect(port, '?token=good-token');
    expect(JSON.parse(await next())).toMatchObject({ type: 'connected' });
    expect(await closeCode(ws)).toBe(4001);
  });
});
