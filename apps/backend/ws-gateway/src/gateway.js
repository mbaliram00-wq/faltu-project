import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { verifyToken } from '@faltu/utils/auth';
import { FLEET_OPS_EVENTS, OPS_FLEET_CHANNEL, WS_BROADCAST_CHANNEL, userChannel, } from '@faltu/utils/ws-channels';
const DEFAULT_ALLOWED_ORIGINS = [
    // Native clients on loopback (adb reverse): okhttp emits the WS host as
    // Origin, e.g. `http://localhost:3001` (and bare `http://localhost` for
    // default ports), so allow the gateway port itself.
    'http://localhost',
    'http://127.0.0.1',
    'http://localhost:3001',
    'http://127.0.0.1:3001',
    ...[
        5173, 5174, 5175, 5176, 5177, 5178, 5179, 5180, 5181,
    ].flatMap((p) => [`http://localhost:${p}`, `http://127.0.0.1:${p}`]),
];
/** Default: ping every 30s; terminate sockets that miss 2 pongs. */
const DEFAULT_HEARTBEAT_MS = 30_000;
const HEARTBEAT_MISS_LIMIT = 2;
/** Only the user's own channel is subscribable (user:{id} fan-out). */
function isOwnChannel(sub, channel) {
    return channel === userChannel(sub);
}
/**
 * Internal roles may subscribe to shared `ops:*` fan-out channels (order
 * transitions etc.). Buyers are limited to their own channel.
 *
 * ponytail: partner/supplier see the platform-wide order firehose — fine for
 * stage-1 staff consoles; per-store channels (store:{id}) when real partners
 * onboard.
 */
export const OPS_CHANNEL_ROLES = new Set([
    'admin',
    'ops',
    'manager',
    'support',
    'picker',
    'store',
    'kitchen',
    'partner',
    'supplier',
]);
function canSubscribe(role, sub, channel) {
    if (isOwnChannel(sub, channel))
        return true;
    return channel.startsWith('ops:') && channelRoles(channel).has(role);
}
/**
 * Fleet-ops bridge (REALTIME_OPS_DASHBOARD.md fleet map): channel-less bus
 * events from the location stream ride the ops:fleet fan-out for internal
 * consoles. Everything else without a channel stays off the wire.
 */
/**
 * Fleet-ops bridge (REALTIME_OPS_DASHBOARD.md fleet map): channel-less bus
 * events from the location stream ride the ops:fleet fan-out for internal
 * consoles. Everything else without a channel stays off the wire.
 */
export function fleetOpsChannel(event) {
    return typeof event === 'string' && FLEET_OPS_EVENTS.has(event) ? OPS_FLEET_CHANNEL : null;
}
/**
 * ops:fleet carries live rider GPS (surveillance-grade telemetry) — a tighter
 * circle than the general ops:* firehose: no partner/supplier/store roles.
 */
