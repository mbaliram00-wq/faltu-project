/**
 * HTTP-level idempotency WITHOUT Redis (KV absent) — real PostgreSQL.
 *
 * Proves the durable journal is the backstop when the fast cache is gone:
 * same key + same body replays; same key + different body is 409
 * IDEMPOTENCY_KEY_CONFLICT; legacy (no key) re-applies. Runs against the
 * disposable test database only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import express, { type Express } from 'express';
import type { Server } from 'node:http';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..');

function rootEnv(name: string): string | undefined {
  if (process.env[name]) return process.env[name];
  try {
    return readFileSync(join(ROOT, '.env'), 'utf8').match(new RegExp(`^${name}=(.*)$`, 'm'))?.[1];
  } catch {
    return undefined;
  }
}

const testDbUrl = rootEnv('TEST_DATABASE_URL');

beforeAll(() => {
  if (!testDbUrl || !/test/.test(new URL(testDbUrl).pathname)) {
    throw new Error('inventory-http.integration requires an isolated TEST_DATABASE_URL');
  }
  // vitest.integration.ts preserves the original working DB URL before it
  // overrides DATABASE_URL with TEST_DATABASE_URL for this worker. When these
  // files are run standalone, use the local .env if present.
  let devUrl = process.env['DEV_DATABASE_URL'];
  if (!devUrl) {
    try {
      devUrl = readFileSync(join(ROOT, '.env'), 'utf8').match(/^DATABASE_URL=(.*)$/m)?.[1];
    } catch {
      // CI has no .env; the top-level test-db guard validated the two URLs.
    }
  }
  if (devUrl && new URL(devUrl).pathname === new URL(testDbUrl).pathname) {
    throw new Error('refuses to run against the dev database');
  }
  process.env.DATABASE_URL = testDbUrl;
});

let prisma: (typeof import('@faltu/db'))['prisma'];
let createInventoryRoutes: typeof import('./routes.js')['createInventoryRoutes'];
let server: Server;
let base: string;
const storeId = randomUUID();
const productId = randomUUID();

beforeAll(async () => {
  const db = await import('@faltu/db');
  prisma = db.prisma;
  const routes = await import('./routes.js');
  createInventoryRoutes = routes.createInventoryRoutes;
  await prisma.store.create({ data: { id: storeId, name: `http-int-${storeId}` } });

  const app: Express = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as unknown as Record<string, unknown>).user = { sub: 'admin-1', role: 'admin' };
    next();
  });
  // No idempotencyKv → Redis absent; DB journal is the backstop.
  app.use('/inventory', createInventoryRoutes() as never);
  const { AppError } = await import('@faltu/utils/error');
  const eh: express.ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof AppError) { res.status(err.statusCode).json(err.toJson()); return; }
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'unexpected' } });
  };
  app.use(eh);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

afterAll(async () => {
  server?.close();
  await prisma?.$disconnect();
});

describe('HTTP idempotency without Redis (DB journal backstop)', () => {
  it('same key + same body replays without a second stock movement', async () => {
    const r1 = await fetch(`${base}/inventory/${storeId}/${productId}/restock`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'http-same-1' },
      body: JSON.stringify({ quantity: 7 }),
    });
    expect(r1.status).toBe(200);
    const slotAfter1 = await prisma.stockSlot.findUnique({
      where: { storeId_productId_status_holderKey: { storeId, productId, status: 'AVAILABLE', holderKey: '' } },
    });

    const r2 = await fetch(`${base}/inventory/${storeId}/${productId}/restock`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'http-same-1' },
      body: JSON.stringify({ quantity: 7 }),
    });
    expect(r2.status).toBe(200);
    const b1 = await r1.json();
    const b2 = await r2.json();
    expect(b2).toEqual(b1);
    const slotAfter2 = await prisma.stockSlot.findUnique({
      where: { storeId_productId_status_holderKey: { storeId, productId, status: 'AVAILABLE', holderKey: '' } },
    });
    expect(slotAfter2?.quantity).toBe(slotAfter1?.quantity);
  });

  it('same key + different body returns HTTP 409 IDEMPOTENCY_KEY_CONFLICT', async () => {
    const r1 = await fetch(`${base}/inventory/${storeId}/${productId}/restock`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'http-diff-1' },
      body: JSON.stringify({ quantity: 4 }),
    });
    expect(r1.status).toBe(200);

    const r2 = await fetch(`${base}/inventory/${storeId}/${productId}/restock`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'http-diff-1' },
      body: JSON.stringify({ quantity: 9 }),
    });
    expect(r2.status).toBe(409);
    const body = (await r2.json()) as { error?: { code?: string; details?: { code?: string } } };
    expect(body.error?.code).toBe('CONFLICT');
    expect(body.error?.details?.code).toBe('IDEMPOTENCY_KEY_CONFLICT');
  });

  it('legacy (no key) re-applies on every call (documented behavior)', async () => {
    const before = (await prisma.stockSlot.findUnique({
      where: { storeId_productId_status_holderKey: { storeId, productId, status: 'AVAILABLE', holderKey: '' } },
    }))?.quantity ?? 0;
    for (let i = 0; i < 2; i++) {
      const r = await fetch(`${base}/inventory/${storeId}/${productId}/restock`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ quantity: 3 }),
      });
      expect(r.status).toBe(200);
    }
    const after = (await prisma.stockSlot.findUnique({
      where: { storeId_productId_status_holderKey: { storeId, productId, status: 'AVAILABLE', holderKey: '' } },
    }))?.quantity ?? 0;
    expect(after).toBe(before + 6);
  });
});
