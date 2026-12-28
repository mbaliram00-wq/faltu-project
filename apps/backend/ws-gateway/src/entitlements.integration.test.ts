/**
 * Real Postgres + Redis proof for live WebSocket entitlement revocation.
 *
 * Run through vitest.integration.ts only. The suite uses the disposable
 * TEST_DATABASE_URL and Redis logical DB configured by that runner.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';

const testDatabaseUrl = process.env['TEST_DATABASE_URL'];
const redisUrl = process.env['REDIS_URL'];

beforeAll(() => {
  if (!testDatabaseUrl || !/test/.test(new URL(testDatabaseUrl).pathname)) {
    throw new Error('ws entitlements integration requires an isolated TEST_DATABASE_URL');
  }
  // The shared integration runner validates TEST_REDIS_URL and sets both URLs
  // to the same dedicated, loopback Redis instance on DB 0.
  if (!redisUrl || redisUrl !== process.env['TEST_REDIS_URL'] || !redisUrl.endsWith('/0')) {
    throw new Error('ws entitlements integration requires the isolated dedicated TEST_REDIS_URL on DB /0');
  }
  process.env['DATABASE_URL'] = testDatabaseUrl;
});

type Fixture = Awaited<ReturnType<typeof createFixture>>;

async function createFixture(
  role: 'picker' | 'partner',
  options: { authorizationCheckMs?: number; authorizationTimeoutMs?: number } = {},
) {
  const [{ prisma }, redisModule, auth, authorization, gatewayModule] = await Promise.all([
    import('@faltu/db'),
    import('ioredis'),
    import('@faltu/utils/auth'),
    import('./authorization.js'),
    import('./gateway.js'),
  ]);
  const Redis = redisModule.Redis;
  const pub = new Redis(redisUrl!);
  const sub = new Redis(redisUrl!);
  const userId = randomUUID();
  const storeId = randomUUID();
  const staffId = randomUUID();
  const user = await prisma.user.create({ data: { id: userId, role } });
  const store = await prisma.store.create({
    data: {
      id: storeId,
      name: 'ws-entitlement-' + storeId,
      ...(role === 'partner' ? { partnerId: userId } : {}),
    },
  });
  if (role === 'picker') {
    await prisma.staff.create({
      data: { id: staffId, storeId, userId, name: 'Integration Picker', role, active: true },
    });
  }

  const sessionKv = {
    get: (key: string) => pub.get(key),
    set: (key: string, value: string, ttlSec: number) => pub.set(key, value, 'EX', ttlSec),
    del: (key: string) => pub.del(key),
  };
  const session = await auth.createSession(sessionKv, { sub: userId, role, storeId });
  const reader = {
    getSessionRecord: (id: string) => pub.get(auth.sessionKey(id)),
    isSessionRevoked: async (jti: string) => (await pub.get(auth.SESSION_REVOKED_PREFIX + jti)) !== null,
    findUser: (id: string) => prisma.user.findUnique({ where: { id }, select: { role: true, deletedAt: true } }),
    hasActiveStaffAssignment: async (id: string, staffRole: string, sid: string) =>
      Boolean(await prisma.staff.findFirst({
        where: { userId: id, role: staffRole, storeId: sid, active: true },
        select: { id: true },
      })),
    ownsStore: async (id: string, sid: string) =>
      Boolean(await prisma.store.findFirst({ where: { id: sid, partnerId: id }, select: { id: true } })),
  };

  // Await the real Redis subscription before connecting test clients.
  await sub.subscribe('ws:broadcast');
  const gateway = gatewayModule.createWsGateway({
    redis: pub,
    subscriber: sub,
    verifyToken: (token: string) => auth.resolveSession(sessionKv, token),
    authorizeConnection: (payload) => authorization.isConnectionAuthorized(payload, reader),
    authorizationCheckMs: options.authorizationCheckMs ?? 25,
    authorizationTimeoutMs: options.authorizationTimeoutMs ?? 1_000,
    heartbeatMs: 0,
  });
  await new Promise<void>((resolve, reject) => {
    gateway.server.once('error', reject);
    gateway.server.listen(0, resolve);
  });
  const address = gateway.server.address();
  if (!address || typeof address === 'string') throw new Error('WebSocket integration gateway did not bind a port');

  let cleaned = false;
  return {
    prisma,
    gateway,
    pub,
    sub,
    token: session.token,
    sessionKey: auth.sessionKey(session.sessionId),
    revocationKey: auth.SESSION_REVOKED_PREFIX + session.sessionId,
    userId,
    storeId,
    staffId,
    port: address.port,
    async cleanup() {
      if (cleaned) return;
      cleaned = true;
      await pub.del(auth.sessionKey(session.sessionId)).catch(() => undefined);
      await pub.del(auth.sessionFamilyKey(session.sessionId)).catch(() => undefined);
      await pub.del(auth.SESSION_REVOKED_PREFIX + session.sessionId).catch(() => undefined);
      await Promise.allSettled([gateway.close(), pub.quit(), sub.quit()]);
      if (role === 'picker') await prisma.staff.deleteMany({ where: { id: staffId } });
      await prisma.store.deleteMany({ where: { id: storeId } });
      await prisma.user.deleteMany({ where: { id: userId } });
    },
  };
}

function openClient(port: number, token: string) {
  const ws = new WebSocket('ws://127.0.0.1:' + port, ['faltu-auth', token]);
  const queue: string[] = [];
  const waiters: ((message: string) => void)[] = [];
  ws.on('message', (data) => {
    const message = String(data);
    const waiter = waiters.shift();
    if (waiter) waiter(message);
    else queue.push(message);
  });
  const opened = new Promise<void>((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
  const nextRaw = (timeoutMs = 2_000): Promise<string> => {
    if (queue.length) return Promise.resolve(queue.shift()!);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for WebSocket message')), timeoutMs);
      waiters.push((message) => {
        clearTimeout(timer);
        resolve(message);
      });
    });
  };
  return {
    ws,
    opened,
    next: async (timeoutMs = 2_000): Promise<string> => {
      while (true) {
        const raw = await nextRaw(timeoutMs);
        const parsed = JSON.parse(raw) as { type?: string };
        if (parsed.type === 'subscribed' || parsed.type === 'subscription_denied' || parsed.type === 'unsubscribed') continue;
        return raw;
      }
    },
    nextRaw,
  };
}

function waitForClose(ws: WebSocket, timeoutMs = 2_000): Promise<{ code: number; reason: string }> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for WebSocket revocation close')), timeoutMs);
    ws.once('close', (code, reason) => {
      clearTimeout(timer);
      resolve({ code, reason: reason.toString() });
    });
  });
}

async function connectScopedClient(fixture: Fixture) {
  const client = openClient(fixture.port, fixture.token);
  await client.opened;
  client.ws.send(JSON.stringify({ type: 'subscribe', channel: 'ops:orders' }));
  // A subscription queued during authentication can be acknowledged before connected.
  const frames = await Promise.all([client.nextRaw(), client.nextRaw()]);
  const handshake: unknown[] = frames.map((frame) => JSON.parse(frame));
  expect(handshake).toContainEqual(expect.objectContaining({ type: 'connected', userId: fixture.userId }));
  expect(handshake).toContainEqual(expect.objectContaining({ type: 'subscribed', channel: 'ops:orders' }));
  fixture.gateway.broadcast({
    channel: 'ops:orders',
    event: 'order.status',
    data: { orderId: 'integration-order', storeId: fixture.storeId },
  });
  const event = JSON.parse(await client.next()) as { event?: string; data?: { storeId?: string } };
  expect(event).toMatchObject({ event: 'order.status', data: { storeId: fixture.storeId } });
  return client;
}

async function expectRevokedAndReconnectDenied(
  fixture: Fixture,
  client: ReturnType<typeof openClient>,
  closed: Promise<{ code: number; reason: string }>,
) {
  const close = await closed;
  expect(close.code).toBe(4001);
  const health = await fetch('http://127.0.0.1:' + fixture.port + '/health');
  expect((await health.json() as { connections: number }).connections).toBe(0);

  const reconnect = openClient(fixture.port, fixture.token);
  const reconnectClosed = waitForClose(reconnect.ws);
  await reconnect.opened;
  const reconnectClose = await reconnectClosed;
  expect(reconnectClose.code).toBe(4001);
}

async function closeClient(client: ReturnType<typeof openClient> | undefined): Promise<void> {
  if (!client || client.ws.readyState === WebSocket.CLOSED) return;
  const closed = waitForClose(client.ws).catch(() => undefined);
  client.ws.close();
  await closed;
}

describe('WebSocket live entitlement revocation (real Postgres + Redis)', () => {
  it('removes an already-connected staff socket when its Staff assignment is deactivated', async () => {
    const fixture = await createFixture('picker');
    let client: ReturnType<typeof openClient> | undefined;
    try {
      client = await connectScopedClient(fixture);
      const revoked = waitForClose(client.ws);
      await fixture.prisma.staff.update({ where: { id: fixture.staffId }, data: { active: false } });
      await expectRevokedAndReconnectDenied(fixture, client, revoked);
    } finally {
      await closeClient(client);
      await fixture.cleanup();
    }
  });

  it('removes an already-connected partner socket when outlet ownership is removed', async () => {
    const fixture = await createFixture('partner');
    let client: ReturnType<typeof openClient> | undefined;
    try {
      client = await connectScopedClient(fixture);
      const revoked = waitForClose(client.ws);
      await fixture.prisma.store.update({ where: { id: fixture.storeId }, data: { partnerId: null } });
      await expectRevokedAndReconnectDenied(fixture, client, revoked);
    } finally {
      await closeClient(client);
      await fixture.cleanup();
    }
  });
  it('removes an already-connected staff socket when its assignment is deleted', async () => {
    const fixture = await createFixture('picker');
    let client: ReturnType<typeof openClient> | undefined;
    try {
      client = await connectScopedClient(fixture);
      const revoked = waitForClose(client.ws);
      await fixture.prisma.staff.delete({ where: { id: fixture.staffId } });
      await expectRevokedAndReconnectDenied(fixture, client, revoked);
    } finally {
      await closeClient(client);
      await fixture.cleanup();
    }
  });

  it('removes an already-connected staff socket when its assignment role changes', async () => {
    const fixture = await createFixture('picker');
    let client: ReturnType<typeof openClient> | undefined;
    try {
      client = await connectScopedClient(fixture);
      const revoked = waitForClose(client.ws);
      await fixture.prisma.staff.update({
        where: { id: fixture.staffId },
        data: { role: 'manager' },
      });
      await expectRevokedAndReconnectDenied(fixture, client, revoked);
    } finally {
      await closeClient(client);
      await fixture.cleanup();
    }
  });

  it('removes an already-connected staff socket when its assignment moves to another store', async () => {
    const fixture = await createFixture('picker');
    const otherStoreId = randomUUID();
    let client: ReturnType<typeof openClient> | undefined;
    try {
      await fixture.prisma.store.create({
        data: { id: otherStoreId, name: 'ws-entitlement-reassigned-' + otherStoreId },
      });
      client = await connectScopedClient(fixture);
      const revoked = waitForClose(client.ws);
      await fixture.prisma.staff.update({
        where: { id: fixture.staffId },
        data: { storeId: otherStoreId },
      });
      await expectRevokedAndReconnectDenied(fixture, client, revoked);
    } finally {
      await closeClient(client);
      await fixture.cleanup();
      await fixture.prisma.store.deleteMany({ where: { id: otherStoreId } });
    }
  });

  it('removes an already-connected socket when the database account role changes', async () => {
    const fixture = await createFixture('picker');
    let client: ReturnType<typeof openClient> | undefined;
    try {
      client = await connectScopedClient(fixture);
      const revoked = waitForClose(client.ws);
      await fixture.prisma.user.update({
        where: { id: fixture.userId },
        data: { role: 'manager' },
      });
      await expectRevokedAndReconnectDenied(fixture, client, revoked);
    } finally {
      await closeClient(client);
      await fixture.cleanup();
    }
  });

  it('removes an already-connected socket when the account is soft-deleted', async () => {
    const fixture = await createFixture('picker');
    let client: ReturnType<typeof openClient> | undefined;
    try {
      client = await connectScopedClient(fixture);
      const revoked = waitForClose(client.ws);
      await fixture.prisma.user.update({
        where: { id: fixture.userId },
        data: { deletedAt: new Date() },
      });
      await expectRevokedAndReconnectDenied(fixture, client, revoked);
    } finally {
      await closeClient(client);
      await fixture.cleanup();
    }
  });

  it('removes an already-connected socket when its individual session record is deleted', async () => {
    const fixture = await createFixture('picker');
    let client: ReturnType<typeof openClient> | undefined;
    try {
      client = await connectScopedClient(fixture);
      const revoked = waitForClose(client.ws);
      expect(await fixture.pub.del(fixture.sessionKey)).toBe(1);
      await expectRevokedAndReconnectDenied(fixture, client, revoked);
    } finally {
      await closeClient(client);
      await fixture.cleanup();
    }
  });

  it('removes an already-connected socket when its session family is revoked', async () => {
    const fixture = await createFixture('picker');
    let client: ReturnType<typeof openClient> | undefined;
    try {
      client = await connectScopedClient(fixture);
      const revoked = waitForClose(client.ws);
      await fixture.pub.set(fixture.revocationKey, '1', 'EX', 7 * 24 * 60 * 60);
      await expectRevokedAndReconnectDenied(fixture, client, revoked);
    } finally {
      await closeClient(client);
      await fixture.cleanup();
    }
  });

  it('does not fan out an authorized store event to another store', async () => {
    const storeA = await createFixture('picker');
    const storeB = await createFixture('picker');
    let clientA: ReturnType<typeof openClient> | undefined;
    let clientB: ReturnType<typeof openClient> | undefined;
    try {
      clientA = await connectScopedClient(storeA);
      clientB = await connectScopedClient(storeB);

      storeA.gateway.broadcast({
        channel: 'ops:orders',
        event: 'order.status',
        data: { orderId: 'store-a-only', storeId: storeA.storeId },
      });

      const receivedA = JSON.parse(await clientA.next()) as {
        event?: string;
        data?: { orderId?: string; storeId?: string };
      };
      expect(receivedA).toMatchObject({
        event: 'order.status',
        data: { orderId: 'store-a-only', storeId: storeA.storeId },
      });
      await expect(clientB.nextRaw(250)).rejects.toThrow('Timed out waiting for WebSocket message');
    } finally {
      await closeClient(clientA);
      await closeClient(clientB);
      await Promise.all([storeA.cleanup(), storeB.cleanup()]);
    }
  });

  it('measures staff revocation within the production polling and timeout budget', async () => {
    const fixture = await createFixture('picker', {
      authorizationCheckMs: 3_000,
      authorizationTimeoutMs: 1_500,
    });
    let client: ReturnType<typeof openClient> | undefined;
    try {
      client = await connectScopedClient(fixture);
      const closed = waitForClose(client.ws, 5_500);
      const changedAt = Date.now();
      await fixture.prisma.staff.update({
        where: { id: fixture.staffId },
        data: { active: false },
      });
      const close = await closed;
      const revocationMs = Date.now() - changedAt;
      expect(close.code).toBe(4001);

      // Production checks every 3s and denies a slow authorization read at
      // 1.5s: 4.5s nominal bound, with 500ms scheduling/transport tolerance.
      expect(revocationMs).toBeLessThanOrEqual(5_000);
      await expectRevokedAndReconnectDenied(fixture, client, Promise.resolve(close));
    } finally {
      await closeClient(client);
      await fixture.cleanup();
    }
  }, 10_000);
});

afterAll(async () => {
  const { prisma } = await import('@faltu/db');
  await prisma.$disconnect();
});