const FLEET_CHANNEL_ROLES = new Set(['admin', 'ops', 'support', 'manager']);
function channelRoles(channel) {
    return channel === OPS_FLEET_CHANNEL ? FLEET_CHANNEL_ROLES : OPS_CHANNEL_ROLES;
}
export function createWsGateway(opts) {
    const verify = opts.verifyToken ?? ((t) => verifyToken(t));
    const redis = opts.redis;
    const subscriber = opts.subscriber;
    const subs = new Map();
    const kafkaConsumers = new Set();
    const allowedOrigins = new Set(opts.allowedOrigins ?? DEFAULT_ALLOWED_ORIGINS);
    const heartbeatMs = opts.heartbeatMs ?? DEFAULT_HEARTBEAT_MS;
    /** Per-socket liveness (dead TCP sockets linger in `subs` otherwise). */
    const liveness = new WeakMap();
    function dropConnection(conn) {
        const set = subs.get(conn.userId);
        set?.delete(conn);
        if (set && set.size === 0)
            subs.delete(conn.userId);
    }
    if (heartbeatMs > 0) {
        const hb = setInterval(() => {
            for (const set of subs.values()) {
                for (const conn of set) {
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
        hb.unref();
    }
    function fanout(payload) {
        for (const s of subs.values()) {
            for (const conn of s) {
                if (conn.channels.has(payload.channel)) {
                    conn.ws.send(JSON.stringify(payload));
                }
            }
        }
    }
    void subscriber.subscribe(WS_BROADCAST_CHANNEL);
    subscriber.on('message', (channel, message) => {
        if (channel !== WS_BROADCAST_CHANNEL)
            return;
        let payload;
        try {
            payload = JSON.parse(message);
        }
        catch {
            return; // malformed pub/sub payload — skip, never crash the fan-out
        }
        fanout(payload);
    });
    if (opts.kafkaBrokers?.length) {
        // Kafka mirror (Redpanda): consume faltu.events in addition to Redis.
        void import('@faltu/modules/event-bus').then(({ createBusConsumer, BUS_TOPIC }) => {
            const testGroupId = opts.kafkaConsumerGroupId ?? process.env.KAFKA_CONSUMER_GROUP_ID ?? 'faltu-ws-gateway';
            kafkaConsumers.add(createBusConsumer(opts.kafkaBrokers, testGroupId, BUS_TOPIC, (value) => {
                const payload = value;
                if (payload && typeof payload.channel === 'string') {
                    fanout(payload);
                    return;
                }
                // Fleet-ops bridge: location stream events carry no channel.
                const mapped = fleetOpsChannel(payload?.event);
                if (payload && mapped) {
                    fanout({ channel: mapped, event: payload.event, data: payload.data });
                }
            }));
        });
    }
    const server = createServer((req, res) => {
        if (req.url === '/health' || req.url?.startsWith('/health?')) {
            // Ops consoles poll this cross-origin (admin-web :5173 → :3001); the
            // payload is non-sensitive operational data.
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
                status: 'ok',
                connections: [...subs.values()].reduce((n, s) => n + s.size, 0),
                uptime: String(process.uptime()),
            }));
            return;
        }
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Not found' } }));
    });
    const wss = new WebSocketServer({ server });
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
        const pending = [];
        let authed = false;
        let subState = null;
        ws.on('message', (event) => {
            let msg;
            try {
                msg = JSON.parse(event.toString());
            }
            catch {
                return; // malformed client message — ignore, keep the socket
            }
            if (authed && subState)
                applyMessage(subState, msg);
            else if (pending.length < 32)
                pending.push(msg);
        });
        void authenticate(req.url ?? '', verify).then((user) => {
            if (!user || ws.readyState !== WebSocket.OPEN) {
                ws.close(4001, 'unauthorized');
                return;
            }
            const sub = user.sub;
            const state = { userId: sub, role: user.role ?? 'buyer', channels: new Set(), ws };
            subState = state;
            for (const msg of pending.splice(0)) {
                applyMessage(state, msg);
            }
            authed = true;
            ws.on('close', () => {
                dropConnection(state);
            });
            if (!subs.has(sub))
                subs.set(sub, new Set());
            subs.get(sub).add(state);
            ws.send(JSON.stringify({ type: 'connected', userId: sub }));
        });
    });
    return {
        server,
        broadcast(payload) {
            void redis.publish(WS_BROADCAST_CHANNEL, JSON.stringify(payload));
        },
        sendToUser(userId, payload) {
            for (const conn of subs.get(userId) ?? []) {
                conn.ws.send(JSON.stringify(payload));
            }
        },
        async close() {
            wss.close();
            await Promise.all([...kafkaConsumers].map((c) => c.close()));
            await new Promise((resolve) => server.close(() => resolve()));
        },
    };
}
function applyMessage(subState, msg) {
    if (msg.type === 'subscribe' && msg.channel && canSubscribe(subState.role, subState.userId, msg.channel)) {
        subState.channels.add(msg.channel);
    }
    if (msg.type === 'unsubscribe' && msg.channel) {
        subState.channels.delete(msg.channel);
    }
}
async function authenticate(url, verify) {
    const token = parseQuery(url, 'token');
    if (!token)
        return null;
    const user = await verify(token);
    if (!user || !user.sub)
        return null;
    return user;
}
function parseQuery(url, key) {
    const m = url.match(new RegExp(`[?&]${key}=([^&]+)`));
    return m ? decodeURIComponent(m[1]) : null;
}
//# sourceMappingURL=gateway.js.map