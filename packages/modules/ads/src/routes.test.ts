import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import type { Server } from 'node:http';
import type { AuthPayload } from '@faltu/utils/auth';
import { AppError } from '@faltu/utils/error';

const service = vi.hoisted(() => ({
  createCampaign: vi.fn(),
  getCampaign: vi.fn(),
  listCampaigns: vi.fn(),
  setCampaignStatus: vi.fn(),
  rankCampaigns: vi.fn(),
  AD_STATUSES: ['DRAFT', 'ACTIVE', 'PAUSED'] as const,
}));

vi.mock('./service.js', () => service);

import { createAdsRoutes } from './routes.js';

let server: Server;
let baseUrl = '';
let actor: AuthPayload;
const canManageStore = vi.fn<(user: AuthPayload, storeId: string) => Promise<boolean>>();
const onAdEvent = vi.fn<(event: string, data: Record<string, unknown>) => Promise<void>>();

async function startServer(deps: { authorization?: boolean } = {}): Promise<void> {
  const app: Express = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as Request & { user?: AuthPayload }).user = actor;
    next();
  });
  app.use('/ads', createAdsRoutes({
    ...(deps.authorization === false ? {} : { canManageStore }),
    onAdEvent,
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

async function request(path: string, init?: RequestInit): Promise<globalThis.Response> {
  const response = await fetch(`${baseUrl}${path}`, init);
  await response.arrayBuffer();
  return response;
}

const jsonBody = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

describe('ads campaign route authorization', () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    actor = { sub: 'partner-a', role: 'partner' };
    canManageStore.mockImplementation(async (_user, storeId) => storeId === 'store-a');
    onAdEvent.mockResolvedValue(undefined);
    service.listCampaigns.mockResolvedValue([]);
    service.createCampaign.mockResolvedValue({
      id: 'campaign-a', storeId: 'store-a', productId: 'product-a',
      bidPaisa: 100, status: 'DRAFT', createdAt: '2026-11-04T00:00:00.000Z',
    });
    service.getCampaign.mockResolvedValue({
      id: 'campaign-a', storeId: 'store-a', productId: 'product-a',
      bidPaisa: 100, status: 'ACTIVE', createdAt: '2026-11-04T00:00:00.000Z',
    });
    service.setCampaignStatus.mockResolvedValue({
      id: 'campaign-a', storeId: 'store-a', productId: 'product-a',
      bidPaisa: 100, status: 'PAUSED', createdAt: '2026-11-04T00:00:00.000Z',
    });
    service.rankCampaigns.mockReturnValue([]);
    await startServer();
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  });

  it('does not expose campaign lists to buyers', async () => {
    actor = { sub: 'buyer-1', role: 'buyer' };
    const response = await request('/ads/campaigns');
    expect(response.status).toBe(403);
    expect(service.listCampaigns).not.toHaveBeenCalled();
  });

  it('requires partners to specify a store they currently own', async () => {
    const response = await request('/ads/campaigns');
    expect(response.status).toBe(403);
    expect(service.listCampaigns).not.toHaveBeenCalled();
  });

  it('lists only the partner-owned store campaigns', async () => {
    const response = await request('/ads/campaigns?storeId=store-a');
    expect(response.status).toBe(200);
    expect(service.listCampaigns).toHaveBeenCalledWith({ storeId: 'store-a', status: undefined });
  });

  it('denies campaign creation for another partner store before calling the service', async () => {
    const response = await request('/ads/campaigns', jsonBody('POST', {
      storeId: 'store-b', productId: 'product-b', bidPaisa: 100,
    }));
    expect(response.status).toBe(403);
    expect(service.createCampaign).not.toHaveBeenCalled();
  });

  it('denies changing a campaign belonging to another partner', async () => {
    service.getCampaign.mockResolvedValue({
      id: 'campaign-b', storeId: 'store-b', productId: 'product-b',
      bidPaisa: 100, status: 'ACTIVE', createdAt: '2026-11-04T00:00:00.000Z',
    });
    const response = await request('/ads/campaigns/campaign-b', jsonBody('PATCH', { status: 'PAUSED' }));
    expect(response.status).toBe(403);
    expect(service.setCampaignStatus).not.toHaveBeenCalled();
  });

  it('allows a partner to update a campaign in its owned store', async () => {
    const response = await request('/ads/campaigns/campaign-a', jsonBody('PATCH', { status: 'PAUSED' }));
    expect(response.status).toBe(200);
    expect(service.setCampaignStatus).toHaveBeenCalledWith('campaign-a', 'PAUSED');
  });

  it('allows admin global campaign listing', async () => {
    actor = { sub: 'admin-1', role: 'admin' };
    const response = await request('/ads/campaigns');
    expect(response.status).toBe(200);
    expect(service.listCampaigns).toHaveBeenCalledWith({ storeId: undefined, status: undefined });
  });

  it('binds event identity to the buyer session, not a caller-supplied userId', async () => {
    actor = { sub: 'buyer-real', role: 'buyer' };
    const response = await request('/ads/events', jsonBody('POST', {
      campaignId: 'campaign-a', type: 'click', userId: 'victim-user',
    }));
    expect(response.status).toBe(202);
    expect(onAdEvent).toHaveBeenCalledWith('ads:click', expect.objectContaining({
      campaignId: 'campaign-a', userId: 'buyer-real',
    }));
  });

  it('fails closed for partner management when store authorization is not wired', async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
    await startServer({ authorization: false });
    const response = await request('/ads/campaigns?storeId=store-a');
    expect(response.status).toBe(403);
    expect(service.listCampaigns).not.toHaveBeenCalled();
  });
});
