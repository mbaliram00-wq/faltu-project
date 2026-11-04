import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import type { Server } from 'node:http';
import { AppError } from '@faltu/utils/error';

vi.mock('@faltu/db', () => ({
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
    store: { findUnique: vi.fn().mockResolvedValue({ isOpen: true }) },
    staff: { findFirst: vi.fn().mockResolvedValue(null), findMany: vi.fn().mockResolvedValue([]) },
    deliveryProof: { findUnique: vi.fn().mockResolvedValue(null) },
    pickupHandover: { findUnique: vi.fn().mockResolvedValue(null), updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn({})),
  },
}));

import { prisma } from '@faltu/db';
import { createOrderRoutes } from './routes.js';

const orderRow = {
  id: 'order-1',
  buyerId: 'buyer-1',
  storeId: 'store-1',
  status: 'DELIVERED',
  totalPaisa: 12000,
  createdAt: new Date(),
  updatedAt: new Date(),
  version: 2,
  items: [],
  store: { name: 'Test Store', lat: null, lng: null },
};

let assignedRiderId = 'rider-1';
let actingSub = 'rider-1';
let actingRole = 'rider';
let photoProofEnabled = false;
let evidenceOrderId = 'order-1';
const imageBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
const uploadProofEvidence = vi.fn().mockResolvedValue({ id: 'photo-1', url: '/private/photo-1' });
const readProofEvidence = vi.fn(async () => ({
  orderId: evidenceOrderId,
  bytes: imageBytes,
  contentType: 'image/jpeg',
}));

