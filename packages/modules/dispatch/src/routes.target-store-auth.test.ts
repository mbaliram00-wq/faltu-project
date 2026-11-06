import express, { type NextFunction, type Request, type Response } from 'express';
import type { Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthPayload } from '@faltu/utils/auth';
import { AppError } from '@faltu/utils/error';

const serviceMocks = vi.hoisted(() => ({
  assignOrder: vi.fn(),
  createOffers: vi.fn(),
}));
vi.mock('./service.js', () => serviceMocks);

import { createDispatchRoutes, type DispatchRouteDeps } from './routes.js';

const ORDER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const RIDER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

let server: Server;
let baseUrl = '';

async function startServer(actor: AuthPayload, deps: DispatchRouteDeps = {}): Promise<void> {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as Request & { user?: AuthPayload }).user = actor;
    next();
  });
  app.use('/dispatch', createDispatchRoutes(deps));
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
  if (!address || typeof address === 'string') throw new Error('dispatch test server did not bind a TCP port');
  baseUrl = `http://127.0.0.1:${address.port}`;
}

async function post(path: string, body: unknown): Promise<globalThis.Response> {
  const response = await fetch(baseUrl + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  await response.arrayBuffer();
  return response;
}

async function stopServer(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}

describe('dispatch target-order store authorization', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    serviceMocks.assignOrder.mockResolvedValue({ id: 'assignment-1', orderId: ORDER_ID, riderId: RIDER_ID });
    serviceMocks.createOffers.mockResolvedValue([{ id: 'offer-1', orderId: ORDER_ID, riderId: RIDER_ID }]);
  });

  afterEach(async () => {
    if (server) await stopServer();
  });

  it.each(['partner', 'manager'])('denies %s assignment when the target order store is not authorized', async (role) => {
    const canManageOrderStore = vi.fn(async () => false);
    await startServer({ sub: role + '-1', role, storeId: 'store-from-token' }, { canManageOrderStore });

    const response = await post('/dispatch/assign', { orderId: ORDER_ID, riderId: RIDER_ID });

    expect(response.status).toBe(403);
    expect(canManageOrderStore).toHaveBeenCalledWith(
      expect.objectContaining({ sub: role + '-1', role, storeId: 'store-from-token' }),
      ORDER_ID,
    );
    expect(serviceMocks.assignOrder).not.toHaveBeenCalled();
  });

  it('allows a partner to assign within a store authorized by the server-side seam', async () => {
    const canManageOrderStore = vi.fn(async () => true);
    const actor = { sub: 'partner-1', role: 'partner', storeId: 'stale-or-different-claim' };
    await startServer(actor, { canManageOrderStore });

    const response = await post('/dispatch/assign', { orderId: ORDER_ID, riderId: RIDER_ID });

    expect(response.status).toBe(201);
    expect(canManageOrderStore).toHaveBeenCalledWith(actor, ORDER_ID);
    expect(serviceMocks.assignOrder).toHaveBeenCalledWith(ORDER_ID, RIDER_ID, actor.sub, expect.any(Object));
  });

  it('denies cross-store rider offers before calling the offer service', async () => {
    const canManageOrderStore = vi.fn(async () => false);
    await startServer({ sub: 'manager-1', role: 'manager', storeId: 'store-1' }, { canManageOrderStore });

    const response = await post('/dispatch/offers', { orderId: ORDER_ID, riderId: RIDER_ID });

    expect(response.status).toBe(403);
    expect(canManageOrderStore).toHaveBeenCalledWith(expect.objectContaining({ role: 'manager' }), ORDER_ID);
    expect(serviceMocks.createOffers).not.toHaveBeenCalled();
  });

  it('allows an authorized manager to create offers for the target order', async () => {
    const canManageOrderStore = vi.fn(async () => true);
    const actor = { sub: 'manager-1', role: 'manager', storeId: 'store-1' };
    await startServer(actor, { canManageOrderStore });

    const response = await post('/dispatch/offers', { orderId: ORDER_ID, riderId: RIDER_ID });

    expect(response.status).toBe(201);
    expect(canManageOrderStore).toHaveBeenCalledWith(actor, ORDER_ID);
    expect(serviceMocks.createOffers).toHaveBeenCalledWith(ORDER_ID, undefined, expect.any(Object), RIDER_ID);
  });

  it('fails closed for partner/manager writes when the authorization seam is missing', async () => {
    await startServer({ sub: 'partner-1', role: 'partner', storeId: 'store-1' });

    const assignment = await post('/dispatch/assign', { orderId: ORDER_ID, riderId: RIDER_ID });
    const offers = await post('/dispatch/offers', { orderId: ORDER_ID, riderId: RIDER_ID });

    expect(assignment.status).toBe(403);
    expect(offers.status).toBe(403);
    expect(serviceMocks.assignOrder).not.toHaveBeenCalled();
    expect(serviceMocks.createOffers).not.toHaveBeenCalled();
  });

  it.each(['admin', 'support'])('preserves global %s dispatch authority', async (role) => {
    const canManageOrderStore = vi.fn(async () => false);
    const actor = { sub: role + '-1', role };
    await startServer(actor, { canManageOrderStore });

    const assignment = await post('/dispatch/assign', { orderId: ORDER_ID, riderId: RIDER_ID });
    const offers = await post('/dispatch/offers', { orderId: ORDER_ID, riderId: RIDER_ID });

    expect(assignment.status).toBe(201);
    expect(offers.status).toBe(201);
    expect(canManageOrderStore).not.toHaveBeenCalled();
    expect(serviceMocks.assignOrder).toHaveBeenCalledTimes(1);
    expect(serviceMocks.createOffers).toHaveBeenCalledTimes(1);
  });
});
