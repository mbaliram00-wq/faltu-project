import { createHmac } from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError, conflict } from '@faltu/utils/error';
import { createYoupiProvider } from './youpi.js';

vi.mock('./repository.js', () => ({
  findById: vi.fn(),
  recordYoupiWebhookDelivery: vi.fn(),
}));

import * as repo from './repository.js';
import { createPaymentRoutes } from './routes.js';

const PAYMENT_ID = '11111111-1111-4111-8111-111111111111';
const DELIVERY_ID = '22222222-2222-4222-8222-222222222222';
const WEBHOOK_SECRET = 'isolated-sandbox-only-key';
const gateway = createYoupiProvider({
  apiBase: 'http://127.0.0.1:6100',
  checkoutOrigin: 'http://127.0.0.1:7000',
  merchantId: 'sandbox-merchant',
  apiKey: 'sandbox-api-key',
  webhookSecret: WEBHOOK_SECRET,
  returnUrl: 'http://localhost:5173/orders',
  allowLoopbackHttp: true,
});

const payment = {
  id: PAYMENT_ID,
  orderId: '33333333-3333-4333-8333-333333333333',
  provider: 'youpi',
  youpiPaymentId: 'gateway-session-1',
  status: 'PENDING',
  amountPaisa: 9000,
};
const event = () => ({
  event: 'OBSERVED_SUCCESS',
  orderId: PAYMENT_ID,
  paymentId: 'gateway-session-1',
  amountPaise: 9000,
  currency: 'INR',
  method: 'UPI',
  deliveryId: DELIVERY_ID,
  timestamp: Date.now(),
});
const onConfirmed = vi.fn();
const onRefunded = vi.fn();
let server: Server;
let baseUrl: string;

beforeEach(async () => {
  vi.clearAllMocks();
  vi.mocked(repo.findById).mockResolvedValue(payment as never);
  vi.mocked(repo.recordYoupiWebhookDelivery).mockResolvedValue({ duplicate: false });
  const app = express();
  app.use('/payments/youpi/webhook', express.json({
    limit: '16kb',
    verify: (req, _res, buf) => {
      (req as Request & { rawBody?: Buffer }).rawBody = buf;
    },
  }));
  app.use('/payments', createPaymentRoutes({ youpi: gateway, onConfirmed, onRefunded }));
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.statusCode).json(err.toJson());
      return;
    }
    if ((err as { status?: number })?.status === 413) {
      res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE' } });
      return;
    }
    res.status(500).json({ error: { code: 'INTERNAL' } });
  });
  server = app.listen(0);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.once('listening', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No test HTTP port');
  baseUrl = 'http://127.0.0.1:' + address.port;
});

afterEach(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
});

it('advertises configured sandbox UPI without exposing credentials', async () => {
  const response = await fetch(baseUrl + '/payments/methods');
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(await response.json()).toEqual({ cod: true, upi: { available: true, provider: 'youpi', mode: 'sandbox' } });
});

async function sendYoupi(
  payload: Record<string, unknown>,
  tamper?: { signature?: string },
): Promise<globalThis.Response> {
  const raw = JSON.stringify(payload);
  const timestamp = String(payload['timestamp']);
  const v1 = 'sha256=' + createHmac('sha256', WEBHOOK_SECRET).update(raw).digest('hex');
  const v2 = 'sha256=' + createHmac('sha256', WEBHOOK_SECRET).update(timestamp + '.' + raw).digest('hex');
  return fetch(baseUrl + '/payments/youpi/webhook', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-gateway-signature': tamper?.signature ?? v1,
      'x-gateway-signature-v2': v2,
      'x-gateway-timestamp': timestamp,
      'x-gateway-delivery-id': String(payload['deliveryId']),
      'x-gateway-event': String(payload['event']),
    },
    body: raw,
  });
}

