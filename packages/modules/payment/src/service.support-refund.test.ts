import { beforeEach, describe, expect, it, vi } from 'vitest';

const repository = vi.hoisted(() => ({
  findById: vi.fn(),
  upsertRefundRow: vi.fn(),
  applyRefundSlice: vi.fn(),
  hasUnrecordedSupportRefund: vi.fn(),
  reconcileRefundWebhook: vi.fn(),
}));
vi.mock('./repository.js', () => repository);

import { markRefunded, reconcileRefundFromWebhook } from './service.js';
import type { Payment } from './types.js';

const payment: Payment = {
  id: 'payment-1',
  orderId: 'order-1',
  userId: 'buyer-1',
  status: 'CONFIRMED',
  amountPaisa: 1_000,
  refundedAmountPaisa: null,
  provider: 'razorpay',
  gatewayTxId: 'pay_provider_1',
  createdAt: '2026-11-05T00:00:00.000Z',
  updatedAt: '2026-11-05T00:00:00.000Z',
};

function supportGate(lockState: { active: boolean }, auditNotes: string[]) {
  return {
    withRefundAuthorization: vi.fn(async (
      _payment: Payment,
      _actorId: string,
      _caseId: string,
      work: (
        appendAuditNote: (idempotencyKey: string, paymentId: string, body: string) => Promise<void>,
        tx: unknown,
      ) => Promise<unknown>,
    ) => {
      lockState.active = true;
      const transaction = { refund: {} };
      try {
        return await work(
          async (_idempotencyKey, _paymentId, body) => {
            auditNotes.push(body);
          },
          transaction as never,
        );
      } finally {
        lockState.active = false;
      }
    }),
  };
}

