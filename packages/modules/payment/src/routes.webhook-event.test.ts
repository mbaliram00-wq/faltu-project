import express from 'express';
import type { Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./service.js', () => ({
  confirmFromWebhook: vi.fn(),
  markFailedFromWebhook: vi.fn(),
  reconcileRefundFromWebhook: vi.fn(),
}));

vi.mock('./repository.js', () => ({
  findById: vi.fn().mockResolvedValue({
    id: '11111111-1111-4111-8111-111111111111',
    orderId: '22222222-2222-4222-8222-222222222222',
    userId: 'buyer-1',
    amountPaisa: 9000,
    status: 'PENDING',
    provider: 'razorpay',
    razorpayOrderId: 'order_rzp_1',
    gatewayTxId: null,
  }),
  findByRazorpayOrderId: vi.fn().mockResolvedValue({
    id: '11111111-1111-4111-8111-111111111111',
    orderId: '22222222-2222-4222-8222-222222222222',
    userId: 'buyer-1',
    amountPaisa: 9000,
    status: 'PENDING',
    provider: 'razorpay',
    razorpayOrderId: 'order_rzp_1',
    gatewayTxId: null,
  }),
}));

import { confirmFromWebhook, markFailedFromWebhook, reconcileRefundFromWebhook } from './service.js';
import { createPaymentRoutes } from './routes.js';

const PAYMENT_ID = '11111111-1111-4111-8111-111111111111';
const confirmedPayment = {
  id: PAYMENT_ID,
  orderId: '22222222-2222-4222-8222-222222222222',
  userId: 'buyer-1',
  amountPaisa: 9000,
  refundedAmountPaisa: 0,
  status: 'CONFIRMED',
  provider: 'razorpay',
  gatewayTxId: 'gw-1',
  createdAt: new Date('2026-01-01T00:00:00.000Z').toISOString(),
  updatedAt: new Date('2026-01-01T00:00:00.000Z').toISOString(),
};

let server: Server;
let baseUrl = '';

beforeEach(async () => {
  vi.clearAllMocks();
  vi.mocked(confirmFromWebhook).mockResolvedValue(confirmedPayment as never);
  vi.mocked(markFailedFromWebhook).mockResolvedValue({ ...confirmedPayment, status: 'FAILED' } as never);
  vi.mocked(reconcileRefundFromWebhook).mockResolvedValue({
    received: true,
    applied: true,
    refundStatus: 'PROCESSED',
    paymentStatus: 'REFUNDED',
    refundedAmountPaisa: 9000,
  });

  const app = express();
  app.use(express.json({
    verify: (req, _res, buffer) => {
      (req as unknown as { rawBody?: Buffer }).rawBody = Buffer.from(buffer);
    },
  }));
  app.use('/payments', createPaymentRoutes({ webhookSecret: 'test-webhook-secret' }));

  server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('test server did not bind a TCP port');
  baseUrl = 'http://127.0.0.1:' + address.port;
});

afterEach(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

async function sendWebhook(body: unknown, includeSecret = true): Promise<globalThis.Response> {
  return fetch(baseUrl + '/payments/webhook', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(includeSecret ? { 'x-webhook-secret': 'test-webhook-secret' } : {}),
    },
    body: JSON.stringify(body),
  });
}