describe('private delivery proof photo route', () => {
  let server: Server;
  let base = '';

  beforeEach(async () => {
    assignedRiderId = 'rider-1';
    actingSub = 'rider-1';
    actingRole = 'rider';
    photoProofEnabled = false;
    evidenceOrderId = 'order-1';
    vi.clearAllMocks();
    vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow as never);
    vi.mocked(prisma.deliveryProof.findUnique).mockResolvedValue({
      id: 'proof-1',
      orderId: 'order-1',
      riderId: 'rider-1',
      type: 'PHOTO',
      status: 'VERIFIED',
      attempts: 0,
      otpHash: 'private-proof-digest',
      photoUrl: '/orders/order-1/delivery-proof/photo/photo-1',
      verifiedAt: new Date(),
      createdAt: new Date(),
      requestedAt: null,
      expiresAt: null,
      requestedNonce: 'private-challenge-nonce',
    } as never);
    readProofEvidence.mockImplementation(async () => ({
      orderId: evidenceOrderId,
      bytes: imageBytes,
      contentType: 'image/jpeg',
    }));

    const app: Express = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as unknown as Record<string, unknown>).user = {
        sub: actingSub,
        role: actingRole,
      };
      next();
    });
    app.use('/orders', createOrderRoutes({
      assignedRiderOf: async () => assignedRiderId,
      readProofEvidence,
      uploadProofEvidence,
      isFeatureEnabled: async (key) => key !== 'photo_delivery_proof' || photoProofEnabled,
    }) as never);
    app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
      if (err instanceof AppError) {
        res.status(err.statusCode).json(err.toJson());
        return;
      }
      res.status(500).json({ error: { code: 'INTERNAL', message: 'Internal server error' } });
    });
    server = app.listen(0);
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.once('listening', resolve);
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('test server did not bind a TCP address');
    base = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  });

  it('serves a private proof image to the rider assigned to that order', async () => {
    const response = await fetch(`${base}/orders/order-1/delivery-proof/photo/photo-1`);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('content-type')).toContain('image/jpeg');
    expect(Buffer.from(await response.arrayBuffer())).toEqual(imageBytes);
  });

  it('never exposes OTP hashes or challenge nonces in rider proof reads', async () => {
    const response = await fetch(`${base}/orders/order-1/delivery-proof`);
    expect(response.status).toBe(200);
    const body = await response.json() as Record<string, unknown>;
    expect(body).not.toHaveProperty('otpHash');
    expect(body).not.toHaveProperty('requestedNonce');
  });

  it('allows the owning buyer to read proof metadata for their order', async () => {
    actingSub = 'buyer-1';
    actingRole = 'buyer';
    const response = await fetch(`${base}/orders/order-1/delivery-proof`);
    expect(response.status).toBe(200);
    const body = await response.json() as Record<string, unknown>;
    expect(body).toMatchObject({
      orderId: 'order-1',
      status: 'VERIFIED',
      photoUrl: '/orders/order-1/delivery-proof/photo/photo-1',
    });
    expect(body).not.toHaveProperty('otpHash');
    expect(body).not.toHaveProperty('requestedNonce');
  });

  it('does not reveal proof metadata to another buyer', async () => {
    actingSub = 'buyer-elsewhere';
    actingRole = 'buyer';
    const response = await fetch(`${base}/orders/order-1/delivery-proof`);
    expect(response.status).toBe(404);
  });

  it('allows the owning buyer to read their delivered order proof photo', async () => {
    actingSub = 'buyer-1';
    actingRole = 'buyer';
    const response = await fetch(`${base}/orders/order-1/delivery-proof/photo/photo-1`);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(Buffer.from(await response.arrayBuffer())).toEqual(imageBytes);
  });

  it('does not reveal a proof photo to another buyer', async () => {
    actingSub = 'buyer-elsewhere';
    actingRole = 'buyer';
    const response = await fetch(`${base}/orders/order-1/delivery-proof/photo/photo-1`);
    expect(response.status).toBe(404);
    expect(readProofEvidence).not.toHaveBeenCalled();
  });

  it('requires the verified proof row to reference the requested photo id', async () => {
    vi.mocked(prisma.deliveryProof.findUnique).mockResolvedValue({
      id: 'proof-1',
      orderId: 'order-1',
      riderId: 'rider-1',
      type: 'PHOTO',
      status: 'VERIFIED',
      attempts: 0,
      otpHash: null,
      photoUrl: '/orders/order-1/delivery-proof/photo/other-photo',
      verifiedAt: new Date(),
      createdAt: new Date(),
    } as never);
    const response = await fetch(`${base}/orders/order-1/delivery-proof/photo/photo-1`);
    expect(response.status).toBe(404);
    expect(readProofEvidence).not.toHaveBeenCalled();
  });

  it('denies an unassigned rider before reading evidence bytes', async () => {
    assignedRiderId = 'rider-2';
    const response = await fetch(`${base}/orders/order-1/delivery-proof/photo/photo-1`);
    expect(response.status).toBe(403);
    expect(readProofEvidence).not.toHaveBeenCalled();
  });

  it('does not return evidence belonging to a different order', async () => {
    evidenceOrderId = 'order-elsewhere';
    const response = await fetch(`${base}/orders/order-1/delivery-proof/photo/photo-1`);
    expect(response.status).toBe(404);
  });

  it('accepts a validated photo upload when the feature flag is enabled', async () => {
    photoProofEnabled = true;
    const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const response = await fetch(`${base}/orders/order-1/delivery-proof/photo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ data: bytes.toString('base64'), contentType: 'image/jpeg' }),
    });
    expect(response.status).toBe(201);
    expect(uploadProofEvidence).toHaveBeenCalledWith({
      orderId: 'order-1',
      bytes: expect.any(Buffer),
      contentType: 'image/jpeg',
    });
  });

  it('rejects mismatched photo MIME and signature before storage', async () => {
    photoProofEnabled = true;
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const response = await fetch(`${base}/orders/order-1/delivery-proof/photo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ data: png.toString('base64'), contentType: 'image/jpeg' }),
    });
    expect(response.status).toBe(400);
    expect(uploadProofEvidence).not.toHaveBeenCalled();
  });

  it('fails closed when the photo-proof feature flag is disabled', async () => {
    const response = await fetch(`${base}/orders/order-1/delivery-proof/photo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        data: Buffer.from([0xff, 0xd8, 0xff]).toString('base64'),
        contentType: 'image/jpeg',
      }),
    });
    expect(response.status).toBe(409);
    expect(uploadProofEvidence).not.toHaveBeenCalled();
  });
});
