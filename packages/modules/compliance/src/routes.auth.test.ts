import express, { type NextFunction, type Request, type Response } from 'express';
import type { Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthPayload } from '@faltu/utils/auth';
import { AppError } from '@faltu/utils/error';

const complianceService = vi.hoisted(() => ({
  getWelfareSummary: vi.fn(),
  listAccruals: vi.fn(),
  markFilingDeposited: vi.fn(),
}));
vi.mock('./service.js', () => complianceService);

import { createComplianceRoutes } from './routes.js';

let actor: AuthPayload;
let server: Server;
let baseUrl = '';

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as Request & { user?: AuthPayload }).user = actor;
    next();
  });
  app.use('/compliance', createComplianceRoutes());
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
  baseUrl = `http://127.0.0.1:${address.port}`;
}

async function request(path: string, init?: RequestInit): Promise<globalThis.Response> {
  const response = await fetch(baseUrl + path, init);
  await response.arrayBuffer();
  return response;
}

describe('welfare compliance route authorization', () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    actor = { sub: 'partner-1', role: 'partner' };
    complianceService.getWelfareSummary.mockResolvedValue({
      state: 'KARNATAKA', quarter: '2026-Q3', rides2W: 0, rides3W: 0,
      rides4W: 0, feePaisa: 0, filing: null,
    });
    complianceService.listAccruals.mockResolvedValue([]);
    complianceService.markFilingDeposited.mockResolvedValue({
      id: 'filing-1', state: 'KARNATAKA', quarter: '2026-Q3',
      deposited: true, depositDate: new Date('2026-10-01T00:00:00.000Z').toISOString(),
      receiptUrl: null, createdAt: '2026-10-01T00:00:00.000Z',
      updatedAt: '2026-10-01T00:00:00.000Z',
    });
    await startServer();
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  });

  it.each(['partner', 'manager', 'picker', 'packer', 'kitchen', 'supplier', 'rider', 'buyer'])(
    '%s cannot read global welfare summaries',
    async (role) => {
      actor = { sub: `${role}-1`, role };
      const response = await request('/compliance/welfare/KARNATAKA/2026-Q3');
      expect(response.status).toBe(403);
      expect(complianceService.getWelfareSummary).not.toHaveBeenCalled();
    },
  );

  it.each(['partner', 'manager', 'picker', 'packer', 'kitchen', 'supplier', 'rider', 'buyer'])(
    '%s cannot list cross-rider welfare accruals',
    async (role) => {
      actor = { sub: `${role}-1`, role };
      const response = await request('/compliance/accruals?state=KARNATAKA&quarter=2026-Q3');
      expect(response.status).toBe(403);
      expect(complianceService.listAccruals).not.toHaveBeenCalled();
    },
  );

  it.each(['admin', 'support'])('%s may read global welfare summaries and accruals', async (role) => {
    actor = { sub: `${role}-1`, role };
    const summary = await request('/compliance/welfare/KARNATAKA/2026-Q3');
    const accruals = await request('/compliance/accruals?state=KARNATAKA&quarter=2026-Q3');
    expect(summary.status).toBe(200);
    expect(accruals.status).toBe(200);
    expect(complianceService.getWelfareSummary).toHaveBeenCalledWith('KARNATAKA', '2026-Q3');
    expect(complianceService.listAccruals).toHaveBeenCalledWith({
      riderId: undefined, state: 'KARNATAKA', quarter: '2026-Q3', limit: undefined,
    });
  });

  it('preserves rider self-service and scopes it to the authenticated rider id', async () => {
    actor = { sub: 'rider-self', role: 'rider' };
    const response = await request('/compliance/welfare/me');
    expect(response.status).toBe(200);
    expect(complianceService.listAccruals).toHaveBeenCalledWith({ riderId: 'rider-self', limit: 200 });
  });

  it('denies partners from marking a filing deposited', async () => {
    const response = await request('/compliance/welfare/KARNATAKA/2026-Q3/filing', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(response.status).toBe(403);
    expect(complianceService.markFilingDeposited).not.toHaveBeenCalled();
  });

  it('allows support to mark a filing deposited', async () => {
    actor = { sub: 'support-1', role: 'support' };
    const response = await request('/compliance/welfare/KARNATAKA/2026-Q3/filing', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(response.status).toBe(200);
    expect(complianceService.markFilingDeposited).toHaveBeenCalledWith(
      'KARNATAKA', '2026-Q3', {},
    );
  });
});
