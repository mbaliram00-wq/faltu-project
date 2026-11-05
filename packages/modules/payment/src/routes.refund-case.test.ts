import express, { type NextFunction, type Request, type Response } from 'express';
import type { Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '@faltu/utils/error';

const authState = vi.hoisted(() => ({ role: 'admin' }));
const paymentService = vi.hoisted(() => ({
  canRefundPayment: vi.fn(() => true),
  markRefunded: vi.fn(),
}));
vi.mock('./service.js', () => paymentService);
vi.mock('@faltu/utils/auth', () => ({
  requireAuth: (req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { user?: { sub: string; role: string } }).user = {
      sub: 'staff-1',
      role: authState.role,
    };
    next();
  },
}));

import { createPaymentRoutes } from './routes.js';

let server: Server;
let baseUrl = '';

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json());
  app.use('/payments', createPaymentRoutes());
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

describe('manual refund case attribution route', () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    paymentService.canRefundPayment.mockReturnValue(true);
    authState.role = 'admin';
    await startServer();
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  });

  it('rejects an Admin-supplied caseId so the Support audit author is never misattributed', async () => {
    const response = await fetch(
      `${baseUrl}/payments/11111111-1111-4111-8111-111111111111/refund`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ caseId: '22222222-2222-4222-8222-222222222222' }),
      },
    );
    await response.arrayBuffer();

    expect(response.status).toBe(403);
    expect(paymentService.markRefunded).not.toHaveBeenCalled();
  });

  it('requires Support to provide a caseId', async () => {
    authState.role = 'support';
    const response = await fetch(
      `${baseUrl}/payments/11111111-1111-4111-8111-111111111111/refund`,
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' },
    );
    await response.arrayBuffer();

    expect(response.status).toBe(403);
    expect(paymentService.markRefunded).not.toHaveBeenCalled();
  });
});
