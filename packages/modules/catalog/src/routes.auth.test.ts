import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express, { type Express, type ErrorRequestHandler } from 'express';
import { AppError } from '@faltu/utils/error';
import type { Server } from 'node:http';

vi.mock('@faltu/db', () => {
  const prismaMock: Record<string, any> = {
    store: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
      },
      staff: { findFirst: vi.fn() },
      product: { findMany: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn() },
      addon: { findMany: vi.fn(), create: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn(), delete: vi.fn() },
      order: { findMany: vi.fn() },
      supportCase: { findMany: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
      supportCaseMessage: { findFirst: vi.fn(), create: vi.fn() },
      leaveSchedule: { findMany: vi.fn(), create: vi.fn(), findFirst: vi.fn(), delete: vi.fn() },
  };
  // Support-case creation is wrapped in prisma.$transaction.
  prismaMock.$queryRaw = async () => [];
  prismaMock.refund = { findFirst: vi.fn().mockResolvedValue(null) };
  prismaMock.$transaction = async (fn: (tx: unknown) => unknown) => fn(prismaMock);
  return { prisma: prismaMock };
});

import { prisma } from '@faltu/db';
import { createCatalogRoutes } from './routes.js';
import { sessionKey } from '@faltu/utils/auth';

let server: Server;
let base = '';
let activeSession: { sessionId: string; jti: string } | null = null;
const sessionRows = new Map<string, string>();
const sessionKv = {
  get: async (key: string) => sessionRows.get(key) ?? null,
  set: async (key: string, value: string) => { sessionRows.set(key, value); },
  del: async (key: string) => { sessionRows.delete(key); },
  // Test adapter models one successful atomic Redis session patch, or a
  // missing-key result. Production executes UPDATE_SESSION_SCRIPT in Redis.
  eval: async (_script: string, _numKeys: number, key: string | number, patchJson: string | number) => {
    const redisKey = String(key);
    const raw = sessionRows.get(redisKey);
    if (!raw) return 0;
    const data = JSON.parse(raw) as Record<string, unknown>;
    const patch = JSON.parse(String(patchJson)) as Record<string, unknown>;
    for (const field of ['role', 'storeId', 'restricted']) {
      if (patch[field] !== undefined) data[field] = patch[field];
    }
    sessionRows.set(redisKey, JSON.stringify(data));
    return 1;
  },
};

function userFor(role: string, storeId = '22222222-2222-4222-8222-222222222222', sub?: string) {
  return { sub: sub ?? `${role}-1`, role, storeId, ...(activeSession ?? {}) } as any;
}

