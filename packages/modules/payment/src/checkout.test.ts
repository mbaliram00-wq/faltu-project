import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@faltu/db', () => ({
  prisma: {
    payment: {
      create: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    processedWebhook: { upsert: vi.fn() },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        payment: {
          update: vi.fn().mockResolvedValue({
            id: 'pay-1',
            orderId: 'ord-1',
            userId: 'user-1',
            amountPaisa: 100,
            status: 'CONFIRMED',
            provider: 'razorpay',
            gatewayTxId: 'gw-1',
            createdAt: new Date(),
            updatedAt: new Date(),
          }),
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
          findUnique: vi.fn().mockResolvedValue({
            id: 'pay-1',
            orderId: 'ord-1',
            userId: 'user-1',
            amountPaisa: 100,
            status: 'CONFIRMED',
            provider: 'razorpay',
            gatewayTxId: 'gw-1',
            createdAt: new Date(),
            updatedAt: new Date(),
          }),
        },
        processedWebhook: { upsert: vi.fn().mockResolvedValue({}) },
      }),
    ),
  },
}));

import { prisma } from '@faltu/db';
import { createCheckout, confirmPayment } from './service.js';

describe('createCheckout (service)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects amount mismatch when getOrder wired', async () => {
    const getOrder = vi.fn().mockResolvedValue({
      id: 'ord-1',
      buyerId: 'user-1',
      totalPaisa: 9000,
      status: 'CREATED',
    });
    await expect(
      createCheckout(
        { orderId: 'ord-1', userId: 'user-1', amountPaisa: 1, provider: 'razorpay' },
        { getOrder },
      ),
    ).rejects.toMatchObject({ statusCode: 400, code: 'BAD_REQUEST' });
    expect(prisma.payment.create).not.toHaveBeenCalled();
  });

  it('creates when amount matches', async () => {
    const getOrder = vi.fn().mockResolvedValue({
      id: 'ord-1',
      buyerId: 'user-1',
      totalPaisa: 9000,
      status: 'CREATED',
    });
    vi.mocked(prisma.payment.create).mockResolvedValue({
      id: 'pay-1',
      orderId: 'ord-1',
      userId: 'user-1',
      amountPaisa: 9000,
      status: 'PENDING',
      provider: 'razorpay',
      gatewayTxId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);

    const payment = await createCheckout(
      { orderId: 'ord-1', userId: 'user-1', amountPaisa: 9000, provider: 'razorpay' },
      { getOrder },
    );
    expect(payment.status).toBe('PENDING');
    expect(payment.amountPaisa).toBe(9000);
  });
});

describe('confirmPayment (service)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('calls onConfirmed after confirm', async () => {
    vi.mocked(prisma.payment.findFirst).mockResolvedValue(null);
    const onConfirmed = vi.fn().mockResolvedValue(undefined);
    const payment = await confirmPayment('pay-1', 'gw-1', 'user-1', { onConfirmed });
    expect(payment?.status).toBe('CONFIRMED');
    expect(onConfirmed).toHaveBeenCalledWith('ord-1', 'user-1');
  });

  it('double-confirm race: loser re-fetches winner, onConfirmed fires once', async () => {
    const winner = {
      id: 'pay-1',
      orderId: 'ord-1',
      userId: 'user-1',
      amountPaisa: 100,
      status: 'CONFIRMED',
      provider: 'razorpay',
      gatewayTxId: 'gw-1',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never;
    vi.mocked(prisma.payment.findFirst)
      .mockResolvedValueOnce(null) // both requests miss
      .mockResolvedValueOnce(winner); // loser re-fetch after losing the update
    const txCb = (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        payment: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
        processedWebhook: { upsert: vi.fn().mockResolvedValue({}) },
      });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    vi.mocked(prisma.$transaction).mockImplementationOnce(txCb as any);
    const onConfirmed = vi.fn().mockResolvedValue(undefined);
    const payment = await confirmPayment('pay-1', 'gw-1', 'user-1', { onConfirmed });
    expect(payment?.status).toBe('CONFIRMED');
    expect(onConfirmed).toHaveBeenCalledWith('ord-1', 'user-1');
    expect(onConfirmed).toHaveBeenCalledTimes(1);
  });
});

import { confirmFromWebhook, createCheckout as createCheckoutAgain } from './service.js';

