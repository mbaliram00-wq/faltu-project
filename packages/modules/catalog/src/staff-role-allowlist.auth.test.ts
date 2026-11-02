import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express, { type Express } from 'express';
import type { Server } from 'node:http';

vi.mock('@faltu/db', () => ({
  prisma: {
    store: { findUnique: vi.fn() },
    staff: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    user: { findUnique: vi.fn() },
  },
}));

import { prisma } from '@faltu/db';
import { createCatalogRoutes } from './routes.js';

let server: Server;
let base = '';
const storeId = '22222222-2222-4222-8222-222222222222';
const staffId = '33333333-3333-4333-8333-333333333333';

describe('staff role allowlist', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.staff.findFirst).mockResolvedValue({
      id: staffId, storeId, active: true, role: 'kitchen', userId: 'staff-user-1',
    } as never);
    vi.mocked(prisma.staff.create).mockResolvedValue({ id: staffId, role: 'kitchen' } as never);
    vi.mocked(prisma.staff.update).mockResolvedValue({ id: staffId, role: 'kitchen' } as never);

    const app: Express = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as unknown as Record<string, unknown>).user = {
        sub: 'admin-1', role: 'admin', storeId,
      };
      next();
    });
    app.use('/catalog', createCatalogRoutes() as never);
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });

  afterEach(() => server?.close());

  it('rejects unsupported roles on staff creation without writing', async () => {
    const response = await fetch(`${base}/catalog/stores/${storeId}/staff`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Test Staff', role: 'admin' }),
    });
    expect(response.status).toBe(400);
    expect(prisma.staff.create).not.toHaveBeenCalled();
  });

  it('rejects unsupported roles on staff updates without writing', async () => {
    const response = await fetch(`${base}/catalog/stores/${storeId}/staff/${staffId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ role: 'superuser' }),
    });
    expect(response.status).toBe(400);
    expect(prisma.staff.update).not.toHaveBeenCalled();
  });

  it('accepts a supported operational role', async () => {
    const response = await fetch(`${base}/catalog/stores/${storeId}/staff/${staffId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ role: 'manager' }),
    });
    expect(response.status).toBe(200);
    expect(prisma.staff.update).toHaveBeenCalledWith({
      where: { id: staffId }, data: { role: 'manager' },
    });
  });
});
