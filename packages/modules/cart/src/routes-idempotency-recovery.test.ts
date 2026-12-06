/**
 * Route-level proof for POST /cart/items idempotency recovery (#426).
 *
 * A failed mutation must not permanently block its key, and a PENDING record
 * that already holds a result (crash between the result write and the status
 * update) must replay instead of reporting a permanent in-flight conflict.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express, { type Express } from 'express';
import type { Server } from 'node:http';

interface Row {
  id: string;
  userId: string;
  key: string;
  payloadHash: string;
  status: string;
  result: unknown;
  createdAt: Date;
}

const state = vi.hoisted(() => ({ rows: [] as Row[], seq: 0 }));

vi.mock('@faltu/db', () => ({
  prisma: {
    cartIdempotency: {
      async create({ data }: { data: Omit<Row, 'id' | 'createdAt' | 'result'> }) {
        if (state.rows.some((r) => r.userId === data.userId && r.key === data.key)) {
          throw new Error('Unique constraint failed on userId_key');
        }
        const row: Row = { id: `id-${++state.seq}`, createdAt: new Date(), result: null, ...data };
        state.rows.push(row);
        return row;
      },
      async findUnique({ where }: { where: { userId_key: { userId: string; key: string } } }) {
        const { userId, key } = where.userId_key;
        return state.rows.find((r) => r.userId === userId && r.key === key) ?? null;
      },
      async update({ where, data }: { where: { id: string }; data: Partial<Row> }) {
        const row = state.rows.find((r) => r.id === where.id);
        if (!row) throw new Error('record missing');
        Object.assign(row, data);
        return row;
      },
      async delete({ where }: { where: { id: string } }) {
        const i = state.rows.findIndex((r) => r.id === where.id);
        if (i >= 0) state.rows.splice(i, 1);
        return {};
      },
    },
  },
}));

vi.mock('./service.js', () => ({ addItem: vi.fn() }));

import { createCartRoutes } from './routes.js';
import * as service from './service.js';

const STORE = 'aaaaaaaa-1111-4111-8111-111111111111';
const PRODUCT = 'bbbbbbbb-2222-4222-8222-222222222222';
const KEY = 'idem-recovery-1';
const payloadHash = JSON.stringify({ storeId: STORE, productId: PRODUCT, quantity: 1 });
const cartResult = { items: [{ productId: PRODUCT, quantity: 1 }] };

let server: Server | undefined;
let base = '';

function mountApp() {
  const app: Express = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as unknown as Record<string, unknown>).user = { sub: 'u1', role: 'buyer' };
    next();
  });
  app.use('/cart', createCartRoutes({} as never) as never);
  const appError = (err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction): void => {
    const e = err as { statusCode?: number; toJson?: () => unknown; message?: string };
    const status = typeof e.statusCode === 'number' ? e.statusCode : 500;
    res.status(status).json(typeof e.toJson === 'function'
      ? e.toJson()
      : { error: { code: 'INTERNAL_ERROR', message: e.message ?? 'unexpected' } });
  };
  app.use(appError);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
}

beforeEach(() => {
  vi.clearAllMocks();
  state.rows.length = 0;
  mountApp();
});

afterEach(() => server?.close() && undefined);

const postItem = () =>
  fetch(`${base}/cart/items`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': KEY },
    body: JSON.stringify({ storeId: STORE, productId: PRODUCT }),
  });

function seed(overrides: Partial<Row>) {
  state.rows.push({
    id: 'seed-1',
    userId: 'u1',
    key: KEY,
    payloadHash,
    status: 'PENDING',
    result: null,
    createdAt: new Date(),
    ...overrides,
  });
}

describe('POST /cart/items idempotency recovery', () => {
  it('replays a stored result held by a PENDING record', async () => {
    seed({ result: cartResult });
    const res = await postItem();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(cartResult);
    expect(service.addItem).not.toHaveBeenCalled();
  });

  it('lets the buyer retry a FAILED key and records the new result', async () => {
    seed({ status: 'FAILED' });
    vi.mocked(service.addItem).mockResolvedValueOnce(cartResult as never);

    const res = await postItem();
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual(cartResult);
    expect(service.addItem).toHaveBeenCalledTimes(1);
    expect(state.rows).toHaveLength(1);
    expect(state.rows[0]).toMatchObject({ status: 'COMPLETED', result: cartResult });
  });

  it('still refuses a genuinely in-flight duplicate', async () => {
    seed({});
    const res = await postItem();
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: 'IDEMPOTENCY_IN_FLIGHT' } });
    expect(service.addItem).not.toHaveBeenCalled();
  });

  it('rejects the same key with a different payload', async () => {
    seed({ payloadHash: 'different' });
    const res = await postItem();
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: 'CONFLICT', details: { code: 'IDEMPOTENCY_CONFLICT' } } });
    expect(service.addItem).not.toHaveBeenCalled();
  });
});
