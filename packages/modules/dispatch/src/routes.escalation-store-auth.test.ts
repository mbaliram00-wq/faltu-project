import express, { type NextFunction, type Request, type Response } from 'express';
import type { Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthPayload } from '@faltu/utils/auth';
import { AppError } from '@faltu/utils/error';

const serviceMocks = vi.hoisted(() => ({
  listEscalations: vi.fn(),
  resolveEscalation: vi.fn(),
  reassignEscalation: vi.fn(),
}));
vi.mock('./service.js', () => serviceMocks);

import { createDispatchRoutes, type DispatchRouteDeps } from './routes.js';

const ORDER_ONE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ORDER_TWO = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const ESCALATION_ONE = '11111111-1111-4111-8111-111111111111';
const RIDER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const eventOne = {
  id: ESCALATION_ONE,
  orderId: ORDER_ONE,
  reason: 'NO_GOOD_MATCH',
  bestScore: 0.4,
  at: '2026-11-06T00:00:00.000Z',
};
const eventTwo = {
  id: '22222222-2222-4222-8222-222222222222',
  orderId: ORDER_TWO,
  reason: 'RIDER_OFFLINE_MID_DELIVERY',
  bestScore: 0,
  at: '2026-11-06T00:01:00.000Z',
};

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
  baseUrl = 'http://127.0.0.1:' + address.port;
}