describe('createCheckout amount optional', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('fills amountPaisa from order when omitted', async () => {
    const getOrder = vi.fn().mockResolvedValue({
      id: 'ord-1',
      buyerId: 'user-1',
      totalPaisa: 4500,
      status: 'CREATED',
    });
    vi.mocked(prisma.payment.create).mockResolvedValue({
      id: 'pay-2',
      orderId: 'ord-1',
      userId: 'user-1',
      amountPaisa: 4500,
      status: 'PENDING',
      provider: 'razorpay',
      gatewayTxId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);

    const payment = await createCheckoutAgain(
      { orderId: 'ord-1', userId: 'user-1' },
      { getOrder },
    );
    expect(payment.amountPaisa).toBe(4500);
    expect(payment.provider).toBe('razorpay');
  });
});

describe('confirmFromWebhook', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects bad secret', async () => {
    await expect(
      confirmFromWebhook('pay-1', 'gw-1', { sharedSecret: 'wrong' }, { webhookSecret: 'secret-ok' }),
    ).rejects.toMatchObject({ statusCode: 401 });
  });

  it('confirms with valid secret', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue({
      id: 'pay-1',
      orderId: 'ord-1',
      userId: 'user-1',
      amountPaisa: 100,
      status: 'PENDING',
      provider: 'razorpay',
      gatewayTxId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);
    vi.mocked(prisma.payment.findFirst).mockResolvedValue(null);
    const onConfirmed = vi.fn().mockResolvedValue(undefined);
    const payment = await confirmFromWebhook(
      'pay-1',
      'gw-1',
      { sharedSecret: 'secret-ok' },
      {
        webhookSecret: 'secret-ok',
        onConfirmed,
      },
    );
    expect(payment.status).toBe('CONFIRMED');
    expect(onConfirmed).toHaveBeenCalledWith('ord-1', 'webhook');
  });
});

import { markRefunded, adviseRefund } from './service.js';

describe('markRefunded', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects non-CONFIRMED', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue({
      id: 'pay-1',
      orderId: 'ord-1',
      userId: 'user-1',
      amountPaisa: 100,
      status: 'PENDING',
      provider: 'razorpay',
      gatewayTxId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);
    await expect(markRefunded('pay-1', 'support-1')).rejects.toMatchObject({
      statusCode: 409,
      code: 'CONFLICT',
    });
  });

  it('idempotent when already REFUNDED', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue({
      id: 'pay-1',
      orderId: 'ord-1',
      userId: 'user-1',
      amountPaisa: 100,
      status: 'REFUNDED',
      provider: 'razorpay',
      gatewayTxId: 'gw',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);
    const onRefunded = vi.fn().mockResolvedValue(undefined);
    const payment = await markRefunded('pay-1', 'support-1', { onRefunded });
    expect(payment.status).toBe('REFUNDED');
    expect(onRefunded).toHaveBeenCalledWith('ord-1', 'support-1');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('records partial refund amount for line-level returns', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue({
      id: 'pay-1',
      orderId: 'ord-1',
      userId: 'user-1',
      amountPaisa: 1000,
      status: 'CONFIRMED',
      provider: 'razorpay',
      gatewayTxId: 'gw',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);
    vi.mocked(prisma.payment.update).mockResolvedValue({
      id: 'pay-1',
      orderId: 'ord-1',
      userId: 'user-1',
      amountPaisa: 1000,
      refundedAmountPaisa: 300,
      status: 'REFUNDED',
      provider: 'razorpay',
      gatewayTxId: 'gw',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);
    const onRefunded = vi.fn().mockResolvedValue(undefined);
    const payment = await markRefunded('pay-1', 'support-1', { onRefunded }, 300);
    expect(payment.status).toBe('REFUNDED');
    expect(payment.refundedAmountPaisa).toBe(300);
    expect(prisma.payment.update).toHaveBeenCalledWith({
      where: { id: 'pay-1' },
      data: { status: 'REFUNDED', refundedAmountPaisa: 300 },
    });
    expect(onRefunded).toHaveBeenCalledWith('ord-1', 'support-1');
  });

  it('rejects refund amount above charged amount', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue({
      id: 'pay-1',
      orderId: 'ord-1',
      userId: 'user-1',
      amountPaisa: 100,
      status: 'CONFIRMED',
      provider: 'razorpay',
      gatewayTxId: 'gw',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);
    await expect(markRefunded('pay-1', 'support-1', {}, 500)).rejects.toMatchObject({
      statusCode: 409,
      code: 'CONFLICT',
    });
  });
});

describe('adviseRefund', () => {
  it('returns low risk for small amount', () => {
    const advice = adviseRefund(
      {
        id: 'p',
        orderId: 'o',
        userId: 'u',
        amountPaisa: 1000,
        refundedAmountPaisa: null,
        status: 'CONFIRMED',
        provider: 'razorpay',
        createdAt: '',
        updatedAt: '',
      },
      'Damaged item received in bad condition',
    );
    expect(advice.verdict).toBe('AUTO_APPROVE');
  });
});



