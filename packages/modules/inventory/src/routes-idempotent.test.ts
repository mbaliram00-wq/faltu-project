/**
 * Route-level proof: staff stock mutations honour `Idempotency-Key`.
 *
 * A duplicate request (double-tap, timeout-then-retry) must replay the
 * recorded response instead of double-applying a reservation, release or
 * restock — the concurrency-safety of `service.reserveLines` alone cannot give
 * that guarantee across two separate HTTP calls.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express, { type Express } from 'express';
import { createHash } from 'node:crypto';
import type { Server } from 'node:http';

vi.mock('@faltu/db', () => {
  const stockTx = {
    stockSlot: {
      upsert: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue(null),
      findUnique: vi.fn().mockResolvedValue(null),
      groupBy: vi.fn().mockResolvedValue([]),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    inventoryAdjustment: { create: vi.fn().mockResolvedValue({}), findMany: vi.fn().mockResolvedValue([]) },
    stockOperation: {
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({}),
    },
  };
  return {
    prisma: {
      store: { findUnique: vi.fn() },
      staff: { findFirst: vi.fn() },
      ...stockTx,
      stockOperation: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({}),
      },
      $transaction: vi.fn(async (fn: (t: unknown) => unknown) => fn(stockTx)),
    },
  };
});

import { prisma } from '@faltu/db';
import { AppError } from '@faltu/utils/error';
import { createInventoryRoutes } from './routes.js';

const storeId = crypto.randomUUID();
const productId = crypto.randomUUID();

/** In-memory stand-in for the composition root's Redis KV. */
function fakeKv() {
  const map = new Map<string, string>();
  return {
    get: (k: string) => Promise.resolve(map.get(k) ?? null),
    setNx: (k: string, v: string, _ttl: number) => {
      if (map.has(k)) return Promise.resolve(false);
      map.set(k, v);
      return Promise.resolve(true);
    },
    set: (k: string, v: string, _ttl: number) => {
      map.set(k, v);
      return Promise.resolve();
    },
    del: (k: string) => {
      map.delete(k);
      return Promise.resolve();
    },
    compareAndDelete: (k: string, expectedValue: string) => {
      if (map.get(k) !== expectedValue) return Promise.resolve(false);
      map.delete(k);
      return Promise.resolve(true);
    },
    map,
  };
}

let actingRole = 'admin';

function mount() {
  const kv = fakeKv();
  const app: Express = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as unknown as Record<string, unknown>).user = { sub: `${actingRole}-1`, role: actingRole, storeId } as never;
    next();
  });
  app.use('/inventory', createInventoryRoutes({ idempotencyKv: kv }) as never);
  // Parity with the composition root's AppError envelope (server.ts catch-all).
  const errorHandler: express.ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof AppError) {
      res.status(err.statusCode).json(err.toJson());
      return;
    }
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' } });
  };
  app.use(errorHandler);
  const server: Server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return { kv, server, base };
}

const settle = () => new Promise((r) => setTimeout(r, 25));

