import express, { type NextFunction, type Request, type Response } from 'express';
import type { Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthPayload } from '@faltu/utils/auth';
import { AppError } from '@faltu/utils/error';

const dispatchService = vi.hoisted(() => ({
  assignOrder: vi.fn(),
  createOffers: vi.fn(),
}));
vi.mock('./service.js', () => dispatchService);

import { createDispatchRoutes } from './routes.js';

let actor: AuthPayload;
let server: Server;
let baseUrl = '';
const canManageOrderStore = vi.fn<(user: AuthPayload, orderId: string) => Promise<boolean>>();

async function startServer(withAuthorization = true): Promise<void> {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as Request & { user?: AuthPayload }).user = actor;
    next();
  });
  app.use('/dispatch', createDispatchRoutes({
    ...(withAuthorization ? { canManageOrderStore } : {}),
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

async function post(path: string, body: unknown): Promise<Response> {
  const response = await fetch(baseUrl + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  await response.arrayBuffer();
  return response;
}

const ORDER_A = '11111111-1111-4111-8111-111111111111';
const ORDER_B = '22222222-2222-4222-8222-222222222222';

describe('dispatch order store authorization', () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    actor = { sub: 'partner-a', role: 'partner', storeId: 'store-a' };
    canManageOrderStore.mockImplementation(async (_user, orderId) => orderId === ORDER_A);
    dispatchService.assignOrder.mockResolvedValue({ id: 'assignment-a', orderId: ORDER_A, riderId: 'rider-a', status: 'ASSIGNED' });
    dispatchService.createOffers.mockResolvedValue([{ id: 'offer-a', orderId: ORDER_A, riderId: 'rider-a', status: 'OFFERED' }]);
    await startServer();
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  });

  it('denies a partner assignment for an order at another store', async () => {
    const response = await post('/dispatch/assign', { orderId: ORDER_B, riderId: '33333333-3333-4333-8333-333333333333' });
    expect(response.status).toBe(403);
    expect(canManageOrderStore).toHaveBeenCalledWith(actor, ORDER_B);
    expect(dispatchService.assignOrder).not.toHaveBeenCalled();
  });

  it('allows assignment for an order in the partner-owned store', async () => {
    const response = await post('/dispatch/assign', { orderId: ORDER_A, riderId: '33333333-3333-4333-8333-333333333333' });
    expect(response.status).toBe(201);
    expect(canManageOrderStore).toHaveBeenCalledWith(actor, ORDER_A);
    expect(dispatchService.assignOrder).toHaveBeenCalledWith(
      ORDER_A,
      '33333333-3333-4333-8333-333333333333',
      actor.sub,
      expect.objectContaining({ canManageOrderStore }),
    );
  });

  it('denies offers for an order outside the manager assignment', async () => {
    actor = { sub: 'manager-a', role: 'manager', storeId: 'store-a' };
    canManageOrderStore.mockResolvedValue(false);
    const response = await post('/dispatch/offers', { orderId: ORDER_B });
    expect(response.status).toBe(403);
    expect(dispatchService.createOffers).not.toHaveBeenCalled();
  });

  it('allows a manager to create offers for an order in the active assigned store', async () => {
    actor = { sub: 'manager-a', role: 'manager', storeId: 'store-a' };
    const response = await post('/dispatch/offers', { orderId: ORDER_A });
    expect(response.status).toBe(201);
    expect(dispatchService.createOffers).toHaveBeenCalledWith(
      ORDER_A,
      undefined,
      expect.objectContaining({ canManageOrderStore }),
      undefined,
    );
  });

  it('keeps admin/support global dispatch access', async () => {
    actor = { sub: 'support-1', role: 'support' };
    const response = await post('/dispatch/offers', { orderId: ORDER_B });
    expect(response.status).toBe(201);
    expect(canManageOrderStore).not.toHaveBeenCalled();
    expect(dispatchService.createOffers).toHaveBeenCalledOnce();
  });

  it('fails closed for partner dispatch writes when the authorization dependency is missing', async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
    await startServer(false);
    const response = await post('/dispatch/assign', { orderId: ORDER_A });
    expect(response.status).toBe(403);
    expect(dispatchService.assignOrder).not.toHaveBeenCalled();
  });
});
