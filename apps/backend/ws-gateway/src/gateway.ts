import { createServer, type IncomingMessage as HttpIncomingMessage } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import type { AuthPayload } from '@faltu/utils/auth';
import {
  FLEET_OPS_EVENTS,
  OPS_FLEET_CHANNEL,
  OPS_ORDERS_CHANNEL,
  WS_BROADCAST_CHANNEL,
  userChannel,
} from '@faltu/utils/ws-channels';

interface Subscription {
  userId: string;
  role: string;
  auth: AuthPayload;
  storeId?: string;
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
  /** Required live session and database entitlement check; errors are treated as denial. */
  authorizeConnection: (user: AuthPayload) => Promise<boolean>;
  /** Maximum interval between live entitlement checks. Defaults to 3 seconds. */
  authorizationCheckMs?: number;
  /** Slow authorization reads fail closed after this duration. Defaults to 1.5 seconds. */
  authorizationTimeoutMs?: number;
  /** Publish surface — `broadcast()` publishes here. ioredis: subscriber mode rejects publish, so this must be a separate connection. */
  redis: RedisLike;
  /** Subscriber surface — subscribes to `ws:broadcast`. ioredis: must be its own connection (see above). */
  subscriber: RedisLike;
  /** Optional Kafka/Redpanda mirror consumer (roadmap 126): set brokers to consume `faltu.events` in addition to Redis. */
  kafkaBrokers?: string[];
  /** Kafka consumer group id (roadmap 126). Defaults to env KAFKA_CONSUMER_GROUP_ID or 'faltu-ws-gateway'. */
  kafkaConsumerGroupId?: string;
  /** Browser origins allowed on the WS handshake (Origin header). Connections
   * with a mismatched Origin are rejected with close code 1008; clients that
   * send no Origin (native/non-browser) are allowed. Default: localhost dev ports. */
  allowedOrigins?: string[];
  /** Heartbeat interval in ms (ping). Sockets missing 2 pongs are terminated. 0 disables. */
  heartbeatMs?: number;
}

const DEFAULT_ALLOWED_ORIGINS = [
  // Native clients on loopback (adb reverse): okhttp emits the WS host as
  // Origin, e.g. `http://localhost:3001` (and bare `http://localhost` for
  // default ports), so allow the gateway port itself.
  'http://localhost',
  'http://127.0.0.1',
  'http://localhost:3001',
  'http://127.0.0.1:3001',
  ...[
    5173, 5174, 5175, 5176, 5177, 5178, 5179, 5180, 5181, 5182,
  ].flatMap((p) => [`http://localhost:${p}`, `http://127.0.0.1:${p}`]),
];

/** Default: ping every 30s; terminate sockets that miss 2 pongs. */
const DEFAULT_HEARTBEAT_MS = 30_000;
const HEARTBEAT_MISS_LIMIT = 2;

export interface WsGateway {
  server: ReturnType<typeof createServer>;
  broadcast(payload: EventPayload): void;
  sendToUser(userId: string, payload: EventPayload): void;
  close(): Promise<void>;
}

/** Only the user's own channel is subscribable (user:{id} fan-out). */
function isOwnChannel(sub: string, channel: string): boolean {
  return channel === userChannel(sub);
}

/**
 * Only internal operational roles receive unscoped order and fleet events.
 * Store consoles retain the existing ops:orders subscription, but the fan-out
 * path enforces the JWT's validated storeId against each order event.
 */
export const OPS_CHANNEL_ROLES = new Set(['admin', 'ops', 'support']);
const STORE_ORDER_CHANNEL_ROLES = new Set(['manager', 'picker', 'kitchen', 'partner', 'supplier']);
const FLEET_CHANNEL_ROLES = new Set(['admin', 'ops', 'support']);

function canSubscribe(role: string, sub: string, channel: string, storeId?: string): boolean {
  if (isOwnChannel(sub, channel)) return true;
  if (channel === OPS_ORDERS_CHANNEL) {
    return OPS_CHANNEL_ROLES.has(role) || (STORE_ORDER_CHANNEL_ROLES.has(role) && Boolean(storeId));
  }
  if (channel === OPS_FLEET_CHANNEL) return FLEET_CHANNEL_ROLES.has(role);
  // Fail closed for unrecognized shared channels; a role allowlist is not a wildcard.
  return false;
}

