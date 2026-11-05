import { describe, it, expect } from 'vitest';
import { normalizeRefundWebhookBody, normalizeWebhookBody } from './webhook-payload.js';

const paymentId = '11111111-1111-4111-8111-111111111111';

describe('normalizeWebhookBody', () => {
  it('accepts Stage 1 flat body', () => {
    expect(
      normalizeWebhookBody({ paymentId, gatewayTxId: 'pay_abc' }),
    ).toEqual({ paymentId, gatewayTxId: 'pay_abc' });
  });

  it('accepts Razorpay-like envelope with notes.paymentId', () => {
    expect(
      normalizeWebhookBody({
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: 'pay_Rzp123',
              notes: { paymentId },
            },
          },
        },
      }),
    ).toEqual({ paymentId, gatewayTxId: 'pay_Rzp123', event: 'payment.captured' });
  });

  it('recovers Faltu refund operation key from provider notes or receipt', () => {
    const base = {
      entity: 'refund',
      id: 'rfnd_test_2',
      payment_id: 'pay_test_2',
      amount: 2500,
      status: 'processed',
    };

    expect(
      normalizeRefundWebhookBody({
        event: 'refund.processed',
        payload: {
          refund: {
            entity: {
              ...base,
              notes: { faltuRefundIdempotencyKey: 'refund_payment_123' },
              receipt: 'refund_payment_123',
            },
          },
        },
      }),
    ).toMatchObject({
      pspRefundId: 'rfnd_test_2',
      gatewayTxId: 'pay_test_2',
      amountPaisa: 2500,
      refundIdempotencyKey: 'refund_payment_123',
    });

    expect(
      normalizeRefundWebhookBody({
        event: 'refund.processed',
        payload: {
          refund: {
            entity: { ...base, receipt: 'refund_payment_123' },
          },
        },
      }),
    ).toMatchObject({ refundIdempotencyKey: 'refund_payment_123' });

    expect(
      normalizeRefundWebhookBody({
        event: 'refund.processed',
        payload: {
          refund: {
            entity: {
              ...base,
              notes: { faltuRefundIdempotencyKey: 'invalid key with spaces' },
            },
          },
        },
      }),
    ).not.toHaveProperty('refundIdempotencyKey');
  });

  it('rejects garbage', () => {
    expect(normalizeWebhookBody({})).toBeNull();
    expect(normalizeWebhookBody({ paymentId: 'nope', gatewayTxId: 'x' })).toBeNull();
  });

  it('normalizes only valid refund event/entity pairs with provider id, payment id, and positive paise amount', () => {
    expect(
      normalizeRefundWebhookBody({
        event: 'refund.processed',
        payload: {
          refund: {
            entity: {
              entity: 'refund',
              id: 'rfnd_test_1',
              payment_id: 'pay_test_1',
              amount: 2500,
              status: 'processed',
            },
          },
        },
      }),
    ).toEqual({
      event: 'refund.processed',
      pspRefundId: 'rfnd_test_1',
      gatewayTxId: 'pay_test_1',
      amountPaisa: 2500,
      status: 'PROCESSED',
    });

    expect(
      normalizeRefundWebhookBody({
        event: 'refund.processed',
        payload: {
          refund: {
            entity: {
              entity: 'refund',
              id: 'rfnd_test_1',
              payment_id: 'pay_test_1',
              amount: 0,
              status: 'processed',
            },
          },
        },
      }),
    ).toBeNull();

    expect(
      normalizeRefundWebhookBody({
        event: 'refund.failed',
        payload: {
          refund: {
            entity: {
              entity: 'refund',
              id: 'rfnd_test_1',
              payment_id: 'pay_test_1',
              amount: 2500,
              status: 'processed',
            },
          },
        },
      }),
    ).toBeNull();
  });
});