describe('POST /inventory/:storeId/:productId/restock — Idempotency-Key', () => {
  let ctx: ReturnType<typeof mount>;

  beforeEach(() => {
    actingRole = 'admin';
    ctx = mount();
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      ctx.server.close((error) => error ? reject(error) : resolve());
    });
  });

  it('a duplicate request replays the recorded response without re-applying stock', async () => {
    const first = await fetch(`${ctx.base}/inventory/${storeId}/${productId}/restock`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': 'restock_test_1' },
      body: JSON.stringify({ quantity: 10 }),
    });
    expect(first.status).toBe(200);
    await settle();
    const callsAfterFirst = vi.mocked(prisma['stockSlot']['upsert']).mock.calls.length;

    const replay = await fetch(`${ctx.base}/inventory/${storeId}/${productId}/restock`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': 'restock_test_1' },
      body: JSON.stringify({ quantity: 10 }),
    });
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(await first.json());
    // The stock layer must not run again — a replay is never a second restock.
    expect(vi.mocked(prisma['stockSlot']['upsert']).mock.calls.length).toBe(callsAfterFirst);
  });

  it('the same key with a different body is a conflict (never silently merges)', async () => {
    const res = await fetch(`${ctx.base}/inventory/${storeId}/${productId}/restock`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': 'conflict_key_1' },
      body: JSON.stringify({ quantity: 10 }),
    });
    expect(res.status).toBe(200);
    await settle();

    const res2 = await fetch(`${ctx.base}/inventory/${storeId}/${productId}/restock`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': 'conflict_key_1' },
      body: JSON.stringify({ quantity: 25 }),
    });
    expect(res2.status).toBe(409);
    const body = (await res2.json()) as { error?: { code?: string; details?: { code?: string } } };
    expect(body.error?.code).toBe('CONFLICT');
    expect(body.error?.details?.code).toBe('IDEMPOTENCY_KEY_CONFLICT');
  });

  it('without the key, legacy behaviour applies (each call re-applies)', async () => {
    for (let i = 0; i < 2; i++) {
      const res = await fetch(`${ctx.base}/inventory/${storeId}/${productId}/restock`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ quantity: 10 }),
      });
      expect(res.status).toBe(200);
    }
    expect(vi.mocked(prisma['stockSlot']['upsert']).mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('malformed keys are rejected at the boundary', async () => {
    const res = await fetch(`${ctx.base}/inventory/${storeId}/${productId}/restock`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': 'short' },
      body: JSON.stringify({ quantity: 10 }),
    });
    expect(res.status).toBe(400);
  });

  it('a failed (unauthorized) attempt releases the claim so the retry can really re-run', async () => {
    actingRole = 'buyer';
    const denied = await fetch(`${ctx.base}/inventory/${storeId}/${productId}/restock`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': 'retry_after_403' },
      body: JSON.stringify({ quantity: 10 }),
    });
    expect(denied.status).toBe(403);
    await settle();

    actingRole = 'admin';
    const retry = await fetch(`${ctx.base}/inventory/${storeId}/${productId}/restock`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': 'retry_after_403' },
      body: JSON.stringify({ quantity: 10 }),
    });
    expect(retry.status).toBe(200);
  });

  it('denies a previously authorized partner replay after store ownership is revoked', async () => {
    actingRole = 'partner';
    vi.mocked(prisma.store.findUnique)
      .mockResolvedValueOnce({ partnerId: 'partner-1' } as never)
      .mockResolvedValueOnce(null);
    const url = `${ctx.base}/inventory/${storeId}/${productId}/restock`;
    const request = {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': 'revoked_partner_replay' },
      body: JSON.stringify({ quantity: 10 }),
    };

    const first = await fetch(url, request);
    expect(first.status).toBe(200);
    await first.json();
    await settle();
    const callsAfterFirst = vi.mocked(prisma.stockSlot.upsert).mock.calls.length;

    const denied = await fetch(url, request);
    expect(denied.status).toBe(403);
    expect(vi.mocked(prisma.stockSlot.upsert).mock.calls.length).toBe(callsAfterFirst);
  });

  it.each(['GET', 'SETNX'] as const)('does not report a competing claim when Redis %s fails', async (operation) => {
    if (operation === 'GET') {
      ctx.kv.get = async () => { throw new Error('fixture cache unavailable'); };
    } else {
      ctx.kv.setNx = async () => { throw new Error('fixture cache unavailable'); };
    }
    const response = await fetch(`${ctx.base}/inventory/${storeId}/${productId}/restock`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': 'cache_unavailable_restock' },
      body: JSON.stringify({ quantity: 10 }),
    });
    expect(response.status).toBe(200);
    await response.json();
    expect(vi.mocked(prisma.stockSlot.upsert).mock.calls.length).toBe(1);
  });

  it('preserves conflict for a genuine competing cache claim', async () => {
    ctx.kv.setNx = async () => false;
    const response = await fetch(`${ctx.base}/inventory/${storeId}/${productId}/restock`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': 'competing_restock_claim' },
      body: JSON.stringify({ quantity: 10 }),
    });
    expect(response.status).toBe(409);
    expect(vi.mocked(prisma.stockSlot.upsert)).not.toHaveBeenCalled();
  });

  it('still denies unauthorized mutations during cache failure', async () => {
    actingRole = 'partner';
    vi.mocked(prisma.store.findUnique).mockResolvedValueOnce(null);
    ctx.kv.get = async () => { throw new Error('fixture cache unavailable'); };
    const response = await fetch(`${ctx.base}/inventory/${storeId}/${productId}/restock`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': 'unauthorized_cache_failure' },
      body: JSON.stringify({ quantity: 10 }),
    });
    expect(response.status).toBe(403);
    expect(vi.mocked(prisma.stockSlot.upsert)).not.toHaveBeenCalled();
  });

  it('repairs a stale claim from the committed journal without re-applying stock', async () => {
    const key = `faltu:idem:inventory:restock:admin-1:${storeId}p.${productId}:stale_claim_replay`;
    ctx.kv.map.set(key, 'PENDING:crashed-request');
    const serviceHash = createHash('sha256')
      .update(JSON.stringify({ storeId, lines: [[productId, 10]] }))
      .digest('hex');
    const committed = {
      status: 'committed',
      kind: 'restock',
      requestHash: serviceHash,
      response: { ok: true, lines: [[productId, 10]] },
    };
    // First read is the middleware claim check, second is the service replay.
    vi.mocked(prisma.stockOperation.findUnique)
      .mockResolvedValueOnce(committed as never)
      .mockResolvedValueOnce(committed as never);

    const response = await fetch(`${ctx.base}/inventory/${storeId}/${productId}/restock`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': 'stale_claim_replay' },
      body: JSON.stringify({ quantity: 10 }),
    });
    expect(response.status).toBe(200);
    expect(vi.mocked(prisma.stockSlot.upsert)).not.toHaveBeenCalled();
    await settle();
    expect(JSON.parse(ctx.kv.map.get(key) ?? '{}')).toMatchObject({ s: 200 });
  });

  it('keeps a genuine in-flight claim when the journal has not committed', async () => {
    const key = `faltu:idem:inventory:restock:admin-1:${storeId}p.${productId}:inflight_claim`;
    ctx.kv.map.set(key, 'PENDING:other-request');
    vi.mocked(prisma.stockOperation.findUnique).mockResolvedValueOnce(null);

    const response = await fetch(`${ctx.base}/inventory/${storeId}/${productId}/restock`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': 'inflight_claim' },
      body: JSON.stringify({ quantity: 10 }),
    });
    expect(response.status).toBe(409);
    expect(ctx.kv.map.get(key)).toBe('PENDING:other-request');
    expect(vi.mocked(prisma.stockSlot.upsert)).not.toHaveBeenCalled();
  });

  it('releases only its own claim token after a failed attempt', async () => {
    let claim = '';
    const realSetNx = ctx.kv.setNx;
    ctx.kv.setNx = async (k, v, ttl) => {
      claim = v;
      return realSetNx(k, v, ttl);
    };
    const released: [string, string][] = [];
    ctx.kv.compareAndDelete = async (k, expectedValue) => {
      released.push([k, expectedValue]);
      return true;
    };

    actingRole = 'buyer';
    const denied = await fetch(`${ctx.base}/inventory/${storeId}/${productId}/restock`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': 'own_claim_release' },
      body: JSON.stringify({ quantity: 10 }),
    });
    expect(denied.status).toBe(403);
    await settle();
    expect(claim).toMatch(/^PENDING:/);
    expect(released).toHaveLength(1);
    expect(released[0]?.[1]).toBe(claim);
  });

});

