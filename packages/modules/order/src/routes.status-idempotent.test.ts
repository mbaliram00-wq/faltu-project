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
import { AppError, forbidden } from '@faltu/utils/error';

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
      orderEvent: { create: vi.fn().mockResolvedValue({}), findFirst: vi.fn().mockResolvedValue(null), findMany: vi.fn().mockResolvedValue([]) },
      returnRequest: { findUnique: vi.fn().mockResolvedValue(null) },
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
      orderMutationIdempotency: {
        findUnique: vi.fn().mockResolvedValue(null),
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({ id: 'mutation-1' }),
        update: vi.fn().mockResolvedValue({}),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      orderMutationLease: {
        findUnique: vi.fn().mockResolvedValue(null),
        upsert: vi.fn().mockResolvedValue({}),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      staff: { findFirst: vi.fn().mockResolvedValue(null), findMany: vi.fn().mockResolvedValue([]) },
      $transaction: vi.fn(async (fn: (t: unknown) => unknown) =>
        fn({
          order: prisma.order,
          orderEvent: prisma.orderEvent,
          deliveryProof: prisma.deliveryProof,
          pickupHandover: prisma.pickupHandover,
          orderMutationIdempotency: prisma.orderMutationIdempotency,
          orderMutationLease: prisma.orderMutationLease,
          $queryRaw: vi.fn().mockResolvedValue([]),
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
  pickerId: null as string | null,
  items: [{ id: 'item-1', productId: 'product-1', quantity: 1, unitPricePaisa: 100, substituteOfProductId: null }],
  store: { name: 'Dark Store', lat: null, lng: null },
};

let actingAs = 'manager';
let actingStore = 'store-1';
let assignedRiderId = 'rider-1';
const uploadProofEvidence = vi.fn(async ({ orderId }: { orderId: string }) => ({
  id: 'photo-1',
  url: `/orders/${orderId}/delivery-proof/photo/photo-1`,
}));
const assertSupportCancellationRefundAllowed = vi.fn(
  async (_orderId: string, _actorId: string, caseId?: string) => {
    if (!caseId) throw forbidden('Support cancellation requires a linked refund case');
  },
);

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
    assignedRiderId = 'rider-1';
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
      assignedRiderOf: async () => assignedRiderId,
      uploadProofEvidence,
      assertSupportCancellationRefundAllowed,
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

  it('prevents support and admin from manufacturing REFUNDED through the generic status route', async () => {
    row.status = 'CANCELLED';
    for (const role of ['support', 'admin']) {
      actingAs = role;
      const res = await fetch(`${base}/orders/order-1/status`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status: 'REFUNDED' }),
      });
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({
        error: { message: 'Refund status is owned by payment and return workflows' },
      });
    }
    // The payment/return service owns the financial transition; this generic
    // route must not update the order or write an event for it.
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.orderEvent.create).not.toHaveBeenCalled();
  });

  it('requires linked-case authorization through POST /cancel and blocks support PATCH cancellation', async () => {
    actingAs = 'support';
    row.status = 'PAYMENT_CONFIRMED';
    const caseId = '00000000-0000-4000-8000-000000000123';

    const postWithoutCase = await fetch(`${base}/orders/order-1/cancel`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ reason: 'support cancellation' }),
    });
    expect(postWithoutCase.status).toBe(403);
    expect(assertSupportCancellationRefundAllowed).toHaveBeenLastCalledWith(
      'order-1',
      'support-1',
      undefined,
    );

    assertSupportCancellationRefundAllowed.mockImplementationOnce(async (_orderId, _actorId, receivedCaseId) => {
      expect(receivedCaseId).toBe(caseId);
      throw forbidden('case authorization reached');
    });
    const postWithCase = await fetch(`${base}/orders/order-1/cancel`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ reason: 'support cancellation', caseId }),
    });
    expect(postWithCase.status).toBe(403);
    expect(await postWithCase.json()).toMatchObject({
      error: { message: 'case authorization reached' },
    });
    expect(assertSupportCancellationRefundAllowed).toHaveBeenLastCalledWith(
      'order-1',
      'support-1',
      caseId,
    );

    const patchCancel = await fetch(`${base}/orders/order-1/status`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'CANCELLED' }),
    });
    expect(patchCancel.status).toBe(403);
    expect(await patchCancel.json()).toMatchObject({
      error: { message: 'Support cancellation must use POST /orders/:id/cancel' },
    });
    expect(assertSupportCancellationRefundAllowed).toHaveBeenCalledTimes(2);

    // Even a same-status retry must use POST /cancel; PATCH cannot silently
    // stand in for a refund-aware cancellation response.
    row.status = 'CANCELLED';
    const patchReplay = await fetch(`${base}/orders/order-1/status`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'CANCELLED' }),
    });
    expect(patchReplay.status).toBe(403);
    expect(await patchReplay.json()).toMatchObject({
      error: { message: 'Support cancellation must use POST /orders/:id/cancel' },
    });
    expect(assertSupportCancellationRefundAllowed).toHaveBeenCalledTimes(2);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.orderEvent.create).not.toHaveBeenCalled();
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

  it('allows the picker who claimed an order to complete the floor stage', async () => {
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

  it('keeps partner and manager consoles read-only for picker-owned floor stages', async () => {
    row.status = 'PICKING';
    row.pickerId = 'picker-1';
    for (const role of ['partner', 'manager']) {
      actingAs = role;
      const res = await fetch(`${base}/orders/order-1/status`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status: 'PACKED' }),
      });
      expect(res.status).toBe(403);
    }
    expect(prisma.orderEvent.create).not.toHaveBeenCalled();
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
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      error: { details: { code: 'PROOF_REQUIRED' } },
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('prevents the assigned rider from bypassing OTP/photo proof with a direct DELIVERED status update', async () => {
    actingAs = 'rider';
    assignedRiderId = 'rider-1';
    row.status = 'IN_TRANSIT';
    const res = await fetch(`${base}/orders/order-1/status`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'DELIVERED' }),
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      error: { details: { code: 'PROOF_REQUIRED' } },
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('fails closed on proof photo upload when no feature-flag evaluator is configured', async () => {
    actingAs = 'rider';
    row.status = 'IN_TRANSIT';
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0]).toString('base64');
    const res = await fetch(`${base}/orders/order-1/delivery-proof/photo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ data: jpeg, contentType: 'image/jpeg' }),
    });
    expect(res.status).toBe(409);
    expect(uploadProofEvidence).not.toHaveBeenCalled();
  });

  it('denies same-status replay from a rider who is not assigned to the order', async () => {
    actingAs = 'rider';
    assignedRiderId = 'rider-2';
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

describe('POST /orders/:id/delivery-proof/photo — assigned rider evidence upload', () => {
  let server: Server;
  let base = '';
  let assignedRider = 'rider-1';
  const uploadProofEvidence = vi.fn(
    async (input: { orderId: string; bytes: Buffer; contentType?: string }) => ({
      url: `/orders/${input.orderId}/delivery-proof/photo/photo-1`,
      id: 'photo-1',
    }),
  );

  beforeEach(async () => {
    row.status = 'IN_TRANSIT';
    actingAs = 'rider';
    actingStore = 'store-1';
    assignedRider = 'rider-1';
    vi.clearAllMocks();
    vi.mocked(prisma.order.findUnique).mockResolvedValue(row as never);

    const app: Express = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as unknown as Record<string, unknown>).user = userFor(actingAs);
      next();
    });
    app.use('/orders', createOrderRoutes({
      assignedRiderOf: async () => assignedRider,
      isFeatureEnabled: async (key) => key === 'photo_delivery_proof',
      uploadProofEvidence,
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

  it('stores the bytes for the assigned rider and returns a server-issued evidence id', async () => {
    const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
    const data = bytes.toString('base64');
    const res = await fetch(`${base}/orders/order-1/delivery-proof/photo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ data, contentType: 'image/jpeg' }),
    });

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      url: '/orders/order-1/delivery-proof/photo/photo-1',
      id: 'photo-1',
    });
    expect(uploadProofEvidence).toHaveBeenCalledTimes(1);
    expect(uploadProofEvidence).toHaveBeenCalledWith({
      orderId: 'order-1',
      bytes,
      contentType: 'image/jpeg',
    });
  });

  it('rejects invalid or empty base64 before calling the storage seam', async () => {
    for (const data of ['***', '']) {
      const res = await fetch(`${base}/orders/order-1/delivery-proof/photo`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ data, contentType: 'image/jpeg' }),
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: { details: { code: 'INVALID_EVIDENCE' } } });
    }
    expect(uploadProofEvidence).not.toHaveBeenCalled();
  });

  it('rejects a MIME declaration that does not match the image signature', async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const res = await fetch(`${base}/orders/order-1/delivery-proof/photo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ data: png.toString('base64'), contentType: 'image/jpeg' }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { details: { code: 'INVALID_EVIDENCE' } } });
    expect(uploadProofEvidence).not.toHaveBeenCalled();
  });

  it('serves private proof bytes only through the assigned order route', async () => {
    const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
    const readProofEvidence = vi.fn(async () => ({
      orderId: 'order-1',
      bytes,
      contentType: 'image/jpeg',
    }));
    const secureApp: Express = express();
    secureApp.use(express.json());
    secureApp.use((req, _res, next) => {
      (req as unknown as Record<string, unknown>).user = userFor(actingAs);
      next();
    });
    secureApp.use('/orders', createOrderRoutes({
      assignedRiderOf: async () => assignedRider,
      readProofEvidence,
    }) as never);
    secureApp.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
      if (err instanceof AppError) {
        res.status(err.statusCode).json(err.toJson());
        return;
      }
      res.status(500).json({ error: { code: 'INTERNAL', message: 'Internal server error' } });
    });
    const secureServer = secureApp.listen(0);
    try {
      // Photo reads require a persisted VERIFIED PHOTO proof row bound to the URL.
      vi.mocked(prisma.deliveryProof.findUnique).mockResolvedValue({
        id: 'proof-1',
        orderId: 'order-1',
        riderId: 'rider-1',
        type: 'PHOTO',
        status: 'VERIFIED',
        attempts: 0,
        otpHash: null,
        photoUrl: '/orders/order-1/delivery-proof/photo/photo-1',
        verifiedAt: new Date(),
        createdAt: new Date(),
      } as never);
      const secureBase = `http://127.0.0.1:${(secureServer.address() as { port: number }).port}`;
      const response = await fetch(`${secureBase}/orders/order-1/delivery-proof/photo/photo-1`);
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      expect(response.headers.get('content-type')).toContain('image/jpeg');
      expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes);
      expect(readProofEvidence).toHaveBeenCalledWith('photo-1');
    } finally {
      vi.mocked(prisma.deliveryProof.findUnique).mockResolvedValue(null);
      await new Promise<void>((resolve) => secureServer.close(() => resolve()));
    }
  });

  it('denies a rider who does not own the active assignment', async () => {
    assignedRider = 'rider-2';
    const res = await fetch(`${base}/orders/order-1/delivery-proof/photo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ data: Buffer.from('sample').toString('base64') }),
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: { message: 'Not your delivery' } });
    expect(uploadProofEvidence).not.toHaveBeenCalled();
  });

  it('does not accept a store-staff token for rider proof upload', async () => {
    actingAs = 'manager';
    const res = await fetch(`${base}/orders/order-1/delivery-proof/photo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ data: Buffer.from('sample').toString('base64') }),
    });
    expect(res.status).toBe(403);
    expect(uploadProofEvidence).not.toHaveBeenCalled();
  });
});

