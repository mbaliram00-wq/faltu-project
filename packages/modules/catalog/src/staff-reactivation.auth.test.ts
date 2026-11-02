import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express, { type Express, type Request, type Response, type NextFunction } from 'express';
import type { Server } from 'node:http';
import { AppError } from '@faltu/utils/error';

vi.mock('@faltu/db', () => ({
  prisma: {
    store: { findUnique: vi.fn() },
    staff: { findFirst: vi.fn(), update: vi.fn() },
    user: { findUnique: vi.fn() },
  },
}));

import { prisma } from '@faltu/db';
import { createCatalogRoutes } from './routes.js';

const STORE_ID = '22222222-2222-4222-8222-222222222222';
const STAFF_ID = '33333333-3333-4333-8333-333333333333';

let server: Server;
let base = '';
let actor: { sub: string; role: string; storeId?: string };

describe('staff reactivation authorization', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    actor = { sub: 'partner-1', role: 'partner', storeId: STORE_ID };

    vi.mocked(prisma.store.findUnique).mockResolvedValue({ partnerId: 'partner-1' } as never);
    vi.mocked(prisma.staff.findFirst).mockResolvedValue({
      id: STAFF_ID,
      storeId: STORE_ID,
      active: false,
      role: 'kitchen',
      userId: 'staff-user-1',
    } as never);
    vi.mocked(prisma.staff.update).mockResolvedValue({ id: STAFF_ID, active: true } as never);

    const app: Express = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as unknown as Record<string, unknown>).user = actor;
      next();
    });
    app.use('/catalog', createCatalogRoutes() as never);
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

  async function patch(active: boolean) {
    return fetch(
      `${base}/catalog/stores/${STORE_ID}/staff/${STAFF_ID}`,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ active }),
      },
    );
  }

  it('denies partner reactivation and does not execute the mutation', async () => {
    const response = await patch(true);
    expect(response.status).toBe(403);
    expect(prisma.staff.update).not.toHaveBeenCalled();
  });

  it('allows partner deactivation as an operational safety action', async () => {
    const response = await patch(false);
    expect(response.status).toBe(200);
    expect(prisma.staff.update).toHaveBeenCalledWith({
      where: { id: STAFF_ID },
      data: { active: false },
    });
  });

  it('allows administrator reactivation after account verification', async () => {
    actor = { sub: 'admin-1', role: 'admin' };
    const response = await patch(true);
    expect(response.status).toBe(200);
    expect(prisma.staff.update).toHaveBeenCalledWith({
      where: { id: STAFF_ID },
      data: { active: true },
    });
  });
});