describe('catalog route authorization', () => {
  let actingAs = 'partner';
  let actingSub = 'partner-1';
  let actingStore = '22222222-2222-4222-8222-222222222222';
  let storePartnerId = 'partner-1';

  beforeEach(() => {
    actingAs = 'partner';
    actingSub = 'partner-1';
    actingStore = '22222222-2222-4222-8222-222222222222';
    storePartnerId = 'partner-1';
    activeSession = null;
    sessionRows.clear();
    vi.clearAllMocks();

    vi.mocked(prisma.store.findFirst).mockResolvedValue({ id: '22222222-2222-4222-8222-222222222222', name: 'Test Store' } as never);
    vi.mocked(prisma.store.findUnique).mockImplementation((async () => ({
      id: '22222222-2222-4222-8222-222222222222',
      name: 'Test Store',
      partnerId: storePartnerId,
      isOpen: true,
      intakeMode: 'OPEN',
      approvedAt: new Date(),
      location: 'X',
    })) as any);
    vi.mocked(prisma.store.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.store.update).mockResolvedValue({ id: '22222222-2222-4222-8222-222222222222', name: 'Test Store' } as never);
    vi.mocked(prisma.store.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.staff.findFirst).mockImplementation((async (args: any) => {
      if (args?.where?.userId === 'manager-1' && args?.where?.active) return { id: 'staff-1' } as any;
      return null as any;
    }) as any);
    vi.mocked(prisma.product.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.product.findUnique).mockResolvedValue({ id: '33333333-3333-4333-8333-333333333333', storeId: '22222222-2222-4222-8222-222222222222' } as never);
    vi.mocked(prisma.addon.create).mockResolvedValue({ id: 'addon-1', storeId: '22222222-2222-4222-8222-222222222222', name: 'Addon', pricePaisa: 100, active: true } as never);
    vi.mocked(prisma.addon.findUnique).mockResolvedValue({ id: '66666666-6666-4666-8666-666666666666', storeId: '22222222-2222-4222-8222-222222222222', name: 'Addon', pricePaisa: 100, active: true } as never);
    vi.mocked(prisma.addon.update).mockImplementation((async ({ data }: any) => ({ id: '66666666-6666-4666-8666-666666666666', storeId: '22222222-2222-4222-8222-222222222222', name: 'Addon', pricePaisa: 100, ...data })) as any);
    vi.mocked(prisma.order.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.supportCase.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.supportCase.findUnique).mockResolvedValue({ id: '44444444-4444-4444-8444-444444444444', storeId: '22222222-2222-4222-8222-222222222222', subject: 'x', status: 'OPEN', messages: [] } as never);

    const app: Express = express();
    app.locals.sessionKv = sessionKv;
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as unknown as Record<string, unknown>).user = userFor(actingAs, actingStore, actingSub);
      next();
    });
    app.use('/catalog', createCatalogRoutes() as never);
    // Match the monolith composition root: AppError is serialized as the
    // stable JSON API envelope rather than Express's default HTML error page.
    const appErrorHandler: ErrorRequestHandler = (error, _req, res, next) => {
      if (error instanceof AppError) {
        res.status(error.statusCode).json(error.toJson());
        return;
      }
      next(error);
    };
    app.use(appErrorHandler);
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });

  afterEach(async () => {
    if (!server) return;
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  });

  async function req(method: string, path: string, body?: unknown) {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return res.status;
  }


  it('updates the rotated access session rather than its shared login-family id when switching outlets', async () => {
    const session = {
      sessionId: 'rotated-access-session-id',
      jti: 'stable-login-family-id',
    };
    activeSession = session;
    const key = sessionKey(session.sessionId);
    sessionRows.set(key, JSON.stringify({
      sub: 'partner-1',
      role: 'partner',
      storeId: 'old-store',
      jti: session.jti,
    }));

    const response = await fetch(`${base}/catalog/me/switch-store`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer rotated-access-token',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ storeId: '22222222-2222-4222-8222-222222222222' }),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      token: 'rotated-access-token',
      storeId: '22222222-2222-4222-8222-222222222222',
      storeName: 'Test Store',
    });
    expect(JSON.parse(sessionRows.get(key) ?? '{}')).toMatchObject({
      sub: 'partner-1',
      role: 'partner',
      storeId: '22222222-2222-4222-8222-222222222222',
      jti: session.jti,
    });
    expect(sessionRows.has(sessionKey(session.jti))).toBe(false);
  });


  it('does not overwrite a cookie-authenticated session with an empty legacy cookie during outlet switching', async () => {
    const session = {
      sessionId: 'cookie-access-session-id',
      jti: 'cookie-login-family-id',
    };
    activeSession = session;
    const key = sessionKey(session.sessionId);
    sessionRows.set(key, JSON.stringify({
      sub: 'partner-1',
      role: 'partner',
      storeId: 'old-store',
      jti: session.jti,
    }));

    const response = await fetch(`${base}/catalog/me/switch-store`, {
      method: 'POST',
      headers: {
        cookie: 'faltu_session=existing-opaque-cookie-token',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ storeId: '22222222-2222-4222-8222-222222222222' }),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      storeId: '22222222-2222-4222-8222-222222222222',
      storeName: 'Test Store',
    });
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(JSON.parse(sessionRows.get(key) ?? '{}')).toMatchObject({
      storeId: '22222222-2222-4222-8222-222222222222',
      jti: session.jti,
    });
  });

  it('rejects outlet switching when the active access-session record has expired', async () => {
    activeSession = {
      sessionId: 'expired-access-session-id',
      jti: 'expired-login-family-id',
    };

    // Deliberately do not seed the session key: auth middleware has already
    // resolved the request, but the record may expire before the mutation.
    const response = await fetch(`${base}/catalog/me/switch-store`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer expired-access-token',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ storeId: '22222222-2222-4222-8222-222222222222' }),
    });

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: { message: 'Active session has expired; authenticate again' },
    });
  });

  it('partner can change own store intake', async () => {
    storePartnerId = 'partner-1';
    expect(await req('PATCH', '/catalog/stores/22222222-2222-4222-8222-222222222222/intake', { mode: 'OPEN' })).not.toBe(403);
  });

  it('partner cannot change another store intake', async () => {
    storePartnerId = 'partner-2';
    expect(await req('PATCH', '/catalog/stores/22222222-2222-4222-8222-222222222222/intake', { mode: 'OPEN' })).toBe(403);
  });

  it('mapped manager can change own store intake', async () => {
    actingAs = 'manager';
    actingSub = 'manager-1';
    storePartnerId = 'partner-2';
    expect(await req('PATCH', '/catalog/stores/22222222-2222-4222-8222-222222222222/intake', { mode: 'OPEN' })).not.toBe(403);
  });

  it('unmapped manager cannot change store intake', async () => {
    actingAs = 'manager';
    actingSub = 'manager-unmapped';
    storePartnerId = 'partner-2';
    expect(await req('PATCH', '/catalog/stores/22222222-2222-4222-8222-222222222222/intake', { mode: 'OPEN' })).toBe(403);
  });

  it('partner can view unlisted products for own store', async () => {
    storePartnerId = 'partner-1';
    expect(await req('GET', '/catalog/stores/22222222-2222-4222-8222-222222222222/products?includeUnlisted=true')).not.toBe(403);
  });

  it('partner cannot view unlisted products for another store', async () => {
    storePartnerId = 'partner-2';
    expect(await req('GET', '/catalog/stores/22222222-2222-4222-8222-222222222222/products?includeUnlisted=true')).toBe(403);
  });

  it('partner can create addon for own store', async () => {
    storePartnerId = 'partner-1';
    expect(await req('POST', '/catalog/stores/22222222-2222-4222-8222-222222222222/products/33333333-3333-4333-8333-333333333333/addons', { name: 'Extra', pricePaisa: 100 })).not.toBe(403);
  });

  it('partner cannot create addon for another store', async () => {
    storePartnerId = 'partner-2';
    expect(await req('POST', '/catalog/stores/22222222-2222-4222-8222-222222222222/products/33333333-3333-4333-8333-333333333333/addons', { name: 'Extra', pricePaisa: 100 })).toBe(403);
  });

  it('rejects string booleans for add-on active instead of coercing them to true', async () => {
    const status = await req('PATCH', '/catalog/addons/66666666-6666-4666-8666-666666666666', { active: 'false' });
    expect(status).toBe(400);
    expect(prisma.addon.update).not.toHaveBeenCalled();
  });

  it('accepts an explicit false when disabling an add-on', async () => {
    const status = await req('PATCH', '/catalog/addons/66666666-6666-4666-8666-666666666666', { active: false });
    expect(status).toBe(200);
    expect(prisma.addon.update).toHaveBeenCalledWith({
      where: { id: '66666666-6666-4666-8666-666666666666' },
      data: { active: false },
    });
  });

  it('rejects string booleans in rush-hour updates', async () => {
    const status = await req('PATCH', '/catalog/stores/22222222-2222-4222-8222-222222222222/rush-hour', { rushHourActive: 'false' });
    expect(status).toBe(400);
    expect(prisma.store.update).not.toHaveBeenCalled();
  });

  it('rejects string booleans in category configuration', async () => {
    const status = await req('PUT', '/catalog/stores/22222222-2222-4222-8222-222222222222/categories/Drinks', { listed: 'false' });
    expect(status).toBe(400);
  });

  it('rejects out-of-range rush-hour duration', async () => {
    const status = await req('PATCH', '/catalog/stores/22222222-2222-4222-8222-222222222222/rush-hour', { rushHourExtraMinutes: 181 });
    expect(status).toBe(400);
    expect(prisma.store.update).not.toHaveBeenCalled();
  });

  it('partner can view metrics for own store', async () => {
    storePartnerId = 'partner-1';
    expect(await req('GET', '/catalog/stores/22222222-2222-4222-8222-222222222222/metrics')).not.toBe(403);
  });

  it('partner cannot view metrics for another store', async () => {
    storePartnerId = 'partner-2';
    expect(await req('GET', '/catalog/stores/22222222-2222-4222-8222-222222222222/metrics')).toBe(403);
  });

  it('partner can update outlet info for own store', async () => {
    storePartnerId = 'partner-1';
    expect(await req('PATCH', '/catalog/stores/22222222-2222-4222-8222-222222222222/outlet-info', { name: 'New Name' })).not.toBe(403);
  });

  it('partner cannot update outlet info for another store', async () => {
    storePartnerId = 'partner-2';
    expect(await req('PATCH', '/catalog/stores/22222222-2222-4222-8222-222222222222/outlet-info', { name: 'New Name' })).toBe(403);
  });

  it('partner can list support cases for own store', async () => {
    storePartnerId = 'partner-1';
    expect(await req('GET', '/catalog/stores/22222222-2222-4222-8222-222222222222/support-cases')).not.toBe(403);
  });

  it('partner cannot list support cases for another store', async () => {
    storePartnerId = 'partner-2';
    expect(await req('GET', '/catalog/stores/22222222-2222-4222-8222-222222222222/support-cases')).toBe(403);
  });

  it('partner cannot read support case from another store', async () => {
    storePartnerId = 'partner-2';
    vi.mocked(prisma.supportCase.findUnique).mockResolvedValue({ id: '44444444-4444-4444-8444-444444444444', storeId: '22222222-2222-4222-8222-222222222222', subject: 'x', status: 'OPEN', messages: [] } as never);
    expect(await req('GET', '/catalog/stores/22222222-2222-4222-8222-222222222222/support-cases/44444444-4444-4444-8444-444444444444')).toBe(403);
  });

  // Issue #403 — durable idempotency for store support-case creation.
  const STORE = '22222222-2222-4222-8222-222222222222';
  const CASES = `/catalog/stores/${STORE}/support-cases`;
  const fingerprintOf = async (payload: { subject: string; message: string }) => {
    const { createHash } = await import('node:crypto');
    return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  };

  it('creates a support case and never returns the internal idempotency columns', async () => {
    vi.mocked(prisma.supportCase.findFirst).mockResolvedValue(null as never);
    vi.mocked(prisma.supportCase.create).mockResolvedValue({
      id: 'case-1',
      storeId: STORE,
      subject: 'Refund',
      status: 'OPEN',
      idempotencyKey: 'key-abc',
      idempotencyHash: 'hash-1',
      messages: [{ id: 'm-1', body: 'please refund', idempotencyKey: 'key-abc', idempotencyHash: 'hash-1' }],
    } as never);

    const res = await fetch(`${base}${CASES}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ subject: 'Refund', message: 'please refund', idempotencyKey: 'key-abc' }),
    });
    const body = await res.json() as Record<string, any>;

    expect(res.status).toBe(201);
    expect(body.idempotencyKey).toBeUndefined();
    expect(body.idempotencyHash).toBeUndefined();
    expect(body.messages[0].idempotencyKey).toBeUndefined();
    // The durable key and its fingerprint are persisted, not just echoed.
    const createArg = vi.mocked(prisma.supportCase.create).mock.calls[0]?.[0] as any;
    expect(createArg.data.idempotencyKey).toMatch(/^create\/[0-9a-f]{64}$/);
    expect(createArg.data.messages.create).not.toHaveProperty('idempotencyKey');
    expect(createArg.data.idempotencyHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('replays the existing case for an identical idempotency key', async () => {
    const payload = { subject: 'Refund', message: 'please refund' };
    vi.mocked(prisma.supportCase.findFirst).mockResolvedValue({
      id: 'case-1',
      storeId: STORE,
      subject: payload.subject,
      status: 'OPEN',
      idempotencyKey: 'key-abc',
      idempotencyHash: await fingerprintOf(payload),
      messages: [],
    } as never);

    const res = await fetch(`${base}${CASES}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...payload, idempotencyKey: 'key-abc' }),
    });
    const body = await res.json() as Record<string, any>;

    expect(res.status).toBe(200);
    expect(body.id).toBe('case-1');
    expect(body.idempotencyHash).toBeUndefined();
    expect(prisma.supportCase.create).not.toHaveBeenCalled();
  });

  it('rejects a reused idempotency key with a different payload', async () => {
    vi.mocked(prisma.supportCase.findFirst).mockResolvedValue({
      id: 'case-1',
      storeId: STORE,
      status: 'OPEN',
      idempotencyKey: 'key-abc',
      idempotencyHash: await fingerprintOf({ subject: 'Refund', message: 'original' }),
      messages: [],
    } as never);

    const res = await fetch(`${base}${CASES}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ subject: 'Refund', message: 'different', idempotencyKey: 'key-abc' }),
    });

    expect(res.status).toBe(409);
    expect(prisma.supportCase.create).not.toHaveBeenCalled();
  });

  it('rejects a malformed idempotency key', async () => {
    const res = await fetch(`${base}${CASES}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ subject: 'Refund', idempotencyKey: 'bad key with spaces' }),
    });

    expect(res.status).toBe(400);
  });

  it('strips idempotency columns from PATCH responses', async () => {
    const caseId = '44444444-4444-4444-8444-444444444444';
    vi.mocked(prisma.supportCase.findUnique).mockResolvedValue({
      id: caseId,
      storeId: STORE,
      subject: 'x',
      status: 'OPEN',
      messages: [],
    } as never);
    vi.mocked(prisma.supportCase.update).mockResolvedValue({
      id: caseId,
      storeId: STORE,
      subject: 'y',
      status: 'RESOLVED',
      idempotencyKey: 'key-abc',
      idempotencyHash: 'hash-1',
      messages: [{ id: 'm-1', body: 'hi', idempotencyKey: 'key-abc', idempotencyHash: 'hash-1' }],
    } as never);

    const res = await fetch(`${base}/catalog/stores/${STORE}/support-cases/${caseId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'RESOLVED' }),
    });
    const body = await res.json() as Record<string, any>;

    expect(res.status).toBe(200);
    expect(body.idempotencyKey).toBeUndefined();
    expect(body.idempotencyHash).toBeUndefined();
    expect(body.messages[0].idempotencyKey).toBeUndefined();
  });

  it.each(['picker', 'packer', 'kitchen', 'supplier', 'rider', 'buyer'])(
    '%s cannot read the cross-outlet business report even with a storeId claim',
    async (role) => {
      actingAs = role;
      actingSub = `${role}-1`;
      const status = await req('GET', '/catalog/business/report');
      expect(status).toBe(403);
      expect(prisma.store.findMany).not.toHaveBeenCalled();
      expect(prisma.store.findUnique).not.toHaveBeenCalled();
    },
  );

  it('allows a manager with an active persisted Staff assignment to view its own outlet report', async () => {
    actingAs = 'manager';
    actingSub = 'manager-1';
    const status = await req('GET', '/catalog/business/report');
    expect(status).toBe(200);
    expect(prisma.staff.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        userId: 'manager-1',
        storeId: actingStore,
        role: 'manager',
        active: true,
      }),
    }));
    expect(prisma.store.findUnique).toHaveBeenCalledWith({
      where: { id: actingStore },
      select: { id: true, name: true },
    });
  });

  it('denies a manager without an active persisted Staff assignment', async () => {
    actingAs = 'manager';
    actingSub = 'manager-unmapped';
    const status = await req('GET', '/catalog/business/report');
    expect(status).toBe(403);
    expect(prisma.store.findUnique).not.toHaveBeenCalled();
  });

});