describe('YouPI advisory webhook route', () => {
  it('persists an authenticated receipt before responding 202, without advancing money or orders', async () => {
    const body = event();
    const response = await sendYoupi(body);
    expect(response.status).toBe(202);
    expect(await response.json()).toMatchObject({
      received: true,
      duplicate: false,
      confirmed: false,
      paymentStatus: 'PENDING',
      requiresBankReview: true,
    });
    expect(repo.recordYoupiWebhookDelivery).toHaveBeenCalledWith({
      paymentId: PAYMENT_ID,
      gatewayPaymentId: body.paymentId,
      eventName: 'OBSERVED_SUCCESS',
      rawBody: JSON.stringify(body),
      deliveryId: DELIVERY_ID,
    });
    expect(onConfirmed).not.toHaveBeenCalled();
    expect(onRefunded).not.toHaveBeenCalled();
  });

  it('acknowledges a persisted exact replay without confirming payment', async () => {
    vi.mocked(repo.recordYoupiWebhookDelivery).mockResolvedValue({ duplicate: true });
    const response = await sendYoupi(event());
    expect(response.status).toBe(202);
    expect(await response.json()).toMatchObject({ duplicate: true, confirmed: false });
    expect(onConfirmed).not.toHaveBeenCalled();
  });

  it('does not acknowledge a delivery ID reused with different signed contents', async () => {
    vi.mocked(repo.recordYoupiWebhookDelivery).mockRejectedValue(
      conflict('Delivery collision', { code: 'YOUPI_DELIVERY_CONFLICT' }),
    );
    const response = await sendYoupi(event());
    expect(response.status).toBe(409);
    expect(onConfirmed).not.toHaveBeenCalled();
  });

  it('returns a retryable error when the DB receipt cannot be committed', async () => {
    vi.mocked(repo.recordYoupiWebhookDelivery).mockRejectedValue(new Error('DB connection lost'));
    const response = await sendYoupi(event());
    expect(response.status).toBe(500);
    expect(onConfirmed).not.toHaveBeenCalled();
  });

  it('rejects callbacks referencing another valid-looking gateway session', async () => {
    const response = await sendYoupi({ ...event(), paymentId: 'gateway-session-other' });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { details: { code: 'YOUPI_SESSION_MISMATCH' } },
    });
    expect(repo.recordYoupiWebhookDelivery).not.toHaveBeenCalled();
    expect(onConfirmed).not.toHaveBeenCalled();
  });

  it('returns a retryable error if a signed event races provider-session persistence', async () => {
    vi.mocked(repo.findById).mockResolvedValue({
      ...payment, youpiPaymentId: null,
    } as never);
    const response = await sendYoupi(event());
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      error: { code: 'YOUPI_SESSION_NOT_LINKED' },
    });
    expect(repo.recordYoupiWebhookDelivery).not.toHaveBeenCalled();
    expect(onConfirmed).not.toHaveBeenCalled();
  });

  it('does not persist callbacks with invalid signatures or wrong amounts', async () => {
    const forged = await sendYoupi(event(), { signature: 'sha256=' + '0'.repeat(64) });
    expect(forged.status).toBe(401);
    const mismatched = await sendYoupi({ ...event(), amountPaise: 9001 });
    expect(mismatched.status).toBe(400);
    expect(repo.recordYoupiWebhookDelivery).not.toHaveBeenCalled();
  });

  it('treats a signed RECONCILED notification as advisory, not settlement', async () => {
    const response = await sendYoupi({
      ...event(), event: 'RECONCILED', settlementState: 'RECONCILED',
    });
    expect(response.status).toBe(202);
    expect(await response.json()).toMatchObject({ confirmed: false });
    expect(onConfirmed).not.toHaveBeenCalled();
    expect(onRefunded).not.toHaveBeenCalled();
  });

  it('rejects oversized webhook bodies before application payment routes run', async () => {
    const response = await sendYoupi({ ...event(), notes: 'x'.repeat(17_000) });
    expect(response.status).toBe(413);
    expect(repo.recordYoupiWebhookDelivery).not.toHaveBeenCalled();
  });
});