async function send(method: 'GET' | 'POST', path: string, body?: unknown): Promise<globalThis.Response> {
  const response = await fetch(baseUrl + path, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  await response.arrayBuffer();
  return response;
}

async function stopServer(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}

describe('dispatch escalation store authorization', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    serviceMocks.listEscalations.mockResolvedValue([eventOne, eventTwo]);
    serviceMocks.resolveEscalation.mockImplementation(async (_deps: unknown, id: string) => ({
      ...(id === ESCALATION_ONE ? eventOne : eventTwo),
      resolvedAt: '2026-11-06T00:02:00.000Z',
    }));
    serviceMocks.reassignEscalation.mockImplementation(async (_deps: unknown, id: string) => ({
      escalation: { ...(id === ESCALATION_ONE ? eventOne : eventTwo), resolvedAt: '2026-11-06T00:02:00.000Z' },
      assignment: { id: 'assignment-1', orderId: ORDER_ONE, riderId: RIDER_ID },
    }));
  });

  afterEach(async () => {
    if (server) await stopServer();
  });

  it.each(['partner', 'manager'])('filters %s escalation list by persisted target-store access', async (role) => {
    const canManageOrderStores = vi.fn(async (_user: AuthPayload, orderIds: string[]) => [ORDER_ONE]);
    await startServer(
      { sub: role + '-1', role, storeId: 'token-store' },
      { canManageOrderStores },
    );

    const response = await send('GET', '/dispatch/escalations');
    const payload = await response.json() as { escalations: Array<{ id: string; orderId: string }> };

    expect(response.status).toBe(200);
    expect(payload.escalations).toEqual([eventOne]);
    expect(canManageOrderStores).toHaveBeenCalledWith(
      expect.objectContaining({ role, storeId: 'token-store' }),
      [ORDER_ONE, ORDER_TWO],
    );
  });

  it('returns no partner/manager events when batch authorization is missing', async () => {
    await startServer({ sub: 'partner-1', role: 'partner', storeId: 'store-1' });

    const response = await send('GET', '/dispatch/escalations');
    const payload = await response.json() as { escalations: unknown[] };

    expect(response.status).toBe(200);
    expect(payload.escalations).toEqual([]);
  });

  it.each(['partner', 'manager'])('denies %s resolution outside the target store', async (role) => {
    const canManageOrderStore = vi.fn(async () => false);
    await startServer(
      { sub: role + '-1', role, storeId: 'store-1' },
      { canManageOrderStore },
    );

    const response = await send(
      'POST',
      '/dispatch/escalations/' + ESCALATION_ONE + '/resolve',
      { note: 'handled' },
    );

    expect(response.status).toBe(403);
    expect(canManageOrderStore).toHaveBeenCalledWith(expect.objectContaining({ role }), ORDER_ONE);
    expect(serviceMocks.resolveEscalation).not.toHaveBeenCalled();
  });

  it('denies reassignment outside the target store before calling the service', async () => {
    const canManageOrderStore = vi.fn(async () => false);
    await startServer(
      { sub: 'manager-1', role: 'manager', storeId: 'store-1' },
      { canManageOrderStore },
    );

    const response = await send(
      'POST',
      '/dispatch/escalations/' + ESCALATION_ONE + '/reassign',
      { riderId: RIDER_ID },
    );

    expect(response.status).toBe(403);
    expect(canManageOrderStore).toHaveBeenCalledWith(expect.objectContaining({ role: 'manager' }), ORDER_ONE);
    expect(serviceMocks.reassignEscalation).not.toHaveBeenCalled();
  });

  it('fails closed for partner/manager writes when target-store authorization is missing', async () => {
    await startServer({ sub: 'manager-1', role: 'manager', storeId: 'store-1' });

    const resolve = await send('POST', '/dispatch/escalations/' + ESCALATION_ONE + '/resolve', {});
    const reassign = await send('POST', '/dispatch/escalations/' + ESCALATION_ONE + '/reassign', { riderId: RIDER_ID });

    expect(resolve.status).toBe(403);
    expect(reassign.status).toBe(403);
    expect(serviceMocks.resolveEscalation).not.toHaveBeenCalled();
    expect(serviceMocks.reassignEscalation).not.toHaveBeenCalled();
  });

  it('allows a manager to resolve an escalation for an authorized target order', async () => {
    const canManageOrderStore = vi.fn(async () => true);
    await startServer(
      { sub: 'manager-1', role: 'manager', storeId: 'store-1' },
      { canManageOrderStore },
    );

    const response = await send('POST', '/dispatch/escalations/' + ESCALATION_ONE + '/resolve', { note: 'handled' });

    expect(response.status).toBe(200);
    expect(canManageOrderStore).toHaveBeenCalledWith(expect.objectContaining({ role: 'manager' }), ORDER_ONE);
    expect(serviceMocks.resolveEscalation).toHaveBeenCalledTimes(1);
  });

  it('allows a partner to reassign an escalation for an authorized target order', async () => {
    const canManageOrderStore = vi.fn(async () => true);
    await startServer(
      { sub: 'partner-1', role: 'partner', storeId: 'store-1' },
      { canManageOrderStore },
    );

    const response = await send('POST', '/dispatch/escalations/' + ESCALATION_ONE + '/reassign', { riderId: RIDER_ID });

    expect(response.status).toBe(201);
    expect(canManageOrderStore).toHaveBeenCalledWith(expect.objectContaining({ role: 'partner' }), ORDER_ONE);
    expect(serviceMocks.reassignEscalation).toHaveBeenCalledTimes(1);
  });

  it.each(['admin', 'support'])('preserves global %s escalation access', async (role) => {
    const canManageOrderStore = vi.fn(async () => false);
    const canManageOrderStores = vi.fn(async () => []);
    await startServer(
      { sub: role + '-1', role },
      { canManageOrderStore, canManageOrderStores },
    );

    const list = await send('GET', '/dispatch/escalations');
    const payload = await list.json() as { escalations: unknown[] };
    const resolve = await send('POST', '/dispatch/escalations/' + ESCALATION_ONE + '/resolve', {});
    const reassign = await send('POST', '/dispatch/escalations/' + ESCALATION_ONE + '/reassign', { riderId: RIDER_ID });

    expect(payload.escalations).toHaveLength(2);
    expect(resolve.status).toBe(200);
    expect(reassign.status).toBe(201);
    expect(canManageOrderStore).not.toHaveBeenCalled();
    expect(canManageOrderStores).not.toHaveBeenCalled();
    expect(serviceMocks.resolveEscalation).toHaveBeenCalledTimes(1);
    expect(serviceMocks.reassignEscalation).toHaveBeenCalledTimes(1);
  });
});
