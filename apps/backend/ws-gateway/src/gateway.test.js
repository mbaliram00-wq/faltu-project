import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { WebSocket } from 'ws';
import { createWsGateway, fleetOpsChannel } from './gateway.js';
// Kafka/Redpanda mirror fake — captures the onMessage callback the gateway
// registers so tests can inject bus envelopes.
const busHandlers = [];
vi.mock('@faltu/modules/event-bus', () => ({
    BUS_TOPIC: 'faltu.events',
    createBusConsumer: (_brokers, _groupId, _topic, onMessage) => {
        busHandlers.push(onMessage);
        return { close: async () => { } };
    },
}));
const gateways = [];
async function startGateway(verifyToken, opts = {}) {
    const bus = fakeRedisBus();
    const gw = createWsGateway({
        verifyToken,
        redis: bus.connect(),
        subscriber: bus.connect(),
        allowedOrigins: opts.allowedOrigins,
        heartbeatMs: opts.heartbeatMs,
    });
    gateways.push(gw);
    await new Promise((res) => gw.server.listen(0, res));
    const addr = gw.server.address();
    return { gw, port: addr.port };
}
/** Models ioredis: connections share a channel bus, but a connection in
 * subscriber mode rejects PUBLISH — guards against collapsing pub+sub onto one
 * connection (the old code's fatal regression). */
