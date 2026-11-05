import { beforeEach, describe, expect, it, vi } from 'vitest';

const tx = vi.hoisted(() => ({
  refund: {
    findMany: vi.fn(),
    updateMany: vi.fn(),
    findUnique: vi.fn(),
    upsert: vi.fn(),
    create: vi.fn(),
  },
  payment: {
    findUnique: vi.fn(),
    updateMany: vi.fn(),
  },
  refundOrderOutbox: {
    upsert: vi.fn(),
  },
  rootPaymentFindUnique: vi.fn(),
  rootRefundFindFirst: vi.fn(),
  rootRefundFindUnique: vi.fn(),
  rootRefundCreate: vi.fn(),
  rootRefundCreateMany: vi.fn(),
  rootRefundUpdateMany: vi.fn(),
}));

vi.mock('@faltu/db', () => ({ prisma: { $transaction: vi.fn(), payment: { findUnique: tx.rootPaymentFindUnique }, refund: { findFirst: tx.rootRefundFindFirst, findUnique: tx.rootRefundFindUnique, create: tx.rootRefundCreate, createMany: tx.rootRefundCreateMany, updateMany: tx.rootRefundUpdateMany } } }));

import { prisma } from '@faltu/db';
import { applyRefundSlice, hasUnrecordedSupportRefund, reconcileRefundWebhook, upsertRefundRow } from './repository.js';

const createdAt = new Date('2026-10-30T00:00:00.000Z');
const paymentRow = {
  id: 'payment-1',
  orderId: 'order-1',
  userId: 'buyer-1',
  amountPaisa: 1000,
  refundedAmountPaisa: 200,
  status: 'CONFIRMED',
  provider: 'razorpay',
  gatewayTxId: 'pay_provider_1',
  cardFingerprint: null,
  createdAt,
  updatedAt: createdAt,
};
const pendingRefund = {
  id: 'refund-1',
  paymentId: 'payment-1',
  orderId: 'order-1',
  amountPaisa: 300,
  status: 'PENDING',
  pspRefundId: 'rfnd_provider_1',
  reason: 'Customer request',
  actorId: 'support-1',
  supportCaseId: 'case-1',
  supportCaseAuditRecordedAt: null,
  idempotencyKey: 'refund_payment-1_500',
  createdAt,
  updatedAt: createdAt,
};

function configureTransaction(): void {
  const transaction = prisma.$transaction as unknown as {
    mockImplementation: (implementation: (callback: (client: unknown) => unknown) => Promise<unknown>) => void;
  };
  transaction.mockImplementation(async (callback) => callback(tx));
}

describe('hasUnrecordedSupportRefund repository lookup', () => {
  beforeEach(() => vi.clearAllMocks());

  it('finds processed ledger rows whose Support audit timestamp is still null', async () => {
    tx.rootRefundFindFirst.mockResolvedValue({ id: 'refund-1' });

    await expect(hasUnrecordedSupportRefund('refund_payment-1', 'case-1')).resolves.toBe(true);

    expect(tx.rootRefundFindFirst).toHaveBeenCalledWith({
      where: {
        idempotencyKey: 'refund_payment-1',
        status: 'PROCESSED',
        supportCaseAuditRecordedAt: null,
        OR: [
          { supportCaseId: 'case-1' },
          {
            supportCaseId: null,
            OR: [
              { reason: 'Support case case-1' },
              { reason: 'Support cancellation case case-1' },
            ],
          },
        ],
      },
      select: { id: true },
    });
  });

  it('returns false when the processed refund already has an audit timestamp', async () => {
    tx.rootRefundFindFirst.mockResolvedValue(null);
    await expect(hasUnrecordedSupportRefund('refund_payment-1', 'case-1')).resolves.toBe(false);
  });

  it('does not treat an unrelated Admin/system refund as eligible for Support audit repair', async () => {
    tx.rootRefundFindFirst.mockResolvedValue(null);

    await expect(hasUnrecordedSupportRefund('refund_payment-1', 'case-1')).resolves.toBe(false);

    expect(tx.rootRefundFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        OR: [
          { supportCaseId: 'case-1' },
          {
            supportCaseId: null,
            OR: [
              { reason: 'Support case case-1' },
              { reason: 'Support cancellation case case-1' },
            ],
          },
        ],
      }),
    }));
  });
});