function canReceive(payload: EventPayload, conn: Subscription): boolean {
  if (!conn.channels.has(payload.channel)) return false;
  if (payload.channel !== OPS_ORDERS_CHANNEL || OPS_CHANNEL_ROLES.has(conn.role)) return true;
  if (!STORE_ORDER_CHANNEL_ROLES.has(conn.role) || !conn.storeId) return false;
  if (!payload.data || typeof payload.data !== 'object' || Array.isArray(payload.data)) return false;
  return (payload.data as Record<string, unknown>).storeId === conn.storeId;
}

/**
 * Fleet-ops bridge (REALTIME_OPS_DASHBOARD.md fleet map): channel-less bus
 * events from the location stream ride the ops:fleet fan-out for internal
 * consoles. Everything else without a channel stays off the wire.
 */
export function fleetOpsChannel(event: unknown): string | null {
  return typeof event === 'string' && FLEET_OPS_EVENTS.has(event) ? OPS_FLEET_CHANNEL : null;
}

export function createWsGateway(opts: WsGatewayOptions): WsGateway {
  if (typeof opts.authorizeConnection !== 'function') {
    throw new Error('createWsGateway requires authorizeConnection for live session and entitlement checks');
  }
  const verify = opts.verifyToken ?? (async () => null);
  const redis = opts.redis;
  const subscriber = opts.subscriber;
  const subs = new Map<string, Set<Subscription>>();
  const kafkaConsumers = new Set<{ close(): Promise<void> }>();
  const allowedOrigins = new Set(opts.allowedOrigins ?? DEFAULT_ALLOWED_ORIGINS);
  const heartbeatMs = opts.heartbeatMs ?? DEFAULT_HEARTBEAT_MS;
  const authorizationCheckMs = opts.authorizationCheckMs ?? 3_000;
  const authorizationTimeoutMs = opts.authorizationTimeoutMs ?? 1_500;
  if (!Number.isInteger(authorizationCheckMs) || authorizationCheckMs < 1 || authorizationCheckMs > 3_000) {
    throw new Error('authorizationCheckMs must be an integer from 1 to 3000');
  }
  if (!Number.isInteger(authorizationTimeoutMs) || authorizationTimeoutMs < 1 || authorizationTimeoutMs > 1_500) {
    throw new Error('authorizationTimeoutMs must be an integer from 1 to 1500');
  }
  let authorizationCheckRunning = false;
  const authorize = async (user: AuthPayload): Promise<boolean> => {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        opts.authorizeConnection(user).then((allowed) => allowed === true, () => false),
        new Promise<boolean>((resolve) => {
          timeout = setTimeout(() => resolve(false), authorizationTimeoutMs);
        }),
      ]);
    } finally {
      if (timeout) clearTimeout(timeout);
    }
  };

  /** Per-socket liveness (dead TCP sockets linger in `subs` otherwise). */
  const liveness = new WeakMap<WebSocket, { missedPongs: number }>();

  function dropConnection(conn: Subscription): void {
    const set = subs.get(conn.userId);
    set?.delete(conn);
    if (set && set.size === 0) subs.delete(conn.userId);
  }

  function revokeConnection(conn: Subscription): void {
    // Remove it from every fan-out path before beginning the close handshake.
    dropConnection(conn);
    if (conn.ws.readyState === WebSocket.OPEN) {
      conn.ws.close(4001, 'authorization revoked');
    } else if (conn.ws.readyState === WebSocket.CONNECTING) {
      conn.ws.terminate();
    }
  }

  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let closing = false;
  let closePromise: Promise<void> | undefined;
  if (heartbeatMs > 0) {
    heartbeat = setInterval(() => {
      for (const set of subs.values()) {
        for (const conn of set) {
          if (conn.ws.readyState !== WebSocket.OPEN) {
            dropConnection(conn);
            continue;
          }
          const state = liveness.get(conn.ws) ?? { missedPongs: 0 };
          if (state.missedPongs >= HEARTBEAT_MISS_LIMIT) {
            // ponytail: direct cleanup + terminate — no close handshake wait,
            // the peer is unreachable anyway.
            dropConnection(conn);
            conn.ws.terminate();
            continue;
          }
          state.missedPongs += 1;
          liveness.set(conn.ws, state);
          conn.ws.ping();
        }
      }
    }, heartbeatMs);
    heartbeat.unref();
  }

  const authorizationTimer = setInterval(() => {
    void (async () => {
      if (closing || authorizationCheckRunning) return;
      authorizationCheckRunning = true;
      try {
        // One DB/Redis check per opaque session, not per browser tab/socket.
        const sessions = new Map<string, Subscription[]>();
        for (const connections of subs.values()) {
          for (const conn of connections) {
            const sessionId = conn.auth.sessionId;
            if (!sessionId) {
              revokeConnection(conn);
              continue;
            }
            // Keep old tabs separate when claims change under a shared session family.
            const identityKey = JSON.stringify([
              sessionId,
              conn.auth.sub,
              conn.auth.role,
              conn.auth.storeId ?? null,
              conn.auth.jti ?? null,
              conn.auth.restricted === true,
            ]);
            const group = sessions.get(identityKey) ?? [];
            group.push(conn);
            sessions.set(identityKey, group);
          }
        }
        await Promise.all(
          [...sessions.values()].map(async (connections) => {
            const representative = connections[0]!;
            try {
              if (!(await authorize(representative.auth))) {
                for (const conn of connections) revokeConnection(conn);
              }
            } catch {
              // Database/Redis uncertainty is not authorization. Fail closed.
              for (const conn of connections) revokeConnection(conn);
            }
          }),
        );
      } finally {
        authorizationCheckRunning = false;
      }
    })();
  }, authorizationCheckMs);
  authorizationTimer.unref?.();

  function fanout(payload: EventPayload): void {
    if (closing) return;
    for (const s of subs.values()) {
      for (const conn of s) {
        if (conn.ws.readyState === WebSocket.OPEN && canReceive(payload, conn)) {
          conn.ws.send(JSON.stringify(payload));
        }
      }
    }
  }

  void subscriber.subscribe(WS_BROADCAST_CHANNEL);

  subscriber.on('message', (channel: string, message: string) => {
    if (channel !== WS_BROADCAST_CHANNEL) return;
    let payload: EventPayload;
    try {
      payload = JSON.parse(message) as EventPayload;
    } catch {
      return; // malformed pub/sub payload — skip, never crash the fan-out
    }
    if (!payload || typeof payload.channel !== 'string' || typeof payload.event !== 'string') return;
    fanout(payload);
  });

  if (opts.kafkaBrokers?.length) {
    // Kafka mirror (Redpanda): consume faltu.events in addition to Redis.
    void import('@faltu/modules/event-bus').then(({ createBusConsumer, BUS_TOPIC }) => {
      if (closing) return;
      const testGroupId =
        opts.kafkaConsumerGroupId ?? process.env.KAFKA_CONSUMER_GROUP_ID ?? 'faltu-ws-gateway';
      kafkaConsumers.add(
        createBusConsumer(opts.kafkaBrokers!, testGroupId, BUS_TOPIC, (value) => {
          const payload = value as EventPayload;
          if (payload && typeof payload.channel === 'string' && typeof payload.event === 'string') {
            fanout(payload);
            return;
          }
          // Fleet-ops bridge: location stream events carry no channel.
          const mapped = fleetOpsChannel(payload?.event);
          if (payload && mapped) {
            fanout({ channel: mapped, event: payload.event, data: payload.data });
          }
        }),
      );
    });
  }

  const server = createServer((req, res) => {
    if (req.url === '/health' || req.url?.startsWith('/health?')) {
      // Ops consoles poll this cross-origin (admin-web :5173 → :3001); the
      // payload is non-sensitive operational data.
      res.setHeader('Access-Control-Allow-Origin', '*');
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

  const wss = new WebSocketServer({
    server,
    // Token subprotocol (`faltu-auth,<token>`) keeps the JWT out of proxy/LB
    // URL logs; the query param stays accepted for older clients. The selected
    // protocol must be echoed or browsers drop the handshake.
    handleProtocols: (protocols: Set<string>): string | false => {
      // Select the fixed protocol name, never the token. The token is extracted
      // from the header in authenticate(). Echoing the token back would leak it
      // into browser ws.protocol and potentially into logs.
      if (protocols.has('faltu-auth')) return 'faltu-auth';
      return false; // no subprotocol offered → ws replies without one (query path)
    },
  });

  wss.on('connection', (ws, req) => {
    // Origin allowlist: browser WS handshakes carry Origin; reject mismatches
    // before auth (close 1008 = policy violation). No Origin (native clients)
    // is allowed through.
    const origin = req.headers['origin'];
    if (origin && !allowedOrigins.has(origin)) {
      // Echo the rejected origin — it lands in client close logs and makes
      // native-client allowlisting self-diagnosing.
      ws.close(1008, `origin not allowed: ${origin}`.slice(0, 120));
      return;
    }

    ws.on('pong', () => {
      liveness.set(ws, { missedPongs: 0 });
    });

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
      if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return;
      if (typeof msg.type !== 'string' || typeof msg.channel !== 'string') return;
      if (authed && subState) applyMessage(subState, msg);
      else if (pending.length < 32) pending.push(msg);
    });

    void authenticate(req, verify, authorize).then((user) => {
      if (closing || !user || ws.readyState !== WebSocket.OPEN) {
        ws.close(4001, 'unauthorized');
        return;
      }
      const sub = user.sub;
      const state: Subscription = { userId: sub, role: user.role ?? 'buyer', storeId: user.storeId, auth: user, channels: new Set(), ws };
      subState = state;
      for (const msg of pending.splice(0)) {
        applyMessage(state, msg);
      }
      authed = true;

      ws.on('close', () => {
        dropConnection(state);
      });
      if (!subs.has(sub)) subs.set(sub, new Set());
      subs.get(sub)!.add(state);
      ws.send(JSON.stringify({ type: 'connected', userId: sub }));
    });
  });

  return {
    server,
    broadcast(payload: EventPayload): void {
      void redis.publish(WS_BROADCAST_CHANNEL, JSON.stringify(payload));
    },
    sendToUser(userId: string, payload: EventPayload): void {
      if (closing) return;
      for (const conn of subs.get(userId) ?? []) {
        if (conn.ws.readyState === WebSocket.OPEN) conn.ws.send(JSON.stringify(payload));
      }
    },
    close(): Promise<void> {
      if (closePromise) return closePromise;
      closing = true;
      clearInterval(authorizationTimer);
      if (heartbeat) clearInterval(heartbeat);
      // Stop accepting sockets and terminate upgraded connections; closing the
      // HTTP listener alone does not close WebSocket clients.
      closePromise = (async () => {
        const wsClosed = new Promise<void>((resolve) => wss.close(() => resolve()));
        for (const socket of wss.clients) socket.terminate();
        subs.clear();
        const httpClosed = new Promise<void>((resolve) => server.close(() => resolve()));
        await Promise.all([wsClosed, httpClosed, ...[...kafkaConsumers].map((c) => c.close())]);
      })();
      return closePromise;
    },
  };
}

