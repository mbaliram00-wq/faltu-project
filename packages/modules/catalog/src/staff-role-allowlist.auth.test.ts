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
let actor: { sub: string; role: 'admin' | 'partner' | 'manager'; storeId: string } = {
  sub: 'admin-1',
  role: 'admin',
  storeId,
};
const staffId = '33333333-3333-4333-8333-333333333333';

describe('staff role allowlist', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    actor = { sub: 'admin-1', role: 'admin', storeId };
    vi.mocked(prisma.store.findUnique).mockResolvedValue({ partnerId: 'partner-1' } as never);
    vi.mocked(prisma.staff.findFirst).mockResolvedValue({
      id: staffId, storeId, active: true, role: 'kitchen', userId: 'staff-user-1',
    } as never);
    vi.mocked(prisma.staff.create).mockResolvedValue({ id: staffId, role: 'kitchen' } as never);
    vi.mocked(prisma.staff.update).mockResolvedValue({ id: staffId, role: 'kitchen' } as never);

    const app: Express = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as unknown as Record<string, unknown>).user = actor;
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

  it('lets a partner add a kitchen roster entry without an explicit role', async () => {
    actor = { sub: 'partner-1', role: 'partner', storeId };
    const response = await fetch(`${base}/catalog/stores/${storeId}/staff`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Ramesh' }),
    });
    expect(response.status).toBe(201);
    expect(prisma.staff.create).toHaveBeenCalledWith({
      data: { storeId, name: 'Ramesh', phone: null, role: 'kitchen' },
    });
  });

  it('keeps partner callers compatible when they explicitly send kitchen', async () => {
    actor = { sub: 'partner-1', role: 'partner', storeId };
    const response = await fetch(`${base}/catalog/stores/${storeId}/staff`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Sita', role: 'kitchen' }),
    });
    expect(response.status).toBe(201);
    expect(prisma.staff.create).toHaveBeenCalledWith({
      data: { storeId, name: 'Sita', phone: null, role: 'kitchen' },
    });
  });

  it('does not let a partner assign a non-default staff role', async () => {
    actor = { sub: 'partner-1', role: 'partner', storeId };
    const response = await fetch(`${base}/catalog/stores/${storeId}/staff`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Sita', role: 'manager' }),
    });
    expect(response.status).toBe(403);
    expect(prisma.staff.create).not.toHaveBeenCalled();
  });

  it('lets an authorized manager add kitchen staff but not assign a role', async () => {
    actor = { sub: 'manager-1', role: 'manager', storeId };
    vi.mocked(prisma.staff.findFirst).mockResolvedValue({
      id: staffId, storeId, active: true, role: 'manager',
    } as never);
    const accepted = await fetch(`${base}/catalog/stores/${storeId}/staff`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Asha' }),
    });
    expect(accepted.status).toBe(201);
    expect(prisma.staff.create).toHaveBeenCalledWith({
      data: { storeId, name: 'Asha', phone: null, role: 'kitchen' },
    });

    const denied = await fetch(`${base}/catalog/stores/${storeId}/staff`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Ravi', role: 'manager' }),
    });
    expect(denied.status).toBe(403);
    expect(prisma.staff.create).toHaveBeenCalledTimes(1);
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