describe('upsertRefundRow monotonic idempotency', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tx.rootRefundCreateMany.mockResolvedValue({ count: 0 });
  });

  it('does not downgrade a concurrently processed refund on a stale PENDING replay', async () => {
    const processedFullRefund = {
      ...pendingRefund,
      amountPaisa: 1_000,
      idempotencyKey: 'refund_payment-1',
      status: 'PROCESSED',
    };
    tx.rootRefundFindUnique
      .mockResolvedValueOnce(processedFullRefund)
      .mockResolvedValueOnce(processedFullRefund);
    tx.rootRefundUpdateMany.mockResolvedValue({ count: 0 });

    const result = await upsertRefundRow({
      idempotencyKey: 'refund_payment-1',
      paymentId: 'payment-1',
      orderId: 'order-1',
      amountPaisa: 1_000,
      status: 'PENDING',
      actorId: 'support-1',
      supportCaseId: 'case-1',
    });

    expect(result.status).toBe('PROCESSED');
    expect(tx.rootRefundUpdateMany).toHaveBeenCalledWith({
      where: {
        idempotencyKey: 'refund_payment-1',
        status: { not: 'PROCESSED' },
      },
      data: {
        supportCaseId: 'case-1',
        actorId: 'support-1',
        status: 'PENDING',
      },
    });
  });

  it('writes a new Support refund claim through the supplied case-lock transaction client', async () => {
    const transactionClient = {
      refund: {
        createMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUnique: vi.fn()
          .mockResolvedValueOnce({ ...pendingRefund, status: 'PENDING' })
          .mockResolvedValueOnce({ ...pendingRefund, status: 'PENDING' }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    };

    const result = await upsertRefundRow({
      idempotencyKey: pendingRefund.idempotencyKey,
      paymentId: pendingRefund.paymentId,
      orderId: pendingRefund.orderId,
      amountPaisa: pendingRefund.amountPaisa,
      status: 'PENDING',
      actorId: 'support-1',
      supportCaseId: 'case-1',
    }, transactionClient as never);

    expect(result.id).toBe('refund-1');
    expect(transactionClient.refund.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({
        idempotencyKey: pendingRefund.idempotencyKey,
        paymentId: pendingRefund.paymentId,
        orderId: pendingRefund.orderId,
        amountPaisa: pendingRefund.amountPaisa,
        status: 'PENDING',
        supportCaseId: 'case-1',
      })],
      skipDuplicates: true,
    });
    expect(transactionClient.refund.findUnique).toHaveBeenCalledTimes(2);
    expect(transactionClient.refund.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.rootRefundCreateMany).not.toHaveBeenCalled();
  });

  it('rejects reuse of one refund idempotency key for a different support case', async () => {
    tx.rootRefundFindUnique
      .mockResolvedValueOnce({
        ...pendingRefund,
        status: 'PENDING',
        supportCaseId: 'case-1',
      })
      .mockResolvedValueOnce({
        ...pendingRefund,
        status: 'PENDING',
        supportCaseId: 'case-1',
      });

    await expect(
      upsertRefundRow({
        idempotencyKey: pendingRefund.idempotencyKey,
        paymentId: 'payment-1',
        orderId: 'order-1',
        amountPaisa: pendingRefund.amountPaisa,
        status: 'PENDING',
        supportCaseId: 'case-2',
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      details: expect.objectContaining({ code: 'REFUND_CASE_LINK_CONFLICT' }),
    });
    expect(tx.rootRefundUpdateMany).not.toHaveBeenCalled();
  });
});

