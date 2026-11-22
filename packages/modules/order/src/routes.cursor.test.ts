import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import type { Server } from 'node:http';
import { AppError } from '@faltu/utils/error';

vi.mock('@faltu/db', () => ({
  prisma: {
    order: {
      findUnique: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
    },
    staff: { findMany: vi.fn().mockResolvedValue([]) },
  },
}));

import { prisma } from '@faltu/db';
import { createOrderRoutes } from './routes.js';

const cursor = '8f6d3d72-8e6a-4cc1-9e3a-df09a9ac01f0';
let actingRole = 'manager';
let actingStore = 'store-1';
let server: Server;
let base = '';

function user() {
  return { sub: 'manager-1', role: actingRole, storeId: actingStore };
}

describe('GET /orders — store cursor pagination', () => {
  beforeEach(async () => {
    actingRole = 'manager';
    actingStore = 'store-1';
    vi.clearAllMocks();
    vi.mocked(prisma.order.findUnique).mockResolvedValue(null as never);
    vi.mocked(prisma.order.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.staff.findMany).mockResolvedValue([
      { storeId: 'store-1', active: true },
    ] as never);

    const app: Express = express();
    app.use((req, _res, next) => {
      (req as unknown as Record<string, unknown>).user = user();
      next();
    });
    app.use('/orders', createOrderRoutes() as never);
    app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
      if (err instanceof AppError) {
        res.status(err.statusCode).json(err.toJson());
        return;
      }
      res.status(500).json({ error: { code: 'INTERNAL', message: 'Internal server error' } });
    });
    server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('test server did not bind a TCP port');
    base = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  });

  it('returns a cursor page only after store staff authorization and keeps the DB store scope', async () => {
    const response = await fetch(`${base}/orders?pagination=cursor&limit=200`);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ items: [], nextCursor: null, hasMore: false });
    expect(prisma.staff.findMany).toHaveBeenCalledWith({
      where: { userId: 'manager-1', role: 'manager' },
      select: { storeId: true, active: true },
    });
    expect(prisma.order.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { storeId: { in: ['store-1'] } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 201,
    }));
  });

  it('rejects a cursor anchored in a different store before querying the next page', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: cursor,
      storeId: 'store-9',
      createdAt: new Date('2026-11-18T08:00:00.000Z'),
    } as never);

    const response = await fetch(`${base}/orders?pagination=cursor&limit=200&cursor=${cursor}`);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { message: 'Order cursor is not valid for the selected outlets; refresh the order queue' },
    });
    expect(prisma.order.findMany).not.toHaveBeenCalled();
  });

  it('does not allow cursor mode on buyer or global order lists', async () => {
    actingRole = 'buyer';

    const response = await fetch(`${base}/orders?pagination=cursor&limit=200`);
    expect(response.status).toBe(400);
    expect(prisma.order.findMany).not.toHaveBeenCalled();
  });

  it('rejects cursor parameters outside cursor mode', async () => {
    const response = await fetch(`${base}/orders?cursor=${cursor}`);
    expect(response.status).toBe(400);
    expect(prisma.order.findMany).not.toHaveBeenCalled();
  });

  it('rejects offset filters and unknown pagination modes in cursor requests', async () => {
    const offsetResponse = await fetch(`${base}/orders?pagination=cursor&offset=0`);
    expect(offsetResponse.status).toBe(400);

    const modeResponse = await fetch(`${base}/orders?pagination=offset`);
    expect(modeResponse.status).toBe(400);
    expect(prisma.order.findMany).not.toHaveBeenCalled();
  });

  it('does not let store staff widen or replace their session store with partner storeIds', async () => {
    const response = await fetch(`${base}/orders?pagination=cursor&storeIds=store-9`);
    expect(response.status).toBe(400);
    expect(prisma.order.findMany).not.toHaveBeenCalled();
  });
});
