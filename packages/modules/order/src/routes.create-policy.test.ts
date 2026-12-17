import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import type { Server } from 'node:http';
import { AppError } from '@faltu/utils/error';

// The live checkout guards must reject before any order, payment or inventory I/O.
vi.mock('@faltu/db', () => ({
  prisma: {
    order: { findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn() },
    staff: { findMany: vi.fn().mockResolvedValue([]) },
    orderCreationIdempotency: { updateMany: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
  },
}));

import { prisma } from '@faltu/db';
import { createOrderRoutes } from './routes.js';

const body = {
  storeId: '22222222-2222-4222-8222-222222222222',
  items: [{ productId: '33333333-3333-4333-8333-333333333333', quantity: 1 }],
};

let role = 'buyer';
let server: Server;
let base = '';

describe('POST /orders order-creation policy', () => {
  beforeEach(async () => {
    vi.stubEnv('NODE_ENV', 'production');
    role = 'buyer';
    vi.clearAllMocks();
    const app: Express = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as unknown as Record<string, unknown>).user = { sub: '11111111-1111-4111-8111-111111111111', role };
      next();
    });
    app.use('/orders', createOrderRoutes());
    app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
      if (err instanceof AppError) {
        res.status(err.statusCode).json(err.toJson());
        return;
      }
      res.status(500).json({ error: { code: 'INTERNAL', message: 'Unexpected failure' } });
    });
    server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('test server failed to bind');
    base = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    vi.unstubAllEnvs();
  });

  it('rejects a missing destination before claiming an order key', async () => {
    const response = await fetch(`${base}/orders`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'Idempotency-Key': 'create-with-no-pin-001' },
      body: JSON.stringify(body),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { details: { code: 'PIN_REQUIRED' } } });
    expect(prisma.order.create).not.toHaveBeenCalled();
  });

  it('rejects missing Idempotency-Key with an otherwise valid delivery pin', async () => {
    const response = await fetch(`${base}/orders`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...body, deliveryLat: 25.61, deliveryLng: 85.13 }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { details: { code: 'IDEMPOTENCY_KEY_REQUIRED' } },
    });
    expect(prisma.order.create).not.toHaveBeenCalled();
  });

  it('rejects a partial delivery pin before claiming order creation', async () => {
    const response = await fetch(`${base}/orders`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'Idempotency-Key': 'create-partial-pin-001' },
      body: JSON.stringify({ ...body, deliveryLat: 25.61, paymentMethod: 'COD' }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { details: { code: 'PIN_REQUIRED' } } });
    expect(prisma.order.create).not.toHaveBeenCalled();
  });

  it('fails closed if the production pricing/serviceability dependency is missing', async () => {
    const response = await fetch(`${base}/orders`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'Idempotency-Key': 'create-without-guard-001' },
      body: JSON.stringify({
        ...body,
        paymentMethod: 'COD',
        deliveryLat: 25.61,
        deliveryLng: 85.13,
      }),
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { details: { code: 'DIRECT_ORDER_PRICING_UNAVAILABLE' } },
    });
    expect(prisma.order.create).not.toHaveBeenCalled();
  });

  it.each([undefined, 'PREPAID'] as const)(
    'rejects unavailable prepaid checkout (tender %s) before claiming an order in development',
    async (paymentMethod) => {
      // Match the COD-only demo runtime, not the separate production pin/pricing guards.
      vi.stubEnv('NODE_ENV', 'development');
      const response = await fetch(`${base}/orders`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'Idempotency-Key': 'create-prepaid-disabled-001' },
        body: JSON.stringify({ ...body, paymentMethod }),
      });
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        error: { details: { code: 'ONLINE_PAYMENT_UNAVAILABLE' } },
      });
      expect(prisma.orderCreationIdempotency.updateMany).not.toHaveBeenCalled();
      expect(prisma.orderCreationIdempotency.findUnique).not.toHaveBeenCalled();
      expect(prisma.orderCreationIdempotency.create).not.toHaveBeenCalled();
      expect(prisma.order.create).not.toHaveBeenCalled();
    },
  );

  it('rejects a rider identity creating a buyer order before business side effects', async () => {
    role = 'rider';
    const response = await fetch(`${base}/orders`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'Idempotency-Key': 'create-rider-forbidden-001' },
      body: JSON.stringify({ ...body, deliveryLat: 25.61, deliveryLng: 85.13 }),
    });
    expect(response.status).toBe(403);
    expect(prisma.order.create).not.toHaveBeenCalled();
  });
});