describe('reconcileRefundWebhook repository transaction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    configureTransaction();
    tx.refund.findMany.mockResolvedValue([pendingRefund]);
    tx.payment.findUnique.mockResolvedValue(paymentRow);
    tx.refund.updateMany.mockResolvedValue({ count: 1 });
    tx.payment.updateMany.mockResolvedValue({ count: 1 });
    tx.refundOrderOutbox.upsert.mockResolvedValue({ id: 'outbox-1' });
  });

  it.each([
    { amountPaisa: 300, nextRefunded: 500, status: 'CONFIRMED' },
    { amountPaisa: 800, nextRefunded: 1000, status: 'REFUNDED' },
  ])('adds a processed slice once and keeps payment status consistent ($status)', async ({ amountPaisa, nextRefunded, status }) => {
    const refund = { ...pendingRefund, amountPaisa, status: 'PROCESSED' };
    const payment = { ...paymentRow, refundedAmountPaisa: nextRefunded, status };
    tx.refund.findMany.mockResolvedValue([{ ...pendingRefund, amountPaisa }]);
    tx.refund.findUnique.mockResolvedValue(refund);
    tx.payment.findUnique
      .mockResolvedValueOnce(paymentRow)
      .mockResolvedValueOnce(payment);

    const result = await reconcileRefundWebhook({
      pspRefundId: 'rfnd_provider_1',
      paymentGatewayTxId: 'pay_provider_1',
      amountPaisa,
      status: 'PROCESSED',
    });

    expect(result).toMatchObject({
      outcome: 'APPLIED',
      refund: { status: 'PROCESSED', amountPaisa },
      payment: { status, refundedAmountPaisa: nextRefunded },
      supportAudit: {
        caseId: 'case-1',
        actorId: 'support-1',
        idempotencyKey: 'refund_payment-1_500',
        auditRecordedAt: null,
      },
    });
    expect(tx.refund.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'refund-1',
        status: 'PENDING',
        OR: [{ pspRefundId: 'rfnd_provider_1' }, { pspRefundId: null }],
      },
      data: { status: 'PROCESSED', pspRefundId: 'rfnd_provider_1' },
    });
    expect(tx.payment.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'payment-1',
        status: 'CONFIRMED',
        refundedAmountPaisa: 200,
      },
      data: {
        refundedAmountPaisa: nextRefunded,
        status,
        refundRetryCount: 0,
      },
    });
    if (status === 'REFUNDED') {
      expect(tx.refundOrderOutbox.upsert).toHaveBeenCalledWith({
        where: { orderId: 'order-1' },
        create: {
          refundId: 'refund-1',
          orderId: 'order-1',
          actorId: 'support-1',
        },
        update: {},
      });
    } else {
      expect(tx.refundOrderOutbox.upsert).not.toHaveBeenCalled();
    }
  });

  it('recovers a lost createRefund response from the durable operation key and binds provider id', async () => {
    const operationKey = 'refund_payment-1_500';
    const pendingWithoutProviderId = {
      ...pendingRefund,
      pspRefundId: null,
      idempotencyKey: operationKey,
      status: 'PENDING',
    };
    const processedWithProviderId = {
      ...pendingWithoutProviderId,
      pspRefundId: 'rfnd_provider_recovered',
      status: 'PROCESSED',
    };
    tx.refund.findMany.mockResolvedValue([]);
    tx.refund.findUnique
      .mockResolvedValueOnce(pendingWithoutProviderId)
      .mockResolvedValueOnce(processedWithProviderId);
    const processedPayment = {
      ...paymentRow,
      status: 'CONFIRMED',
      refundedAmountPaisa: 500,
    };
    tx.payment.findUnique
      .mockResolvedValueOnce(paymentRow)
      .mockResolvedValueOnce(processedPayment);

    const result = await reconcileRefundWebhook({
      pspRefundId: 'rfnd_provider_recovered',
      paymentGatewayTxId: 'pay_provider_1',
      amountPaisa: 300,
      status: 'PROCESSED',
      refundIdempotencyKey: operationKey,
    });

    expect(result).toMatchObject({
      outcome: 'APPLIED',
      refund: {
        idempotencyKey: operationKey,
        pspRefundId: 'rfnd_provider_recovered',
        status: 'PROCESSED',
      },
      payment: { status: 'CONFIRMED', refundedAmountPaisa: 500 },
      supportAudit: {
        caseId: 'case-1',
        actorId: 'support-1',
        idempotencyKey: operationKey,
        auditRecordedAt: null,
      },
    });
    expect(tx.refund.findMany).toHaveBeenCalledWith({
      where: { pspRefundId: 'rfnd_provider_recovered' },
      take: 2,
    });
    expect(tx.refund.findUnique).toHaveBeenNthCalledWith(1, {
      where: { idempotencyKey: operationKey },
    });
    expect(tx.refund.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'refund-1',
        status: 'PENDING',
        OR: [{ pspRefundId: 'rfnd_provider_recovered' }, { pspRefundId: null }],
      },
      data: { status: 'PROCESSED', pspRefundId: 'rfnd_provider_recovered' },
    });
  });

  it('rejects a provider refund id match when the echoed Faltu operation key differs', async () => {
    tx.refund.findMany.mockResolvedValue([pendingRefund]);

    const result = await reconcileRefundWebhook({
      pspRefundId: 'rfnd_provider_1',
      paymentGatewayTxId: 'pay_provider_1',
      amountPaisa: 300,
      status: 'PROCESSED',
      refundIdempotencyKey: 'refund_different_operation',
    });

    expect(result).toMatchObject({
      outcome: 'MISMATCH',
      reason: 'REFUND_IDEMPOTENCY_KEY_MISMATCH',
    });
    expect(tx.refund.updateMany).not.toHaveBeenCalled();
    expect(tx.payment.updateMany).not.toHaveBeenCalled();
  });

  it('does not update accounting when the ledger is already final', async () => {
    tx.refund.findMany.mockResolvedValue([{ ...pendingRefund, status: 'PROCESSED' }]);

    const result = await reconcileRefundWebhook({
      pspRefundId: 'rfnd_provider_1',
      paymentGatewayTxId: 'pay_provider_1',
      amountPaisa: 300,
      status: 'PROCESSED',
    });

    expect(result).toMatchObject({
      outcome: 'FINAL',
      refund: { status: 'PROCESSED' },
      supportAudit: {
        caseId: 'case-1',
        actorId: 'support-1',
        idempotencyKey: 'refund_payment-1_500',
        auditRecordedAt: null,
      },
    });
    expect(tx.refund.updateMany).not.toHaveBeenCalled();
    expect(tx.payment.updateMany).not.toHaveBeenCalled();
  });

  it('repairs the once-per-order outbox on a replayed processed refund after full payment refund', async () => {
    tx.refund.findMany.mockResolvedValue([{ ...pendingRefund, status: 'PROCESSED' }]);
    tx.payment.findUnique.mockResolvedValue({ ...paymentRow, status: 'REFUNDED', refundedAmountPaisa: 1000 });

    const result = await reconcileRefundWebhook({
      pspRefundId: 'rfnd_provider_1',
      paymentGatewayTxId: 'pay_provider_1',
      amountPaisa: 300,
      status: 'PROCESSED',
    });

    expect(result).toMatchObject({ outcome: 'FINAL', payment: { status: 'REFUNDED' } });
    expect(tx.refundOrderOutbox.upsert).toHaveBeenCalledWith({
      where: { orderId: 'order-1' },
      create: {
        refundId: 'refund-1',
        orderId: 'order-1',
        actorId: 'support-1',
      },
      update: {},
    });
    expect(tx.refund.updateMany).not.toHaveBeenCalled();
    expect(tx.payment.updateMany).not.toHaveBeenCalled();
  });

  it('records a failed refund without increasing refunded payment totals', async () => {
    tx.refund.findUnique.mockResolvedValue({ ...pendingRefund, status: 'FAILED' });

    const result = await reconcileRefundWebhook({
      pspRefundId: 'rfnd_provider_1',
      paymentGatewayTxId: 'pay_provider_1',
      amountPaisa: 300,
      status: 'FAILED',
    });

    expect(result).toMatchObject({ outcome: 'APPLIED', refund: { status: 'FAILED' } });
    expect(tx.refund.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'refund-1',
        status: 'PENDING',
        OR: [{ pspRefundId: 'rfnd_provider_1' }, { pspRefundId: null }],
      },
      data: { status: 'FAILED', pspRefundId: 'rfnd_provider_1' },
    });
    expect(tx.payment.updateMany).not.toHaveBeenCalled();
  });

  it('refuses identifier or amount mismatches before either row can change', async () => {
    const result = await reconcileRefundWebhook({
      pspRefundId: 'rfnd_provider_1',
      paymentGatewayTxId: 'different-provider-payment',
      amountPaisa: 301,
      status: 'PROCESSED',
    });

    expect(result).toMatchObject({ outcome: 'MISMATCH', reason: 'IDENTIFIER_OR_AMOUNT_MISMATCH' });
    expect(tx.refund.updateMany).not.toHaveBeenCalled();
    expect(tx.payment.updateMany).not.toHaveBeenCalled();
  });
});