describe('POST /inventory/:storeId/count — operator attribution', () => {
  let ctx: ReturnType<typeof mount>;

  beforeEach(() => {
    actingRole = 'partner';
    ctx = mount();
    vi.clearAllMocks();
    vi.mocked(prisma['store']['findUnique']).mockResolvedValue({ partnerId: 'partner-1' } as never);
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      ctx.server.close((error) => error ? reject(error) : resolve());
    });
  });

  const postCount = (body: unknown) =>
    fetch(`${ctx.base}/inventory/${storeId}/count`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

  it('attributes the JWT operator and ignores actor fields smuggled in the body', async () => {
    const res = await postCount({
      lines: [{ productId, countedQty: 4 }],
      reason: '  opening count  ',
      actorId: 'someone-else',
      actorRole: 'admin',
    });
    expect(res.status).toBe(200);
    expect(vi.mocked(prisma['inventoryAdjustment']['create'])).toHaveBeenCalledWith({
      data: expect.objectContaining({
        storeId,
        productId,
        toQty: 4,
        actorId: 'partner-1',
        actorRole: 'partner',
        reason: 'opening count',
      }),
    });
  });

  it('stores a null reason when the operator supplies none', async () => {
    const res = await postCount({ lines: [{ productId, countedQty: 4 }] });
    expect(res.status).toBe(200);
    expect(vi.mocked(prisma['inventoryAdjustment']['create'])).toHaveBeenCalledWith({
      data: expect.objectContaining({ actorId: 'partner-1', reason: null }),
    });
  });

  it('rejects an over-long reason before any stock write', async () => {
    const res = await postCount({ lines: [{ productId, countedQty: 4 }], reason: 'x'.repeat(201) });
    expect(res.status).toBe(400);
    expect(vi.mocked(prisma['inventoryAdjustment']['create'])).not.toHaveBeenCalled();
  });
});
