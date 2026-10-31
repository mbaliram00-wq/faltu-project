/**
 * Route-level proof for dark-store reliability seams:
 *
 *  - `PATCH /orders/:id/status` is idempotent on a same-status replay, so a
 *    client retry after an ambiguous stop (network timeout after the server
 *    committed) recovers instead of seeing 404 and re-firing.
 *  - Rider pickup-handover claims are bound to the rider's own assignment.
 *
 * Route checks do not survive a deleted guard in `routes.ts` — the service
 * tests in `order.test.ts` cannot catch that.
 */
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import express, { type Express, type Request, type Response, type NextFunction } from 'express';
import type { Server } from 'node:http';
import { AppError } from '@faltu/utils/error';

vi.mock('@faltu/db', () => {
  return {
    prisma: {
      order: {
        findUnique: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        update: vi.fn(),
      },
      orderEvent: { create: vi.fn().mockResolvedValue({}), findFirst: vi.fn().mockResolvedValue(null) },
      orderItem: { create: vi.fn(), update: vi.fn() },
      // getUserRole() reads the auth-user's real role on the claimed PACKED seal.
      user: { findUnique: vi.fn().mockImplementation(async ({ where }: { where?: { id?: string } }) => ({ role: String(where?.id ?? '').replace(/-1$/, '') })) },
      picklist: { findUnique: vi.fn().mockResolvedValue(null), create: vi.fn() },
      picklistItem: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      product: { findFirst: vi.fn(), findMany: vi.fn() },
      store: { findUnique: vi.fn().mockResolvedValue({ isOpen: true, partnerId: 'partner-1' }) },
      deliveryProof: { findUnique: vi.fn().mockResolvedValue(null) },
      pickupHandover: {
        deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
        create: vi.fn().mockImplementation((args: { data: { orderId: string; expiresAt: Date } }) =>
          Promise.resolve({ id: 'handover-1', orderId: args.data.orderId, expiresAt: args.data.expiresAt }) as never),
        findUnique: vi.fn().mockResolvedValue(null),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      staff: { findFirst: vi.fn().mockResolvedValue(null), findMany: vi.fn().mockResolvedValue([]) },
      $transaction: vi.fn(async (fn: (t: unknown) => unknown) =>
        fn({
          order: prisma.order,
          orderEvent: prisma.orderEvent,
          deliveryProof: prisma.deliveryProof,
          pickupHandover: prisma.pickupHandover,
        }),
      ),
    },
  };
});

import { prisma } from '@faltu/db';
import { createOrderRoutes } from './routes.js';

/** One row reads resolve to; `status` advances as would happen in PG. */
const row: {
  id: string;
  buyerId: string;
  storeId: string;
  status: string;
  totalPaisa: number;
  createdAt: Date;
  updatedAt: Date;
  version: number;
  pickerId: string | null;
  items: { id: string; productId: string; quantity: number; unitPricePaisa: number; substituteOfProductId: string | null }[];
  store: { name: string; lat: number | null; lng: number | null };
} = {
  id: 'order-1',
  buyerId: 'buyer-1',
  storeId: 'store-1',
  status: 'PACKED',
  totalPaisa: 100,
  createdAt: new Date(),
  updatedAt: new Date(),
  version: 1,
  pickerId: null,
  items: [{ id: 'item-1', productId: 'product-1', quantity: 1, unitPricePaisa: 100, substituteOfProductId: null }],
  store: { name: 'Dark Store', lat: null, lng: null },
};

let actingAs = 'manager';
let actingStore = 'store-1';

function userFor(role: string) {
  return { sub: `${role}-1`, role, storeId: actingStore } as never;
}

describe('PATCH /orders/:id/status — idempotent replay', () => {
  let server: Server;
  let base = '';

  beforeEach(() => {
    row.status = 'PACKED';
    actingAs = 'manager';
    actingStore = 'store-1';
    vi.clearAllMocks();
    vi.mocked(prisma.order.findUnique).mockResolvedValue(row as never);
    // Secure order access now requires an active Staff mapping for managers.
    vi.mocked(prisma.staff.findMany).mockResolvedValue([
      { storeId: 'store-1', active: true },
    ] as never);

    const app: Express = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as unknown as Record<string, unknown>).user = userFor(actingAs);
      next();
    });
    app.use('/orders', createOrderRoutes({
      isMenuStore: async () => false,
      assignedRiderOf: async () => (actingAs === 'rider' ? 'rider-2' : 'rider-1'),
    }) as never);
    // Match the API's AppError serialization so assertions exercise JSON
    // authorization errors instead of Express's default HTML error page.
    app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
      if (err instanceof AppError) {
        res.status(err.statusCode).json(err.toJson());
        return;
      }
      res.status(500).json({ error: { code: 'INTERNAL', message: 'Internal server error' } });
    });
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });

  afterAll(() => {
    server.close();
  });

  it('returns the committed order for a same-status retry (timeout after server success)', async () => {
    row.status = 'CANCELLED';
    const res = await fetch(`${base}/orders/order-1/status`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'CANCELLED' }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { id: string; status: string };
    expect(body.id).toBe('order-1');
    expect(body.status).toBe('CANCELLED');
    // The transactional CAS and event stamp must NOT re-run on replay —
    // double CANCELLED would duplicate the OrderEvent audit trail.
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.orderEvent.create).not.toHaveBeenCalled();
  });

  it('allows the picker who claimed the order to complete its floor transition', async () => {
    actingAs = 'picker';
    row.status = 'PICKING';
    row.pickerId = 'picker-1';
    const res = await fetch(`${base}/orders/order-1/status`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'PACKED' }),
    });
    expect(res.status).toBe(200);
    expect(prisma.orderEvent.create).toHaveBeenCalled();
  });

  it('denies partner and manager from starting or advancing floor work', async () => {
    row.status = 'STORE_ACCEPTED';
    row.pickerId = null;
    for (const role of ['partner', 'manager']) {
      actingAs = role;
      const res = await fetch(`${base}/orders/order-1/status`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status: 'PICKING' }),
      });
      expect(res.status).toBe(403);
    }
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.orderEvent.create).not.toHaveBeenCalled();
  });

  it('packer may complete only an order that already has a picker claim', async () => {
    actingAs = 'packer';
    row.status = 'PICKING';
    row.pickerId = null;
    const unclaimed = await fetch(`${base}/orders/order-1/status`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'PACKED' }),
    });
    expect(unclaimed.status).toBe(403);
    expect(prisma.$transaction).not.toHaveBeenCalled();

    row.pickerId = 'picker-1';
    const claimed = await fetch(`${base}/orders/order-1/status`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'PACKED' }),
    });
    expect(claimed.status).toBe(200);
    expect(prisma.orderEvent.create).toHaveBeenCalled();
  });

  it('prevents a different picker from advancing an order already claimed by another picker', async () => {
    actingAs = 'picker';
    row.status = 'PICKING';
    row.pickerId = 'picker-2';
    const res = await fetch(`${base}/orders/order-1/status`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'PACKING' }),
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { details: { code: 'ORDER_LOCKED' } } });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('illegal edge is still forbidden (out-of-order retry is not a free pass)', async () => {
    row.status = 'DELIVERED';
    const res = await fetch(`${base}/orders/order-1/status`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'PICKED_UP' }),
    });
    if (process.env.DIAG) console.log('diag body', await res.clone().text());
    expect(res.status).toBe(403);
  });

  it('prevents a manager from bypassing delivery proof with a direct DELIVERED status update', async () => {
    actingAs = 'manager';
    row.status = 'IN_TRANSIT';
    const res = await fetch(`${base}/orders/order-1/status`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'DELIVERED' }),
    });
    expect(res.status).toBe(403);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('denies same-status replay from a rider who is not assigned to the order', async () => {
    actingAs = 'rider';
    row.status = 'PACKED';
    const res = await fetch(`${base}/orders/order-1/status`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'PACKED' }),
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: { message: 'Not your delivery' } });
  });

  it('cross-store replay attempt is still Not Found', async () => {
    row.status = 'PACKED';
    actingStore = 'store-2';
    const res = await fetch(`${base}/orders/order-1/status`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'PACKED' }),
    });
    expect(res.status).toBe(404);
  });
});