describe('applyRefundSlice transaction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    configureTransaction();
    tx.refund.findUnique.mockResolvedValue(null);
    tx.refund.upsert.mockResolvedValue({ ...pendingRefund, status: 'PROCESSED' });
    tx.payment.updateMany.mockResolvedValue({ count: 1 });
    tx.rootPaymentFindUnique.mockResolvedValue({ ...paymentRow, refundedAmountPaisa: 500 });
  });

  it('commits ledger and cumulative payment amount atomically for immediate refunds', async () => {
    const result = await applyRefundSlice({
      idempotencyKey: 'refund_payment-1_500',
      paymentId: 'payment-1',
      orderId: 'order-1',
      amountPaisa: 300,
      expectedPaymentAmountPaisa: 1000,
      expectedPreviousRefundedPaisa: 200,
      expectedNextRefundedPaisa: 500,
      status: 'CONFIRMED',
      pspRefundId: 'rfnd_provider_1',
      reason: 'Return',
      actorId: 'support-1',
    });

    expect(result).toMatchObject({ id: 'payment-1', refundedAmountPaisa: 500 });
    expect(tx.refund.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { idempotencyKey: 'refund_payment-1_500' },
      create: expect.objectContaining({ status: 'PROCESSED', amountPaisa: 300 }),
    }));
    expect(tx.payment.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'payment-1',
        orderId: 'order-1',
        status: 'CONFIRMED',
        amountPaisa: 1000,
        refundedAmountPaisa: 200,
      },
      data: { refundedAmountPaisa: 500, status: 'CONFIRMED', refundRetryCount: 0 },
    });
  });

  it('enqueues the order transition atomically for an immediate full refund', async () => {
    tx.refund.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...pendingRefund, id: 'refund-full', status: 'PROCESSED' });
    tx.rootPaymentFindUnique.mockResolvedValue({ ...paymentRow, refundedAmountPaisa: 1000, status: 'REFUNDED' });

    await applyRefundSlice({
      idempotencyKey: 'refund_payment-1',
      paymentId: 'payment-1',
      orderId: 'order-1',
      amountPaisa: 800,
      expectedPaymentAmountPaisa: 1000,
      expectedPreviousRefundedPaisa: 200,
      expectedNextRefundedPaisa: 1000,
      status: 'REFUNDED',
      actorId: 'support-1',
    });

    expect(tx.refundOrderOutbox.upsert).toHaveBeenCalledWith({
      where: { orderId: 'order-1' },
      create: {
        refundId: 'refund-full',
        orderId: 'order-1',
        actorId: 'support-1',
      },
      update: {},
    });
  });

  it('does not re-add a refund amount when the idempotency ledger is already PROCESSED', async () => {
    tx.refund.findUnique.mockResolvedValue({
      ...pendingRefund,
      status: 'PROCESSED',
      paymentId: 'payment-1',
      orderId: 'order-1',
      amountPaisa: 300,
    });

    const result = await applyRefundSlice({
      idempotencyKey: 'refund_payment-1_500',
      paymentId: 'payment-1',
      orderId: 'order-1',
      amountPaisa: 300,
      expectedPaymentAmountPaisa: 1000,
      expectedPreviousRefundedPaisa: 200,
      expectedNextRefundedPaisa: 500,
      status: 'CONFIRMED',
    });

    expect(result).toMatchObject({ id: 'payment-1', refundedAmountPaisa: 500 });
    expect(tx.refund.upsert).not.toHaveBeenCalled();
    expect(tx.payment.updateMany).not.toHaveBeenCalled();
  });
});
