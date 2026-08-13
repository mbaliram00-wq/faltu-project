import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { verifyToken, type AuthPayload } from '@faltu/utils/auth';

interface Subscription {
  userId: string;
  channels: Set<string>;
  ws: WebSocket;
}

interface EventPayload {
  channel: string;
  event: string;
  data: unknown;
}

interface IncomingMessage {
  type?: string;
  channel?: string;
}

/** Duck-typed Redis surface the gateway needs (real ioredis or test fake). */
interface RedisLike {
  subscribe(channel: string): unknown;
  on(event: 'message', listener: (channel: string, message: string) => void): unknown;
  publish(channel: string, message: string): Promise<unknown>;
}

export interface WsGatewayOptions {
  verifyToken?: (token: string) => Promise<AuthPayload | null>;
  /** Publish surface — `broadcast()` publishes here. ioredis: subscriber mode rejects publish, so this must be a separate connection. */
  redis: RedisLike;
  /** Subscriber surface — subscribes to `ws:broadcast`. ioredis: must be its own connection (see above). */
  subscriber: RedisLike;
  /** Optional Kafka/Redpanda mirror consumer (roadmap 126): set brokers to consume `werone.events` in addition to Redis. */
  kafkaBrokers?: string[];
}

export interface WsGateway {
  server: ReturnType<typeof createServer>;
  broadcast(payload: EventPayload): void;
  sendToUser(userId: string, payload: EventPayload): void;
  close(): Promise<void>;
}

/** Only the user's own channel is subscribable (user:{id} fan-out). */
function isOwnChannel(sub: string, channel: string): boolean {
  return channel === `user:${sub}`;
}

export function createWsGateway(opts: WsGatewayOptions): WsGateway {
  const verify = opts.verifyToken ?? ((t: string) => verifyToken(t));
  const redis = opts.redis;
  const subscriber = opts.subscriber;
  const subs = new Map<string, Set<Subscription>>();
  const kafkaConsumers = new Set<{ close(): Promise<void> }>();

  function fanout(payload: EventPayload): void {
    for (const s of subs.values()) {
      for (const conn of s) {
        if (conn.channels.has(payload.channel)) {
          conn.ws.send(JSON.stringify(payload));
        }
      }
    }
  }

  void subscriber.subscribe('ws:broadcast');

  subscriber.on('message', (channel: string, message: string) => {
    if (channel !== 'ws:broadcast') return;
    let payload: EventPayload;
    try {
      payload = JSON.parse(message) as EventPayload;
    } catch {
      return; // malformed pub/sub payload — skip, never crash the fan-out
    }
    fanout(payload);
  });

  if (opts.kafkaBrokers?.length) {
    // Kafka mirror (Redpanda): consume werone.events in addition to Redis.
    void import('@faltu/modules/event-bus').then(({ createBusConsumer, BUS_TOPIC }) => {
      const testGroupId = process.env.KAFKA_CONSUMER_GROUP_ID ?? 'werone-ws-gateway';
      kafkaConsumers.add(
        createBusConsumer(opts.kafkaBrokers!, testGroupId, BUS_TOPIC, (value) => {
          const payload = value as EventPayload;
          if (payload && typeof payload.channel === 'string') fanout(payload);
        }),
      );
    });
  }

  const server = createServer((req, res) => {
    if (req.url === '/health' || req.url?.startsWith('/health?')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: 'ok',
          connections: [...subs.values()].reduce((n, s) => n + s.size, 0),
          uptime: String(process.uptime()),
        }),
      );
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Not found' } }));
  });

  const wss = new WebSocketServer({ server });

  wss.on('connection', (ws, req) => {
    const pending: IncomingMessage[] = [];
    let authed = false;
    let subState: Subscription | null = null;
    ws.on('message', (event) => {
      let msg: IncomingMessage;
      try {
        msg = JSON.parse(event.toString()) as IncomingMessage;
      } catch {
        return; // malformed client message — ignore, keep the socket
      }
      if (authed && subState) applyMessage(subState, msg);
      else if (pending.length < 32) pending.push(msg);
    });

    void authenticate(req.url ?? '', verify).then((user) => {
      if (!user || ws.readyState !== WebSocket.OPEN) {
        ws.close(4001, 'unauthorized');
        return;
      }
      const sub = user.sub;
      const state: Subscription = { userId: sub, channels: new Set(), ws };
      subState = state;
      for (const msg of pending.splice(0)) {
        applyMessage(state, msg);
      }
      authed = true;

      ws.on('close', () => {
        const set = subs.get(sub);
        set?.delete(state);
        if (set && set.size === 0) subs.delete(sub);
      });
      if (!subs.has(sub)) subs.set(sub, new Set());
      subs.get(sub)!.add(state);
      ws.send(JSON.stringify({ type: 'connected', userId: sub }));
    });
  });

  return {
    server,
    broadcast(payload: EventPayload): void {
      void redis.publish('ws:broadcast', JSON.stringify(payload));
    },
    sendToUser(userId: string, payload: EventPayload): void {
      for (const conn of subs.get(userId) ?? []) {
        conn.ws.send(JSON.stringify(payload));
      }
    },
    async close(): Promise<void> {
      wss.close();
      await Promise.all([...kafkaConsumers].map((c) => c.close()));
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

function applyMessage(subState: Subscription, msg: IncomingMessage): void {
  if (msg.type === 'subscribe' && msg.channel && isOwnChannel(subState.userId, msg.channel)) {
    subState.channels.add(msg.channel);
  }
  if (msg.type === 'unsubscribe' && msg.channel) {
    subState.channels.delete(msg.channel);
  }
}

async function authenticate(
  url: string,
  verify: (token: string) => Promise<AuthPayload | null>,
): Promise<AuthPayload | null> {
  const token = parseQuery(url, 'token');
  if (!token) return null;
  const user = await verify(token);
  if (!user || !user.sub) return null;
  return user;
}

function parseQuery(url: string, key: string): string | null {
  const m = url.match(new RegExp(`[?&]${key}=([^&]+)`));
  return m ? decodeURIComponent(m[1]!) : null;
}
