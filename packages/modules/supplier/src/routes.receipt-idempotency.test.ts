import express, { type NextFunction, type Request, type Response } from 'express';
import type { Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '@faltu/utils/error';

const supplierService = vi.hoisted(() => ({
  createReplenishment: vi.fn(),
  listReplenishments: vi.fn(),
  receiveReplenishment: vi.fn(),
}));
vi.mock('./service.js', () => supplierService);
vi.mock('@faltu/utils/auth', () => ({
  requireAuth: (req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { user?: { sub: string; role: string } }).user = {
      sub: 'partner-1',
      role: 'partner',
    };
    next();
  },
}));

import { createSupplierRoutes } from './routes.js';

let server: Server;
let baseUrl = '';

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json());
  app.use('/supplier', createSupplierRoutes({
    canManageStore: async (_user, storeId) => storeId === 'store-1',
    resolveReceiptStoreId: async () => 'store-1',
    isMenuStore: async () => true,
  }));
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
  if (!address || typeof address === 'string') throw new Error('test server did not bind a TCP port');
  baseUrl = `http://127.0.0.1:${address.port}`;
}

async function post(body: unknown): Promise<globalThis.Response> {
  const response = await fetch(baseUrl + '/supplier/receipts', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  await response.arrayBuffer();
  return response;
}

describe('supplier receipt route idempotency contract', () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    supplierService.receiveReplenishment.mockResolvedValue({
      id: 'receipt-1',
      requestId: 'request-1',
      storeId: 'store-1',
      productId: 'product-1',
      quantity: 2,
      coldChain: false,
      receivedAt: new Date('2026-11-04T00:00:00.000Z').toISOString(),
    });
    await startServer();
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  });

  it('requires a stable client-generated receiptId', async () => {
    const response = await post({ requestId: 'request-1', quantity: 2 });
    expect(response.status).toBe(400);
    expect(supplierService.receiveReplenishment).not.toHaveBeenCalled();
  });

  it.each(['bad key', 'x'.repeat(129)])(
    'rejects malformed receipt ids (%s)',
    async (receiptId) => {
      const response = await post({ requestId: 'request-1', quantity: 2, receiptId });
      expect(response.status).toBe(400);
      expect(supplierService.receiveReplenishment).not.toHaveBeenCalled();
    },
  );

  it('passes the same receiptId through for retry-safe processing', async () => {
    const response = await post({
      requestId: 'request-1',
      quantity: 2,
      receiptId: 'stable-receipt-key',
    });
    expect(response.status).toBe(201);
    expect(supplierService.receiveReplenishment).toHaveBeenCalledWith(
      {
        requestId: 'request-1',
        quantity: 2,
        coldChain: false,
        receiptId: 'stable-receipt-key',
      },
      expect.objectContaining({ isMenuStore: expect.any(Function) }),
    );
  });
  it('accepts the stable Idempotency-Key header when receiptId is omitted', async () => {
    const response = await fetch(baseUrl + '/supplier/receipts', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'Idempotency-Key': 'receipt-header-key-0001',
      },
      body: JSON.stringify({ requestId: 'request-1', quantity: 2 }),
    });
    await response.arrayBuffer();
    expect(response.status).toBe(201);
    expect(supplierService.receiveReplenishment).toHaveBeenCalledWith(
      {
        requestId: 'request-1',
        quantity: 2,
        coldChain: false,
        receiptId: 'receipt-header-key-0001',
      },
      expect.objectContaining({ isMenuStore: expect.any(Function) }),
    );
  });

});
