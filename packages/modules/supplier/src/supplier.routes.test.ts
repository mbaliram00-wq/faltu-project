import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import type { Server } from 'node:http';
import type { AuthPayload } from '@faltu/utils/auth';
import { AppError } from '@faltu/utils/error';

const db = vi.hoisted(() => ({
  product: {
    findFirst: vi.fn(),
  },
  replenishmentRequest: {
    create: vi.fn(),
    findMany: vi.fn(),
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  inboundReceipt: {
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    aggregate: vi.fn(),
  },
  $queryRaw: vi.fn(),
  $transaction: vi.fn(),
}));

vi.mock('@faltu/db', () => ({ prisma: db }));

import { createSupplierRoutes } from './routes.js';

let server: Server;
let baseUrl = '';
let actor: AuthPayload;
const canManageStore = vi.fn<(user: AuthPayload, storeId: string) => Promise<boolean>>();
const resolveReceiptStoreId = vi.fn<(requestId: string, receiptId: string) => Promise<string | null>>();
const applyReceipt = vi.fn<(storeId: string, lines: { productId: string; quantity: number }[], operationKey: string) => Promise<boolean>>();
const isMenuStore = vi.fn<(storeId: string) => Promise<boolean>>();

async function startServer(): Promise<void> {
  const app: Express = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as Request & { user?: AuthPayload }).user = actor;
    next();
  });
  app.use('/supplier', createSupplierRoutes({
    canManageStore,
    resolveReceiptStoreId,
    applyReceipt,
    isMenuStore,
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
  if (!address || typeof address === 'string') throw new Error('Test server did not bind a TCP address');
  baseUrl = `http://127.0.0.1:${address.port}`;
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(`${baseUrl}${path}`, init);
  // Drain the response body so the ephemeral HTTP server can close cleanly.
  await response.arrayBuffer();
  return response;
}

describe('supplier route authorization', () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    actor = { sub: 'partner-a', role: 'partner' };
    canManageStore.mockImplementation(async (_user, storeId) => storeId === 'store-a');
    resolveReceiptStoreId.mockResolvedValue('store-a');
    applyReceipt.mockResolvedValue(true);
    isMenuStore.mockResolvedValue(false);
    db.product.findFirst.mockResolvedValue({ id: 'sku-a' });
    db.replenishmentRequest.findMany.mockResolvedValue([]);
    db.$queryRaw.mockResolvedValue([]);
    db.$transaction.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => callback(db));
    db.replenishmentRequest.create.mockResolvedValue({
      id: 'replenishment-a',
      storeId: 'store-a',
      productId: 'sku-a',
      quantity: 5,
      status: 'OPEN',
      createdAt: new Date('2026-11-04T00:00:00.000Z'),
    });
    const receiptRows = new Map<string, Record<string, unknown>>();
    db.replenishmentRequest.findUnique.mockResolvedValue({
      id: 'request-a',
      storeId: 'store-a',
      productId: 'sku-a',
      quantity: 2,
      status: 'OPEN',
    });
    db.replenishmentRequest.update.mockResolvedValue({});
    db.inboundReceipt.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) =>
      receiptRows.get(where.id) ?? null);
    db.inboundReceipt.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
      const row = { ...data, receivedAt: new Date('2026-11-04T00:00:00.000Z') };
      receiptRows.set(String(row.id), row);
      return row;
    });
    db.inboundReceipt.update.mockImplementation(async ({ where, data }: {
      where: { id: string }; data: Record<string, unknown>;
    }) => {
      const row = { ...(receiptRows.get(where.id) ?? {}), ...data };
      receiptRows.set(where.id, row);
      return row;
    });
    db.inboundReceipt.aggregate.mockImplementation(async ({ where }: {
      where: { requestId: string; status?: string };
    }) => {
      const total = [...receiptRows.values()]
        .filter((row) => row.requestId === where.requestId && (!where.status || row.status === where.status))
        .reduce((sum, row) => sum + Number(row.quantity), 0);
      return { _sum: { quantity: total || null } };
    });
    await startServer();
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  });

  it('does not let a partner list the global replenishment queue', async () => {
    const response = await request('/supplier/replenishments');
    expect(response.status).toBe(403);
    expect(db.replenishmentRequest.findMany).not.toHaveBeenCalled();
  });

  it('scopes partner queue reads to a currently authorized store', async () => {
    const response = await request('/supplier/replenishments?storeId=store-a');
    expect(response.status).toBe(200);
    expect(db.replenishmentRequest.findMany).toHaveBeenCalledWith({
      where: { storeId: 'store-a' },
      include: { receipts: { select: { id: true, quantity: true, status: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  });

  it('denies queue reads for another partner store', async () => {
    const response = await request('/supplier/replenishments?storeId=store-b');
    expect(response.status).toBe(403);
    expect(db.replenishmentRequest.findMany).not.toHaveBeenCalled();
  });

  it('allows admin global queue inspection', async () => {
    actor = { sub: 'admin-1', role: 'admin' };
    const response = await request('/supplier/replenishments');
    expect(response.status).toBe(200);
    expect(db.replenishmentRequest.findMany).toHaveBeenCalledWith({
      where: {},
      include: { receipts: { select: { id: true, quantity: true, status: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  });

  it('denies partner replenishment creation for a store they do not own', async () => {
    const response = await request('/supplier/replenishments', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ storeId: 'store-b', productId: 'sku-b', quantity: 5 }),
    });
    expect(response.status).toBe(403);
    expect(db.product.findFirst).not.toHaveBeenCalled();
    expect(db.replenishmentRequest.create).not.toHaveBeenCalled();
  });

  it('rejects a replenishment SKU that does not belong to the target store', async () => {
    db.product.findFirst.mockResolvedValue(null);
    const response = await request('/supplier/replenishments', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ storeId: 'store-a', productId: 'sku-from-store-b', quantity: 5 }),
    });
    expect(response.status).toBe(404);
    expect(db.product.findFirst).toHaveBeenCalledWith({
      where: { id: 'sku-from-store-b', storeId: 'store-a' },
      select: { id: true },
    });
    expect(db.replenishmentRequest.create).not.toHaveBeenCalled();
  });

  it('does not let a buyer trigger an inbound receipt or stock restock', async () => {
    actor = { sub: 'buyer-1', role: 'buyer' };
    const response = await request('/supplier/receipts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requestId: 'request-a', receiptId: 'receipt-new', quantity: 2 }),
    });
    expect(response.status).toBe(403);
    expect(resolveReceiptStoreId).not.toHaveBeenCalled();
    expect(db.inboundReceipt.findUnique).not.toHaveBeenCalled();
    expect(applyReceipt).not.toHaveBeenCalled();
  });

  it('requires the active store entitlement before restocking goods', async () => {
    actor = { sub: 'picker-1', role: 'picker', storeId: 'store-a' };
    const response = await request('/supplier/receipts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requestId: 'request-a', receiptId: 'receipt-new', quantity: 2 }),
    });
    expect(response.status).toBe(403);
    expect(applyReceipt).not.toHaveBeenCalled();
    expect(db.inboundReceipt.create).not.toHaveBeenCalled();
  });


  it('denies a manager without an active store assignment before receiving', async () => {
    actor = { sub: 'manager-b', role: 'manager', storeId: 'store-a' };
    canManageStore.mockResolvedValue(false);
    const response = await request('/supplier/receipts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requestId: 'request-a', receiptId: 'receipt-new', quantity: 2 }),
    });
    expect(response.status).toBe(403);
    expect(resolveReceiptStoreId).toHaveBeenCalledWith('request-a', 'receipt-new');
    expect(applyReceipt).not.toHaveBeenCalled();
    expect(db.inboundReceipt.create).not.toHaveBeenCalled();
  });

  it('allows an authorized store manager to receive goods and writes stock for that store only', async () => {
    actor = { sub: 'manager-a', role: 'manager', storeId: 'store-a' };
    canManageStore.mockResolvedValue(true);
    const response = await request('/supplier/receipts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requestId: 'request-a', receiptId: 'receipt-a', quantity: 2 }),
    });
    expect(response.status).toBe(201);
    expect(resolveReceiptStoreId).toHaveBeenCalledWith('request-a', 'receipt-a');
    expect(applyReceipt).toHaveBeenCalledWith('store-a', [{ productId: 'sku-a', quantity: 2 }], 'supplier-receipt:receipt-a');
    expect(db.inboundReceipt.create).toHaveBeenCalled();
  });

  it('authorizes an idempotent receipt replay against the existing receipt store', async () => {
    actor = { sub: 'partner-b', role: 'partner' };
    resolveReceiptStoreId.mockResolvedValue('store-b');
    canManageStore.mockResolvedValue(false);
    const response = await request('/supplier/receipts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requestId: 'request-a', receiptId: 'receipt-existing', quantity: 2 }),
    });
    expect(response.status).toBe(403);
    expect(resolveReceiptStoreId).toHaveBeenCalledWith('request-a', 'receipt-existing');
    expect(db.inboundReceipt.findUnique).not.toHaveBeenCalled();
    expect(applyReceipt).not.toHaveBeenCalled();
  });

  it('fails closed when store authorization dependencies are absent', async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as Request & { user?: AuthPayload }).user = actor;
      next();
    });
    app.use('/supplier', createSupplierRoutes());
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
    if (!address || typeof address === 'string') throw new Error('Test server did not bind a TCP address');
    baseUrl = `http://127.0.0.1:${address.port}`;
    const response = await request('/supplier/replenishments?storeId=store-a');
    expect(response.status).toBe(403);
    const receipt = await request('/supplier/receipts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requestId: 'request-a', receiptId: 'receipt-new', quantity: 2 }),
    });
    expect(receipt.status).toBe(404);
    expect(applyReceipt).not.toHaveBeenCalled();
  });
  it('requires a stable receiptId or Idempotency-Key instead of generating one server-side', async () => {
    const response = await request('/supplier/receipts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requestId: 'request-a', quantity: 2 }),
    });
    expect(response.status).toBe(400);
    expect(resolveReceiptStoreId).not.toHaveBeenCalled();
    expect(db.inboundReceipt.create).not.toHaveBeenCalled();
    expect(applyReceipt).not.toHaveBeenCalled();
  });

  it('accepts Idempotency-Key as the stable receipt identifier', async () => {
    const response = await request('/supplier/receipts', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': 'receipt-header-0001' },
      body: JSON.stringify({ requestId: 'request-a', quantity: 2 }),
    });
    expect(response.status).toBe(201);
    expect(resolveReceiptStoreId).toHaveBeenCalledWith('request-a', 'receipt-header-0001');
    expect(applyReceipt).toHaveBeenCalledWith(
      'store-a',
      [{ productId: 'sku-a', quantity: 2 }],
      'supplier-receipt:receipt-header-0001',
    );
  });

});