function applyMessage(subState: Subscription, msg: IncomingMessage): void {
  if (msg.type === 'subscribe' && msg.channel) {
    if (canSubscribe(subState.role, subState.userId, msg.channel, subState.storeId)) {
      subState.channels.add(msg.channel);
      subState.ws.send(JSON.stringify({ type: 'subscribed', channel: msg.channel }));
    } else {
      subState.ws.send(JSON.stringify({
        type: 'subscription_denied',
        channel: msg.channel,
        reason: 'not_allowed',
      }));
    }
  }
  if (msg.type === 'unsubscribe' && msg.channel) {
    subState.channels.delete(msg.channel);
    subState.ws.send(JSON.stringify({ type: 'unsubscribed', channel: msg.channel }));
  }
}

async function authenticate(
  req: HttpIncomingMessage,
  verify: (token: string) => Promise<AuthPayload | null>,
  authorize: (user: AuthPayload) => Promise<boolean>,
): Promise<AuthPayload | null> {
  const proto = String(req.headers['sec-websocket-protocol'] ?? '');
  const parts = proto.split(',').map((p) => p.trim()).filter(Boolean);
  // `faltu-auth,<token>` — the token itself rides as the second subprotocol.
  try {
    const token =
      parts[0] === 'faltu-auth' && parts[1] ? parts[1]! : parseQuery(req.url ?? '', 'token');
    if (!token) return null;
    const user = await verify(token);
    if (!user || !user.sub) return null;
    if (!(await authorize(user))) return null;
    return user;
  } catch {
    // Redis/database errors during authorization must reject the handshake.
    return null;
  }
}

function parseQuery(url: string, key: string): string | null {
  const m = url.match(new RegExp(`[?&]${key}=([^&]+)`));
  return m ? decodeURIComponent(m[1]!) : null;
}