describe('POST /orders/:id/pickup-handover — store staff issue + ACL', () => {
  let server: Server;
  let base = '';

  beforeEach(() => {
    row.status = 'ASSIGNED';
    actingAs = 'manager';
    actingStore = 'store-1';
    vi.clearAllMocks();
    vi.mocked(prisma.order.findUnique).mockResolvedValue(row as never);
    // Secure order access now requires an active Staff mapping for managers.
    vi.mocked(prisma.staff.findMany).mockResolvedValue([
      { storeId: 'store-1', active: true },
    ] as never);

    const app: Express = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as unknown as Record<string, unknown>).user = userFor(actingAs);
      next();
    });
    app.use('/orders', createOrderRoutes({
      isMenuStore: async () => false,
      assignedRiderOf: async () => 'rider-1',
    }) as never);
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });

  afterAll(() => {
    server.close();
  });

  it('store staff with a matching store claim get a rotating single-active code', async () => {
    const res = await fetch(`${base}/orders/order-1/pickup-handover`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { orderId: string; handoverCode: string };
    expect(body.orderId).toBe('order-1');
    expect(String(body.handoverCode).length).toBeGreaterThan(0);
  });

  it('a rider cannot issue handover codes (store staff only)', async () => {
    actingAs = 'rider';
    const res = await fetch(`${base}/orders/order-1/pickup-handover`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    expect(res.status).toBe(403);
    expect(prisma.pickupHandover.create).not.toHaveBeenCalled();
  });

  it('another store’s manager cannot claim codes for this order', async () => {
    actingStore = 'store-9';
    const res = await fetch(`${base}/orders/order-1/pickup-handover`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    // ACL fails open-closed: 404 (invisible) or 403 (explicit mismatch), both
    // without a handover row.
    expect([403, 404]).toContain(res.status);
    expect(prisma.pickupHandover.create).not.toHaveBeenCalled();
  });
});


describe('PATCH /orders/:id/picklist/item — assigned picker only', () => {
  let server: Server;
  let base = '';
  const picklist = {
    id: 'picklist-1',
    orderId: 'order-1',
    storeId: 'store-1',
    status: 'IN_PROGRESS',
    items: [{ id: 'line-1', productId: 'product-1', quantity: 2, pickedQty: 0, picked: false, reason: null }],
  };

  beforeEach(() => {
    row.status = 'PICKING';
    row.pickerId = 'picker-1';
    actingAs = 'picker';
    actingStore = 'store-1';
    vi.clearAllMocks();
    vi.mocked(prisma.order.findUnique).mockResolvedValue(row as never);
    vi.mocked(prisma.staff.findMany).mockResolvedValue([
      { storeId: 'store-1', active: true },
    ] as never);
    vi.mocked(prisma.picklist.findUnique).mockResolvedValue(picklist as never);

    const app: Express = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as unknown as Record<string, unknown>).user = userFor(actingAs);
      next();
    });
    app.use('/orders', createOrderRoutes({ isMenuStore: async () => false }) as never);
    app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
      if (err instanceof AppError) {
        res.status(err.statusCode).json(err.toJson());
        return;
      }
      res.status(500).json({ error: { code: 'INTERNAL', message: 'Internal server error' } });
    });
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });

  afterAll(() => {
    server.close();
  });

  const writeLine = () => fetch(`${base}/orders/order-1/picklist/item`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ productId: 'product-1', pickedQty: 1 }),
  });

  it('denies partner, manager, packer, admin and kitchen line writes', async () => {
    for (const role of ['partner', 'manager', 'packer', 'admin', 'kitchen']) {
      actingAs = role;
      const res = await writeLine();
      expect(res.status).toBe(403);
    }
    expect(prisma.picklistItem.updateMany).not.toHaveBeenCalled();
  });

  it('allows the assigned picker to write an absolute picked quantity', async () => {
    const res = await writeLine();
    expect(res.status).toBe(200);
    expect(prisma.picklistItem.updateMany).toHaveBeenCalledTimes(1);
  });

  it('denies a different picker even when they belong to the same store', async () => {
    row.pickerId = 'picker-2';
    const res = await writeLine();
    expect(res.status).toBe(403);
    expect(prisma.picklistItem.updateMany).not.toHaveBeenCalled();
  });

  it('denies line writes after the order leaves PICKING', async () => {
    row.status = 'PACKED';
    const res = await writeLine();
    expect(res.status).toBe(403);
    expect(prisma.picklistItem.updateMany).not.toHaveBeenCalled();
  });
});