function fakeRedisBus() {
    const subs = new Map();
    return {
        connect() {
            let subscribed = false;
            return {
                subscribe(ch) {
                    subscribed = true;
                    if (!subs.has(ch))
                        subs.set(ch, new Set());
                },
                on(_ev, cb) {
                    (subs.get('ws:broadcast') ?? subs.set('ws:broadcast', new Set()).get('ws:broadcast')).add(cb);
                },
                async publish(ch, msg) {
                    if (subscribed)
                        throw new Error('Connection in subscriber mode, only subscriber commands may be used');
                    const cbs = subs.get(ch);
                    if (cbs)
                        for (const cb of cbs)
                            cb(ch, msg);
                    return cbs?.size ?? 0;
                },
            };
        },
    };
}
function connect(port, qs, headers) {
    return new Promise((resolve, reject) => {
        const queue = [];
        const waiters = [];
        const ws = new WebSocket(`ws://127.0.0.1:${port}${qs}`, { headers });
        ws.on('message', (d) => {
            const m = String(d);
            const w = waiters.shift();
            if (w)
                w(m);
            else
                queue.push(m);
        });
        ws.on('open', () => resolve({
            ws,
            next: () => queue.length > 0
                ? Promise.resolve(queue.shift())
                : new Promise((r) => waiters.push(r)),
        }));
        ws.on('error', reject);
    });
}
async function closeCode(ws) {
    return new Promise((resolve) => {
        ws.on('close', (code) => resolve(code));
        if (ws.readyState === WebSocket.CLOSED)
            resolve(1006);
    });
}
const valid = { sub: 'u1', role: 'buyer' };
const verifyValid = async (t) => (t === 'good-token' ? valid : null);
afterEach(() => {
    for (const gw of gateways.splice(0))
        gw.close();
});
describe('ws-gateway', () => {
    it('serves /health with connection count', async () => {
        const { gw, port } = await startGateway(verifyValid);
        const res = await fetch(`http://127.0.0.1:${port}/health`);
        expect(res.status).toBe(200);
        // ops consoles poll cross-origin from the Vite dev ports
        expect(res.headers.get('access-control-allow-origin')).toBe('*');
        const body = (await res.json());
        expect(body.status).toBe('ok');
        expect(body.connections).toBe(0);
        void gw;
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
        const msg = JSON.parse(await next());
        expect(msg).toEqual({ type: 'connected', userId: 'u1' });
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
        const got = JSON.parse(await next());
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
        const got = JSON.parse(await next());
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
        const got = JSON.parse(await next());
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
        const got = JSON.parse(await next());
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
        const ga = JSON.parse(await a.next());
        const gb = JSON.parse(await b.next());
        expect(ga.data.orderId).toBe('both');
        expect(gb.data.orderId).toBe('both');
        a.ws.close();
        await new Promise((r) => setTimeout(r, 30));
        gw.sendToUser('u1', { channel: 'user:u1', event: 'order.status', data: { orderId: 'survivor' } });
        const gb2 = JSON.parse(await b.next());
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
    it('rejects a connection with a disallowed Origin (1008)', async () => {
        const { port } = await startGateway(verifyValid, { allowedOrigins: ['http://localhost:5173'] });
        const { ws } = await connect(port, '?token=good-token', { Origin: 'https://evil.example' });
        expect(await closeCode(ws)).toBe(1008);
    });
    it('accepts an allowed Origin', async () => {
        const { port } = await startGateway(verifyValid, { allowedOrigins: ['http://localhost:5173'] });
        const { ws, next } = await connect(port, '?token=good-token', { Origin: 'http://localhost:5173' });
        const msg = JSON.parse(await next());
        expect(msg.type).toBe('connected');
        ws.close();
    });
    it('accepts clients without an Origin header (native apps)', async () => {
        const { port } = await startGateway(verifyValid, { allowedOrigins: ['http://localhost:5173'] });
        const { ws, next } = await connect(port, '?token=good-token');
        const msg = JSON.parse(await next());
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
        ws._socket?.pause();
        await new Promise((r) => setTimeout(r, 250));
        const res = await fetch(`http://127.0.0.1:${port}/health`);
        const body = (await res.json());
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
        const body = (await res.json());
        expect(body.connections).toBe(1);
        ws.close();
        void gw;
    });
});
describe('ops channel authorization (role-scoped shared channels)', () => {
    const staff = { sub: 'a1', role: 'admin' };
    const verifyStaff = async (t) => (t === 'staff-token' ? staff : null);
    beforeEach(() => {
        busHandlers.length = 0;
    });
    it('staff role subscribes to ops:* and receives broadcasts on it', async () => {
        const { gw, port } = await startGateway(verifyStaff);
        const { ws, next } = await connect(port, '?token=staff-token');
        await next(); // connected
        ws.send(JSON.stringify({ type: 'subscribe', channel: 'ops:orders' }));
        await new Promise((r) => setTimeout(r, 30));
        const payload = { channel: 'ops:orders', event: 'order.status', data: { orderId: 'o1' } };
        gw.broadcast(payload);
        const got = JSON.parse(await next());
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
    it('ops:fleet is tighter than ops:* — live rider GPS stays off partner/supplier sockets', async () => {
        // partner IS in OPS_CHANNEL_ROLES (ops:orders firehose) but must not see GPS
        const partner = { sub: 'p1', role: 'partner' };
        const manager = { sub: 'm1', role: 'manager' };
        const verifyRole = async (t) => t === 'partner-token' ? partner : t === 'manager-token' ? manager : null;
        const { gw, port } = await startGateway(verifyRole);
        const p = await connect(port, '?token=partner-token');
        await p.next();
        p.ws.send(JSON.stringify({ type: 'subscribe', channel: 'ops:fleet' }));
        p.ws.send(JSON.stringify({ type: 'subscribe', channel: 'ops:orders' }));
        const m = await connect(port, '?token=manager-token');
        await m.next();
        m.ws.send(JSON.stringify({ type: 'subscribe', channel: 'ops:fleet' }));
        await new Promise((r) => setTimeout(r, 30));
        let partnerSawFleet = false;
        p.ws.on('message', (d) => {
            if (String(d).includes('location.ping'))
                partnerSawFleet = true;
        });
        gw.broadcast({
            channel: 'ops:fleet',
            event: 'location.ping',
            data: { riderId: 'r-1', lat: 28.46, lng: 77.03 },
        });
        gw.broadcast({ channel: 'ops:orders', event: 'order.status', data: { orderId: 'o9' } });
        const mgrGot = JSON.parse(await m.next());
        expect(mgrGot.event).toBe('location.ping'); // manager sees the fleet map
        const partnerGot = JSON.parse(await p.next());
        expect(partnerGot).toMatchObject({ channel: 'ops:orders' }); // orders firehose still flows
        await new Promise((r) => setTimeout(r, 40));
        expect(partnerSawFleet).toBe(false);
        p.ws.close();
        m.ws.close();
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
        const staff = { sub: 'a1', role: 'admin' };
        const verifyStaff = async (t) => (t === 'staff-token' ? staff : null);
        const bus = fakeRedisBus();
        const gw = createWsGateway({
            verifyToken: verifyStaff,
            redis: bus.connect(),
            subscriber: bus.connect(),
            kafkaBrokers: ['fake:9092'],
        });
        gateways.push(gw);
        await new Promise((res) => gw.server.listen(0, res));
        const port = gw.server.address().port;
        const { ws, next } = await connect(port, '?token=staff-token');
        await next(); // connected
        ws.send(JSON.stringify({ type: 'subscribe', channel: 'ops:fleet' }));
        ws.send(JSON.stringify({ type: 'subscribe', channel: 'user:a1' })); // direct path check
        await new Promise((r) => setTimeout(r, 30));
        // dynamic import of the (mocked) event-bus resolves async — wait for the
        // consumer registration before feeding envelopes
        await vi.waitFor(() => expect(busHandlers.length).toBeGreaterThan(0));
        // channel-less domain event → bridged
        busHandlers[0]({ event: 'location.ping', data: { riderId: 'r-1', lat: 28.46, lng: 77.03 } });
        const got = JSON.parse(await next());
        expect(got.channel).toBe('ops:fleet');
        expect(got.event).toBe('location.ping');
        // channel-carrying payloads keep flowing through the normal path
        busHandlers[0]({ channel: 'user:a1', event: 'order.status', data: {} });
        const direct = JSON.parse(await next());
        expect(direct.channel).toBe('user:a1');
        // non-fleet channel-less events stay off the wire
        let extra = false;
        ws.on('message', () => {
            extra = true;
        });
        busHandlers[0]({ event: 'fraud.verdict', data: {} });
        await new Promise((r) => setTimeout(r, 50));
        expect(extra).toBe(false);
        ws.close();
    });
});
//# sourceMappingURL=gateway.test.js.map