describe('PATCH /orders/:id/status — verified pickup handover', () => {
  let server: Server;
  let base = '';
  let assignedRider = 'rider-1';
  let pickupGateEnabled = true;

  beforeEach(async () => {
    row.status = 'ASSIGNED';
    actingAs = 'rider';
    actingStore = 'store-1';
    assignedRider = 'rider-1';
    pickupGateEnabled = true;
    vi.clearAllMocks();
    vi.mocked(prisma.order.findUnique).mockResolvedValue(row as never);
    vi.mocked(prisma.pickupHandover.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.pickupHandover.findUnique).mockResolvedValue(null as never);

    const app: Express = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as unknown as Record<string, unknown>).user = userFor(actingAs);
      next();
    });
    app.use('/orders', createOrderRoutes({
      assignedRiderOf: async () => assignedRider,
      isFeatureEnabled: async (key) => key === 'pickup_handover_verification' && pickupGateEnabled,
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

  it('requires a valid store-issued handover code before PICKED_UP', async () => {
    vi.mocked(prisma.pickupHandover.updateMany).mockResolvedValue({ count: 0 } as never);
    vi.mocked(prisma.pickupHandover.findUnique).mockResolvedValue(null as never);

    const res = await fetch(`${base}/orders/order-1/status`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'PICKED_UP', handoverCode: 'ABC123' }),
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: { details: { code: 'PICKUP_HANDOVER_REQUIRED' } },
    });
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
  });

  it('accepts a single-use code only for the rider assigned to the order', async () => {
    vi.mocked(prisma.pickupHandover.updateMany).mockResolvedValue({ count: 1 } as never);

    const res = await fetch(`${base}/orders/order-1/status`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'PICKED_UP', handoverCode: 'ABC123' }),
    });

    expect(res.status).toBe(200);
    expect(prisma.pickupHandover.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          orderId: 'order-1',
          code: hashHandoverCode('order-1', 'ABC123'),
          redeemedAt: null,
          expiresAt: expect.objectContaining({ gt: expect.any(Date) }),
        }),
        data: expect.objectContaining({ riderId: 'rider-1', redeemedAt: expect.any(Date) }),
      }),
    );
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

  it.each([
    {
      name: 'used',
      handover: { redeemedAt: new Date(), expiresAt: new Date(Date.now() + 60_000) },
      code: 'PICKUP_HANDOVER_USED',
      status: 409,
    },
    {
      name: 'expired',
      handover: { redeemedAt: null, expiresAt: new Date(Date.now() - 60_000) },
      code: 'PICKUP_HANDOVER_EXPIRED',
      status: 409,
    },
    {
      name: 'wrong',
      handover: { redeemedAt: null, expiresAt: new Date(Date.now() + 60_000) },
      code: 'PICKUP_HANDOVER_INVALID',
      status: 409,
    },
  ])('rejects a $name handover code without moving the order', async ({ handover, code, status }) => {
    vi.mocked(prisma.pickupHandover.updateMany).mockResolvedValue({ count: 0 } as never);
    vi.mocked(prisma.pickupHandover.findUnique).mockResolvedValue(handover as never);

    const res = await fetch(`${base}/orders/order-1/status`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'PICKED_UP', handoverCode: 'ABC123' }),
    });

    expect(res.status).toBe(status);
    expect(await res.json()).toMatchObject({ error: { details: { code } } });
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
  });

  it('hides evidence belonging to a different order', async () => {
    const readProofEvidence = vi.fn(async () => ({
      orderId: 'another-order',
      bytes: Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
      contentType: 'image/jpeg',
    }));
    const secureApp: Express = express();
    secureApp.use(express.json());
    secureApp.use((req, _res, next) => {
      (req as unknown as Record<string, unknown>).user = userFor(actingAs);
      next();
    });
    secureApp.use('/orders', createOrderRoutes({
      assignedRiderOf: async () => assignedRider,
      readProofEvidence,
    }) as never);
    secureApp.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
      if (err instanceof AppError) {
        res.status(err.statusCode).json(err.toJson());
        return;
      }
      res.status(500).json({ error: { code: 'INTERNAL', message: 'Internal server error' } });
    });
    const secureServer = secureApp.listen(0);
    try {
      const secureBase = `http://127.0.0.1:${(secureServer.address() as { port: number }).port}`;
      const response = await fetch(`${secureBase}/orders/order-1/delivery-proof/photo/photo-2`);
      expect(response.status).toBe(404);
      // URL-bound proof row: mismatched photo ids are blocked before storage is touched.
      expect(readProofEvidence).not.toHaveBeenCalled();
    } finally {
      await new Promise<void>((resolve) => secureServer.close(() => resolve()));
    }
  });

  it('denies an unassigned rider before reading private evidence', async () => {
    const readProofEvidence = vi.fn(async () => ({
      orderId: 'order-1',
      bytes: Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
      contentType: 'image/jpeg',
    }));
    assignedRider = 'rider-2';
    const secureApp: Express = express();
    secureApp.use(express.json());
    secureApp.use((req, _res, next) => {
      (req as unknown as Record<string, unknown>).user = userFor(actingAs);
      next();
    });
    secureApp.use('/orders', createOrderRoutes({
      assignedRiderOf: async () => assignedRider,
      readProofEvidence,
    }) as never);
    secureApp.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
      if (err instanceof AppError) {
        res.status(err.statusCode).json(err.toJson());
        return;
      }
      res.status(500).json({ error: { code: 'INTERNAL', message: 'Internal server error' } });
    });
    const secureServer = secureApp.listen(0);
    try {
      const secureBase = `http://127.0.0.1:${(secureServer.address() as { port: number }).port}`;
      const response = await fetch(`${secureBase}/orders/order-1/delivery-proof/photo/photo-3`);
      expect(response.status).toBe(403);
      expect(readProofEvidence).not.toHaveBeenCalled();
    } finally {
      await new Promise<void>((resolve) => secureServer.close(() => resolve()));
    }
  });

  it('denies another rider before attempting to redeem the code', async () => {
    assignedRider = 'rider-2';

    const res = await fetch(`${base}/orders/order-1/status`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'PICKED_UP', handoverCode: 'ABC123' }),
    });

    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: { message: 'Not your delivery' } });
    expect(prisma.pickupHandover.updateMany).not.toHaveBeenCalled();
  });
});

