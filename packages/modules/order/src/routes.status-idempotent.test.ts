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
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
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
      picklist: { findUnique: vi.fn().mockResolvedValue(null), create: vi.fn() },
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
import { hashHandoverCode } from './repository.js';

/** One row reads resolve to; `status` advances as would happen in PG. */
const row = {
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

  beforeEach(async () => {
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

  it('still refuses a different-order client claim: status transitions run the machine', async () => {
    row.status = 'PICKING';
    const res = await fetch(`${base}/orders/order-1/status`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'PACKED' }),
    });
    expect(res.status).toBe(200);
    expect(prisma.orderEvent.create).toHaveBeenCalled();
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

  beforeEach(async () => {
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

describe('PATCH /orders/:id/status — pickup handover enforcement', () => {
  let server: Server;
  let base = '';
  let pickupGateEnabled = true;

  beforeEach(async () => {
    row.status = 'ASSIGNED';
    actingAs = 'rider';
    actingStore = 'store-1';
    pickupGateEnabled = true;
    vi.clearAllMocks();
    vi.mocked(prisma.order.findUnique).mockResolvedValue(row as never);
    vi.mocked(prisma.pickupHandover.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.pickupHandover.findUnique).mockResolvedValue(null);

    const app: Express = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as unknown as Record<string, unknown>).user = userFor(actingAs);
      next();
    });
    app.use('/orders', createOrderRoutes({
      isMenuStore: async () => false,
      isFeatureEnabled: async (key) => key === 'pickup_handover_verification' && pickupGateEnabled,
      assignedRiderOf: async () => 'rider-1',
    }) as never);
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

  it('blocks PICKED_UP when the flag is enabled and no handover code is supplied', async () => {
    vi.mocked(prisma.pickupHandover.updateMany).mockResolvedValue({ count: 0 } as never);
    const res = await fetch(`${base}/orders/order-1/status`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'PICKED_UP' }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { details: { code: 'PICKUP_HANDOVER_REQUIRED' } } });
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
  });

  it('redeems the handover code for the assigned rider before recording PICKED_UP', async () => {
    const res = await fetch(`${base}/orders/order-1/status`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'PICKED_UP', handoverCode: 'AB12CD' }),
    });
    expect(res.status).toBe(200);
    expect(prisma.pickupHandover.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        orderId: 'order-1',
        code: hashHandoverCode('order-1', 'AB12CD'),
        redeemedAt: null,
        expiresAt: { gt: expect.any(Date) },
      }),
      data: expect.objectContaining({ riderId: 'rider-1', redeemedAt: expect.any(Date) }),
    }));
    expect(prisma.order.updateMany).toHaveBeenCalled();
    expect(vi.mocked(prisma.pickupHandover.updateMany).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(prisma.order.updateMany).mock.invocationCallOrder[0]!,
    );
  });

  it('preserves the existing pickup path while the feature flag is disabled', async () => {
    pickupGateEnabled = false;
    const res = await fetch(`${base}/orders/order-1/status`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'PICKED_UP' }),
    });
    expect(res.status).toBe(200);
    expect(prisma.pickupHandover.updateMany).not.toHaveBeenCalled();
    expect(prisma.order.updateMany).toHaveBeenCalled();
  });
});
