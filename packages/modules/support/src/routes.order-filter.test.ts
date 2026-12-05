import express, { type NextFunction, type Request, type Response } from 'express';
import type { Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '@faltu/utils/error';

const supportService = vi.hoisted(() => ({
  createCase: vi.fn(),
  listCases: vi.fn(),
  getCase: vi.fn(),
  getCaseTimeline: vi.fn(),
  replyToCase: vi.fn(),
  updateCase: vi.fn(),
}));
vi.mock('./service.js', () => supportService);
vi.mock('@faltu/utils/auth', () => ({
  requireAuth: (req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { user?: { sub: string; role: string } }).user = {
      sub: 'support-1',
      role: 'support',
    };
    next();
  },
}));

import { createSupportRoutes } from './routes.js';

let server: Server;
let baseUrl = '';

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json());
  app.use('/support', createSupportRoutes({ classify: async () => ({ intent: 'other' }) }));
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

describe('support case order filter route contract', () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    supportService.listCases.mockResolvedValue([]);
    await startServer();
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  });

  it('passes a valid exact order UUID to the service query', async () => {
    const orderId = '00000000-0000-4000-8000-000000000123';
    const response = await fetch(`${baseUrl}/support?orderId=${orderId}&limit=200`);
    await response.arrayBuffer();

    expect(response.status).toBe(200);
    expect(supportService.listCases).toHaveBeenCalledWith(
      expect.objectContaining({ orderId, limit: 200 }),
    );
  });

  it.each(['not-a-uuid', ' ', 'x'.repeat(80)])(
    'rejects malformed order ids (%s) before querying',
    async (orderId) => {
      const response = await fetch(
        `${baseUrl}/support?orderId=${encodeURIComponent(orderId)}`,
      );
      await response.arrayBuffer();
      expect(response.status).toBe(400);
      expect(supportService.listCases).not.toHaveBeenCalled();
    },
  );

  it('forwards the authenticated viewer to timeline authorization', async () => {
    supportService.getCase.mockResolvedValue({
      id: 'c1',
      buyerId: null,
      riderId: null,
      orderId: 'ord-1',
    });
    supportService.getCaseTimeline.mockResolvedValue({
      caseId: 'c1',
      orderId: 'ord-1',
      entries: [],
    });

    const response = await fetch(`${baseUrl}/support/c1/timeline`);
    await response.arrayBuffer();

    expect(response.status).toBe(200);
    expect(supportService.getCaseTimeline).toHaveBeenCalledWith(
      'c1',
      expect.anything(),
      { role: 'support', id: 'support-1' },
    );
  });
});
