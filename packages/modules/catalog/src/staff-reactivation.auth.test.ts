import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express, { type Express } from 'express';
import type { Server } from 'node:http';

vi.mock('@faltu/db', () => ({
  prisma: {
    store: { findUnique: vi.fn() },
    staff: { findFirst: vi.fn(), update: vi.fn() },
    user: { findUnique: vi.fn() },
  },
}));

import { prisma } from '@faltu/db';
import { createCatalogRoutes } from './routes.js';

let server: Server;
let base = '';

describe('staff reactivation authorization', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.store.findUnique).mockResolvedValue({ partnerId: 'partner-1' } as never);
    vi.mocked(prisma.staff.findFirst).mockResolvedValue({
      id: 'staff-1',
      storeId: '22222222-2222-4222-8222-222222222222',
      active: false,
      role: 'kitchen',
      userId: 'staff-user-1',
    } as never);
    vi.mocked(prisma.staff.update).mockResolvedValue({ id: 'staff-1', active: true } as never);

    const app: Express = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as unknown as Record<string, unknown>).user = {
        sub: 'partner-1',
        role: 'partner',
        storeId: '22222222-2222-4222-8222-222222222222',
      };
      next();
    });
    app.use('/catalog', createCatalogRoutes() as never);
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });

  afterEach(() => server?.close());

  async function patch(active: boolean) {
    return fetch(
      `${base}/catalog/stores/22222222-2222-4222-8222-222222222222/staff/33333333-3333-4333-8333-333333333333`,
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
      where: { id: '33333333-3333-4333-8333-333333333333' },
      data: { active: false },
    });
  });
});