describe('markRefunded Support case claim lifecycle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    repository.findById.mockResolvedValue(payment);
    repository.upsertRefundRow.mockResolvedValue({ id: 'refund-row-1' });
    repository.applyRefundSlice.mockResolvedValue({
      ...payment,
      status: 'REFUNDED',
      refundedAmountPaisa: 1_000,
    });
    repository.hasUnrecordedSupportRefund.mockResolvedValue(true);
  });

  it('releases the case lock before PSP I/O and reacquires it only to record the processed audit', async () => {
    const lockState = { active: false };
    const auditNotes: string[] = [];
    const gate = supportGate(lockState, auditNotes);
    const providerCall = vi.fn(async () => {
      expect(lockState.active).toBe(false);
      return { id: 'rfnd_provider_1', status: 'processed' as const };
    });

    const result = await markRefunded(
      'payment-1',
      'support-1',
      {
        supportRefunds: gate as never,
        razorpay: { createRefund: providerCall } as never,
      },
      undefined,
      'Support case case-1',
      'case-1',
    );

    expect(result.status).toBe('REFUNDED');
    expect(gate.withRefundAuthorization).toHaveBeenCalledTimes(2);
    expect(repository.upsertRefundRow).toHaveBeenCalledWith(
      expect.objectContaining({
        idempotencyKey: 'refund_payment-1',
        paymentId: 'payment-1',
        orderId: 'order-1',
        amountPaisa: 1_000,
        status: 'PENDING',
        supportCaseId: 'case-1',
      }),
      { refund: {} },
    );
    expect(providerCall).toHaveBeenCalledTimes(1);
    expect(providerCall).toHaveBeenCalledWith(
      'pay_provider_1',
      1_000,
      {
        orderId: 'order-1',
        faltuRefundIdempotencyKey: 'refund_payment-1',
      },
      'refund_payment-1',
    );
    expect(repository.applyRefundSlice).toHaveBeenCalledWith(expect.objectContaining({
      idempotencyKey: 'refund_payment-1',
      status: 'REFUNDED',
      supportCaseId: 'case-1',
    }));
    expect(auditNotes).toEqual([
      'Refund issued: 1000 paisa from payment payment-1 (payment now REFUNDED).',
    ]);
    expect(lockState.active).toBe(false);
  });

  it('repairs the missing case audit on an already-refunded payment without another PSP call', async () => {
    repository.findById.mockResolvedValue({
      ...payment,
      status: 'REFUNDED',
      refundedAmountPaisa: 1_000,
    });
    const lockState = { active: false };
    const auditNotes: string[] = [];
    const gate = supportGate(lockState, auditNotes);
    const providerCall = vi.fn();

    const result = await markRefunded(
      'payment-1',
      'support-1',
      {
        supportRefunds: gate as never,
        razorpay: { createRefund: providerCall } as never,
      },
      undefined,
      'Support cancellation case case-1',
      'case-1',
    );

    expect(result.status).toBe('REFUNDED');
    expect(repository.upsertRefundRow).not.toHaveBeenCalled();
    expect(repository.applyRefundSlice).not.toHaveBeenCalled();
    expect(providerCall).not.toHaveBeenCalled();
    expect(gate.withRefundAuthorization).toHaveBeenCalledTimes(1);
    expect(auditNotes).toEqual([
      'Refund issued after order cancellation: 1000 paisa from payment payment-1 (payment now REFUNDED).',
    ]);
  });

  it('records Support case audit after a processed refund webhook', async () => {
    const lockState = { active: false };
    const auditNotes: string[] = [];
    const gate = supportGate(lockState, auditNotes);
    const refundedPayment = {
      ...payment,
      status: 'REFUNDED' as const,
      refundedAmountPaisa: 1_000,
    };
    repository.reconcileRefundWebhook.mockResolvedValue({
      outcome: 'APPLIED',
      refund: {
        id: 'refund-row-1',
        paymentId: 'payment-1',
        orderId: 'order-1',
        amountPaisa: 1_000,
        status: 'PROCESSED',
        reason: 'Support cancellation case case-1',
        actorId: 'support-1',
        supportCaseId: 'case-1',
        supportCaseAuditRecordedAt: null,
        createdAt: '2026-11-05T00:00:00.000Z',
        updatedAt: '2026-11-05T00:00:00.000Z',
      },
      payment: refundedPayment,
      supportAudit: {
        caseId: 'case-1',
        actorId: 'support-1',
        idempotencyKey: 'refund_payment-1',
        auditRecordedAt: null,
      },
    });
    const onRefunded = vi.fn();

    const result = await reconcileRefundFromWebhook(
      {
        pspRefundId: 'rfnd_provider_1',
        paymentGatewayTxId: 'pay_provider_1',
        amountPaisa: 1_000,
        status: 'PROCESSED',
      },
      'webhook-secret',
      {
        webhookSecret: 'webhook-secret',
        supportRefunds: gate as never,
        onRefunded,
      },
    );

    expect(result).toMatchObject({ received: true, applied: true, refundStatus: 'PROCESSED' });
    expect(gate.withRefundAuthorization).toHaveBeenCalledTimes(1);
    expect(auditNotes).toEqual([
      'Refund issued after order cancellation: 1000 paisa from payment payment-1 (payment now REFUNDED).',
    ]);
    expect(onRefunded).toHaveBeenCalledWith('order-1', 'webhook');
  });

  it('repairs a missing Support audit on a duplicate processed webhook without regressing the ledger', async () => {
    const lockState = { active: false };
    const auditNotes: string[] = [];
    const gate = supportGate(lockState, auditNotes);
    const refundedPayment = {
      ...payment,
      status: 'REFUNDED' as const,
      refundedAmountPaisa: 1_000,
    };
    repository.reconcileRefundWebhook.mockResolvedValue({
      outcome: 'FINAL',
      refund: {
        id: 'refund-row-1',
        paymentId: 'payment-1',
        orderId: 'order-1',
        amountPaisa: 1_000,
        status: 'PROCESSED',
        reason: 'Support case case-1',
        actorId: 'support-1',
        supportCaseId: 'case-1',
        supportCaseAuditRecordedAt: null,
        createdAt: '2026-11-05T00:00:00.000Z',
        updatedAt: '2026-11-05T00:00:00.000Z',
      },
      payment: refundedPayment,
      supportAudit: {
        caseId: 'case-1',
        actorId: 'support-1',
        idempotencyKey: 'refund_payment-1',
        auditRecordedAt: null,
      },
    });
    const onRefunded = vi.fn();

    const result = await reconcileRefundFromWebhook(
      {
        pspRefundId: 'rfnd_provider_1',
        paymentGatewayTxId: 'pay_provider_1',
        amountPaisa: 1_000,
        status: 'PROCESSED',
      },
      'webhook-secret',
      {
        webhookSecret: 'webhook-secret',
        supportRefunds: gate as never,
        onRefunded,
      },
    );

    expect(result).toMatchObject({ received: true, duplicate: true, refundStatus: 'PROCESSED' });
    expect(gate.withRefundAuthorization).toHaveBeenCalledTimes(1);
    expect(auditNotes).toEqual([
      'Refund issued: 1000 paisa from payment payment-1 (payment now REFUNDED).',
    ]);
    expect(onRefunded).toHaveBeenCalledWith('order-1', 'webhook');
  });

  it('does not re-open a closed case when a processed webhook already has its audit marker', async () => {
    const gate = supportGate({ active: false }, []);
    repository.reconcileRefundWebhook.mockResolvedValue({
      outcome: 'FINAL',
      refund: {
        id: 'refund-row-1',
        paymentId: 'payment-1',
        orderId: 'order-1',
        amountPaisa: 1_000,
        status: 'PROCESSED',
        actorId: 'support-1',
        supportCaseId: 'case-1',
        supportCaseAuditRecordedAt: '2026-11-05T01:00:00.000Z',
        createdAt: '2026-11-05T00:00:00.000Z',
        updatedAt: '2026-11-05T01:00:00.000Z',
      },
      payment: { ...payment, status: 'REFUNDED', refundedAmountPaisa: 1_000 },
      supportAudit: {
        caseId: 'case-1',
        actorId: 'support-1',
        idempotencyKey: 'refund_payment-1',
        auditRecordedAt: new Date('2026-11-05T01:00:00.000Z'),
      },
    });

    const result = await reconcileRefundFromWebhook(
      {
        pspRefundId: 'rfnd_provider_1',
        paymentGatewayTxId: 'pay_provider_1',
        amountPaisa: 1_000,
        status: 'PROCESSED',
      },
      'webhook-secret',
      { webhookSecret: 'webhook-secret', supportRefunds: gate as never },
    );

    expect(result).toMatchObject({ received: true, duplicate: true });
    expect(gate.withRefundAuthorization).not.toHaveBeenCalled();
  });

  it('fails closed when a support case id is supplied without the shared authorization gate', async () => {
    await expect(
      markRefunded('payment-1', 'support-1', {}, undefined, 'Support case case-1', 'case-1'),
    ).rejects.toThrow('Support refund authorization is not configured');

    expect(repository.upsertRefundRow).not.toHaveBeenCalled();
    expect(repository.applyRefundSlice).not.toHaveBeenCalled();
  });
});