describe('payment webhook event routing', () => {
  it('confirms only the explicitly supported payment.captured event', async () => {
    const response = await sendWebhook({
      event: 'payment.captured',
      paymentId: PAYMENT_ID,
      gatewayTxId: 'gw-1',
    });

    expect(response.status).toBe(200);
    expect(confirmFromWebhook).toHaveBeenCalledOnce();
    expect(markFailedFromWebhook).not.toHaveBeenCalled();
  });

  it('routes payment.failed to the payment failure transition', async () => {
    const response = await sendWebhook({
      event: 'payment.failed',
      paymentId: PAYMENT_ID,
      gatewayTxId: 'gw-1',
    });

    expect(response.status).toBe(200);
    expect(markFailedFromWebhook).toHaveBeenCalledOnce();
    expect(confirmFromWebhook).not.toHaveBeenCalled();
  });

  it('preserves legacy flat Stage 1 confirmation when event is absent', async () => {
    const response = await sendWebhook({ paymentId: PAYMENT_ID, gatewayTxId: 'gw-1' });

    expect(response.status).toBe(200);
    expect(confirmFromWebhook).toHaveBeenCalledOnce();
    expect(markFailedFromWebhook).not.toHaveBeenCalled();
  });

  it('rejects an explicitly malformed event field rather than treating it as a legacy capture', async () => {
    const response = await sendWebhook({
      event: { name: 'payment.failed' },
      paymentId: PAYMENT_ID,
      gatewayTxId: 'gw-1',
    });

    expect(response.status).toBe(400);
    expect(confirmFromWebhook).not.toHaveBeenCalled();
    expect(markFailedFromWebhook).not.toHaveBeenCalled();
  });

  it('rejects an explicitly empty event instead of treating it as a legacy capture', async () => {
    const response = await sendWebhook({
      event: '',
      paymentId: PAYMENT_ID,
      gatewayTxId: 'gw-1',
    });

    expect(response.status).toBe(400);
    expect(confirmFromWebhook).not.toHaveBeenCalled();
    expect(markFailedFromWebhook).not.toHaveBeenCalled();
    expect(reconcileRefundFromWebhook).not.toHaveBeenCalled();
  });

  it.each(['payment.authorized', 'order.paid'])(
    'acknowledges unsupported event %s without changing payment state',
    async (event) => {
      const response = await sendWebhook({ event, paymentId: PAYMENT_ID, gatewayTxId: 'gw-1' });

      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        received: true,
        ignored: true,
        event,
        reason: 'UNSUPPORTED_EVENT',
      });
      expect(confirmFromWebhook).not.toHaveBeenCalled();
      expect(markFailedFromWebhook).not.toHaveBeenCalled();
      expect(reconcileRefundFromWebhook).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['refund.processed', 'processed', 'PROCESSED'],
    ['refund.failed', 'failed', 'FAILED'],
  ])('routes %s into refund-ledger reconciliation', async (event, providerStatus, status) => {
    const response = await sendWebhook({
      event,
      payload: {
        refund: {
          entity: {
            entity: 'refund',
            id: 'rfnd_test_1',
            payment_id: 'gw-1',
            amount: 9000,
            status: providerStatus,
            receipt: 'refund_payment_test',
            notes: { faltuRefundIdempotencyKey: 'refund_payment_test' },
          },
        },
      },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ received: true, applied: true, event });
    expect(reconcileRefundFromWebhook).toHaveBeenCalledWith(
      {
        pspRefundId: 'rfnd_test_1',
        paymentGatewayTxId: 'gw-1',
        amountPaisa: 9000,
        status,
        refundIdempotencyKey: 'refund_payment_test',
      },
      expect.objectContaining({ sharedSecret: 'test-webhook-secret' }),
      expect.objectContaining({ webhookSecret: 'test-webhook-secret' }),
    );
    expect(confirmFromWebhook).not.toHaveBeenCalled();
    expect(markFailedFromWebhook).not.toHaveBeenCalled();
  });

  it('rejects refund events with mismatched event/entity status before reconciliation', async () => {
    const response = await sendWebhook({
      event: 'refund.processed',
      payload: {
        refund: {
          entity: {
            entity: 'refund',
            id: 'rfnd_test_1',
            payment_id: 'gw-1',
            amount: 9000,
            status: 'pending',
          },
        },
      },
    });

    expect(response.status).toBe(400);
    expect(reconcileRefundFromWebhook).not.toHaveBeenCalled();
  });

  it('does not acknowledge an unsupported event without valid webhook authentication', async () => {
    const response = await sendWebhook(
      { event: 'refund.failed', payload: { refund: { entity: { id: 'rfnd_test_1' } } } },
      false,
    );

    expect(response.status).toBe(401);
    expect(confirmFromWebhook).not.toHaveBeenCalled();
    expect(markFailedFromWebhook).not.toHaveBeenCalled();
  });
});
