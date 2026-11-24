import { beforeEach, describe, expect, it, vi } from 'vitest';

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
    refund: { findUnique: vi.fn(), findMany: vi.fn(), aggregate: vi.fn() },
  },
}));

import { prisma } from '@faltu/db';
import { confirmPayment, confirmFromWebhook, createCheckout, markFailedFromWebhook, markRefunded } from './service.js';

const paymentRow = {
  id: 'pay-1',
  orderId: 'order-1',
  userId: 'buyer-1',
  provider: 'youpi',
  amountPaisa: 9000,
  status: 'PENDING',
  gatewayTxId: null,
  youpiPaymentId: null,
  cardFingerprint: null,
  refundedAmountPaisa: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe('YouPI sandbox integration invariants', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.payment.create).mockResolvedValue(paymentRow as never);
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(paymentRow as never);
    vi.mocked(prisma.payment.updateMany).mockResolvedValue({ count: 1 } as never);
  });

  it('rejects retired gateway names before creating payment or provider sessions', async () => {
    const createPayment = vi.fn();
    for (const provider of ['razorpay', 'mock', 'stripe']) {
      await expect(createCheckout(
        { orderId: 'order-1', userId: 'buyer-1', provider, amountPaisa: 9000 },
        { youpi: { createPayment, verifyWebhook: vi.fn() } as any },
      )).rejects.toThrow('only YouPI sandbox');
    }
    expect(prisma.payment.create).not.toHaveBeenCalled();
    expect(createPayment).not.toHaveBeenCalled();
  });

  it('refuses online checkout when the gateway is not configured', async () => {
    await expect(
      createCheckout({ orderId: 'order-1', userId: 'buyer-1', provider: 'youpi', amountPaisa: 9000 }),
    ).rejects.toThrow('Online payments are temporarily unavailable');
    expect(prisma.payment.create).not.toHaveBeenCalled();
  });

  it('sends server-sourced paisa to YouPI and never invokes onConfirmed', async () => {
    const onConfirmed = vi.fn();
    const createPayment = vi.fn().mockResolvedValue({
      paymentId: 'external-session',
      checkoutUrl: 'http://127.0.0.1:7000/checkout/external-session',
    });
    const youpi = { createPayment, verifyWebhook: vi.fn() } as any;
    const getOrder = vi.fn().mockResolvedValue({
      id: 'order-1',
      buyerId: 'buyer-1',
      totalPaisa: 9000,
      status: 'PENDING_PAYMENT', paymentMethod: 'PREPAID',
    });
    const result = await createCheckout(
      { orderId: 'order-1', userId: 'buyer-1' },
      { youpi, getOrder, onConfirmed },
    );
    expect(createPayment).toHaveBeenCalledWith({
      paymentId: 'pay-1',
      orderId: 'order-1',
      amountPaisa: 9000,
    });
    expect(result).toMatchObject({
      payment: { status: 'PENDING', provider: 'youpi' },
      youpi: { paymentId: 'external-session' },
    });
    expect(prisma.payment.updateMany).toHaveBeenCalledWith({
      where: { id: 'pay-1', provider: 'youpi', status: 'PENDING', youpiPaymentId: null },
      data: { youpiPaymentId: 'external-session' },
    });
    expect(result.payment.youpiPaymentId).toBe('external-session');
    expect(onConfirmed).not.toHaveBeenCalled();
  });

  it('rejects COD even in a nominally payable order state before writing or contacting YouPI', async () => {
    const createPayment = vi.fn();
    await expect(createCheckout({ orderId: 'order-1', userId: 'buyer-1' }, {
      youpi: { createPayment, verifyWebhook: vi.fn() } as any,
      getOrder: vi.fn().mockResolvedValue({ id: 'order-1', buyerId: 'buyer-1', totalPaisa: 9000, status: 'CREATED', paymentMethod: 'COD' }),
    })).rejects.toMatchObject({ details: { code: 'DELIVERY_TENDER_NOT_PREPAID' } });
    expect(prisma.payment.create).not.toHaveBeenCalled();
    expect(createPayment).not.toHaveBeenCalled();
  });

  it.each([undefined, null, '', 'UNKNOWN', 'UPI', 'prepaid'])(
    'refuses an absent or unsupported authoritative tender (%s) before payment or provider creation',
    async (paymentMethod) => {
      const createPayment = vi.fn();
      const getOrder = vi.fn().mockResolvedValue({
        id: 'order-1', buyerId: 'buyer-1', totalPaisa: 9000,
        status: 'CREATED', paymentMethod,
      });
      await expect(createCheckout({ orderId: 'order-1', userId: 'buyer-1' }, {
        youpi: { createPayment, verifyWebhook: vi.fn() }, getOrder,
      })).rejects.toMatchObject({
        statusCode: 409, details: { code: 'DELIVERY_TENDER_NOT_PREPAID' },
      });
      expect(prisma.payment.create).not.toHaveBeenCalled();
      expect(prisma.payment.updateMany).not.toHaveBeenCalled();
      expect(createPayment).not.toHaveBeenCalled();
    },
  );

  it('rejects a tender change during order revalidation before payment insertion', async () => {
    const createPayment = vi.fn();
    const base = { id: 'order-1', buyerId: 'buyer-1', totalPaisa: 9000, status: 'CREATED', paymentMethod: 'PREPAID' };
    await expect(createCheckout({ orderId: 'order-1', userId: 'buyer-1' }, {
      youpi: { createPayment, verifyWebhook: vi.fn() } as any,
      getOrder: vi.fn().mockResolvedValueOnce({ ...base, paymentMethod: 'PREPAID' }).mockResolvedValueOnce({ ...base, paymentMethod: 'COD' }),
    })).rejects.toMatchObject({ details: { code: 'DELIVERY_TENDER_NOT_PREPAID' } });
    expect(prisma.payment.create).not.toHaveBeenCalled();
    expect(createPayment).not.toHaveBeenCalled();
  });

  it.each(['COD', undefined, 'UNKNOWN'])('refuses a pending checkout replay if the authoritative tender becomes %s', async (paymentMethod) => {
    const original = {
      id: 'order-1', buyerId: 'buyer-1', totalPaisa: 9000,
      status: 'PENDING_PAYMENT', paymentMethod: 'PREPAID',
    };
    const key = 'checkout-replay-key';
    vi.mocked(prisma.payment.findUnique).mockResolvedValue({
      ...paymentRow, idempotencyKey: key,
    } as never);
    const getOrder = vi.fn()
      .mockResolvedValueOnce(original)
      .mockResolvedValueOnce({ ...original, paymentMethod });
    const createPayment = vi.fn();
    const onConfirmed = vi.fn();

    await expect(createCheckout(
      { orderId: 'order-1', userId: 'buyer-1', amountPaisa: 9000, idempotencyKey: key },
      { getOrder, youpi: { createPayment, verifyWebhook: vi.fn() }, onConfirmed },
    )).rejects.toMatchObject({
      statusCode: 409, details: { code: 'DELIVERY_TENDER_NOT_PREPAID' },
    });
    expect(getOrder).toHaveBeenCalledTimes(2);
    expect(prisma.payment.create).not.toHaveBeenCalled();
    expect(prisma.payment.updateMany).not.toHaveBeenCalled();
    expect(createPayment).not.toHaveBeenCalled();
    expect(onConfirmed).not.toHaveBeenCalled();
  });

  it.each(['COD', undefined, 'UNKNOWN'])('keeps remote session correlation but withholds its URL if tender becomes %s during gateway I/O', async (paymentMethod) => {
    const original = {
      id: 'order-1', buyerId: 'buyer-1', totalPaisa: 9000,
      status: 'PENDING_PAYMENT', paymentMethod: 'PREPAID',
    };
    const getOrder = vi.fn()
      .mockResolvedValueOnce(original)
      .mockResolvedValueOnce(original)
      .mockResolvedValueOnce(original)
      .mockResolvedValueOnce({ ...original, paymentMethod });
    const createPayment = vi.fn().mockResolvedValue({
      paymentId: 'external-session',
      checkoutUrl: 'http://127.0.0.1:7000/checkout/external-session',
    });
    const onConfirmed = vi.fn();

    await expect(createCheckout(
      { orderId: 'order-1', userId: 'buyer-1', amountPaisa: 9000 },
      { getOrder, youpi: { createPayment, verifyWebhook: vi.fn() }, onConfirmed },
    )).rejects.toMatchObject({
      statusCode: 409, details: { code: 'DELIVERY_TENDER_NOT_PREPAID' },
    });
    expect(getOrder).toHaveBeenCalledTimes(4);
    expect(createPayment).toHaveBeenCalledOnce();
    expect(prisma.payment.updateMany).toHaveBeenCalledWith({
      where: { id: 'pay-1', provider: 'youpi', status: 'PENDING', youpiPaymentId: null },
      data: { youpiPaymentId: 'external-session' },
    });
    expect(onConfirmed).not.toHaveBeenCalled();
  });

  it('rejects card tokens before any payment row or PSP request is created', async () => {
    const createPayment = vi.fn();
    await expect(createCheckout(
      { orderId: 'order-1', userId: 'buyer-1', amountPaisa: 9000, cardToken: 'test-card-token' },
      { youpi: { createPayment, verifyWebhook: vi.fn() } as any },
    )).rejects.toThrow('Card tokens are not accepted');
    expect(prisma.payment.create).not.toHaveBeenCalled();
    expect(createPayment).not.toHaveBeenCalled();
  });

  it('rejects a missing authoritative order lookup before creating a real checkout row', async () => {
    const createPayment = vi.fn();
    await expect(createCheckout(
      { orderId: 'order-1', userId: 'buyer-1', amountPaisa: 9000 },
      { youpi: { createPayment, verifyWebhook: vi.fn() } as any },
    )).rejects.toMatchObject({ statusCode: 503, code: 'ORDER_LOOKUP_UNAVAILABLE' });
    expect(prisma.payment.create).not.toHaveBeenCalled();
    expect(createPayment).not.toHaveBeenCalled();
  });

  it('fails closed if a database error prevents linking the gateway session', async () => {
    vi.mocked(prisma.payment.updateMany).mockRejectedValue(new Error('PostgreSQL unavailable'));
    const createPayment = vi.fn().mockResolvedValue({
      paymentId: 'external-session', checkoutUrl: 'http://127.0.0.1:7000/checkout/external-session',
    });
    await expect(createCheckout(
      { orderId: 'order-1', userId: 'buyer-1', amountPaisa: 9000 },
      {
        youpi: { createPayment, verifyWebhook: vi.fn() } as any,
        getOrder: vi.fn().mockResolvedValue({
          id: 'order-1', buyerId: 'buyer-1', totalPaisa: 9000, status: 'PENDING_PAYMENT', paymentMethod: 'PREPAID',
        }),
      },
    )).rejects.toThrow('PostgreSQL unavailable');
    expect(createPayment).toHaveBeenCalledOnce();
  });

  it('refuses a provider session collision instead of returning an unbound hosted URL', async () => {
    vi.mocked(prisma.payment.updateMany).mockResolvedValue({ count: 0 } as never);
    const createPayment = vi.fn().mockResolvedValue({
      paymentId: 'gateway-different', checkoutUrl: 'http://127.0.0.1:7000/checkout/gateway-different',
    });
    vi.mocked(prisma.payment.findUnique).mockResolvedValue({
      ...paymentRow, youpiPaymentId: 'already-linked',
    } as never);
    await expect(createCheckout(
      { orderId: 'order-1', userId: 'buyer-1', amountPaisa: 9000 },
      {
        youpi: { createPayment, verifyWebhook: vi.fn() } as any,
        getOrder: vi.fn().mockResolvedValue({
          id: 'order-1', buyerId: 'buyer-1', totalPaisa: 9000, status: 'PENDING_PAYMENT', paymentMethod: 'PREPAID',
        }),
      },
    )).rejects.toMatchObject({
      code: 'CONFLICT', details: { code: 'YOUPI_SESSION_CONFLICT' },
    });
  });

  it.each([
    ['cancelled', { id: 'order-1', buyerId: 'buyer-1', totalPaisa: 9000, status: 'CANCELLED', paymentMethod: 'PREPAID' }, 'ORDER_NOT_PAYABLE'],
    ['repriced', { id: 'order-1', buyerId: 'buyer-1', totalPaisa: 9001, status: 'PENDING_PAYMENT', paymentMethod: 'PREPAID' }, 'PAYMENT_AMOUNT_MISMATCH'],
  ])('does not return a checkout URL if the order becomes %s during remote gateway I/O', async (_reason, after, code) => {
    const original = {
      id: 'order-1', buyerId: 'buyer-1', totalPaisa: 9000, status: 'PENDING_PAYMENT', paymentMethod: 'PREPAID',
    };
    // Initial lookup, pre-insert guard and pre-gateway guard all see the
    // original order. Only the post-gateway guard sees cancellation/reprice.
    // Without the third original response this test exits *before* the
    // provider call, and never covers remote I/O races.
    const getOrder = vi.fn()
      .mockResolvedValueOnce(original)
      .mockResolvedValueOnce(original)
      .mockResolvedValueOnce(original)
      .mockResolvedValueOnce(after);
    const createPayment = vi.fn().mockResolvedValue({
      paymentId: 'external-session',
      checkoutUrl: 'http://127.0.0.1:7000/checkout/external-session',
    });
    const onConfirmed = vi.fn();
    await expect(createCheckout(
      { orderId: 'order-1', userId: 'buyer-1', amountPaisa: 9000 },
      { getOrder, youpi: { createPayment, verifyWebhook: vi.fn() } as any, onConfirmed },
    )).rejects.toMatchObject({
      statusCode: 409, details: { code },
    });
    // The gateway request already happened, and its session was durably
    // correlated, but a cancelled/repriced order gets no checkout URL back.
    // A provider observer event is never authority to confirm that payment.
    expect(createPayment).toHaveBeenCalledOnce();
    expect(prisma.payment.updateMany).toHaveBeenCalledWith({
      where: { id: 'pay-1', provider: 'youpi', status: 'PENDING', youpiPaymentId: null },
      data: { youpiPaymentId: 'external-session' },
    });
    expect(getOrder).toHaveBeenCalledTimes(4);
    expect(onConfirmed).not.toHaveBeenCalled();
  });

  it('refuses to expose a linked provider session if the order lookup switches identity after gateway I/O', async () => {
    const original = {
      id: 'order-1', buyerId: 'buyer-1', totalPaisa: 9000, status: 'PENDING_PAYMENT', paymentMethod: 'PREPAID',
    };
    const getOrder = vi.fn()
      .mockResolvedValueOnce(original)
      .mockResolvedValueOnce(original)
      .mockResolvedValueOnce(original)
      .mockResolvedValueOnce({ ...original, id: 'different-order' });
    const createPayment = vi.fn().mockResolvedValue({
      paymentId: 'external-session',
      checkoutUrl: 'http://127.0.0.1:7000/checkout/external-session',
    });
    const onConfirmed = vi.fn();
    await expect(createCheckout(
      { orderId: 'order-1', userId: 'buyer-1', amountPaisa: 9000 },
      { getOrder, youpi: { createPayment, verifyWebhook: vi.fn() } as any, onConfirmed },
    )).rejects.toMatchObject({ statusCode: 404 });

    expect(getOrder).toHaveBeenCalledTimes(4);
    expect(createPayment).toHaveBeenCalledOnce();
    expect(prisma.payment.updateMany).toHaveBeenCalledWith({
      where: { id: 'pay-1', provider: 'youpi', status: 'PENDING', youpiPaymentId: null },
      data: { youpiPaymentId: 'external-session' },
    });
    expect(onConfirmed).not.toHaveBeenCalled();
  });

  it.each([2_147_483_648, Number.MAX_SAFE_INTEGER])(
    'rejects an out-of-PostgreSQL-Int32 checkout paisa amount (%s) before DB and gateway calls',
    async (amountPaisa) => {
      const createPayment = vi.fn();
      await expect(createCheckout(
        { orderId: 'order-1', userId: 'buyer-1', amountPaisa },
        { youpi: { createPayment, verifyWebhook: vi.fn() } as any },
      )).rejects.toMatchObject({ statusCode: 400 });
      expect(prisma.payment.create).not.toHaveBeenCalled();
      expect(createPayment).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['a mismatched order ID', { id: 'a-different-order', status: 'CREATED' }, 404],
    ['another buyer', { buyerId: 'other-buyer', status: 'CREATED' }, 403],
    ['a cancelled order', { buyerId: 'buyer-1', status: 'CANCELLED' }, 409],
  ])('refuses checkout for %s before any provider or payment creation', async (_reason, change, statusCode) => {
    const getOrder = vi.fn().mockResolvedValue({
      ...{ id: 'order-1', buyerId: 'buyer-1', totalPaisa: 9000, status: 'CREATED', paymentMethod: 'PREPAID' },
      ...change,
    });
    const createPayment = vi.fn();
    await expect(createCheckout(
      { orderId: 'order-1', userId: 'buyer-1', amountPaisa: 9000 },
      { getOrder, youpi: { createPayment, verifyWebhook: vi.fn() } as any },
    )).rejects.toMatchObject({ statusCode });
    expect(prisma.payment.create).not.toHaveBeenCalled();
    expect(createPayment).not.toHaveBeenCalled();
  });

  it('rejects forged client amounts before initiating YouPI payment', async () => {
    const createPayment = vi.fn();
    const getOrder = vi.fn().mockResolvedValue({
      id: 'order-1',
      buyerId: 'buyer-1',
      totalPaisa: 9000,
      status: 'CREATED', paymentMethod: 'PREPAID',
    });
    await expect(createCheckout(
      { orderId: 'order-1', userId: 'buyer-1', provider: 'youpi', amountPaisa: 1 },
      { youpi: { createPayment, verifyWebhook: vi.fn() } as any, getOrder },
    )).rejects.toThrow('amountPaisa must match');
    expect(prisma.payment.create).not.toHaveBeenCalled();
    expect(createPayment).not.toHaveBeenCalled();
  });

  it('blocks direct payment confirmation for all YouPI payment rows', async () => {
    await expect(confirmPayment('pay-1', 'fake-utr', 'buyer-1')).rejects.toThrow('independent bank reconciliation');
    expect(prisma.payment.update).not.toHaveBeenCalled();
  });

  it('does not let the legacy shared-secret webhook settle or fail YouPI payments', async () => {
    const deps = { webhookSecret: 'local-shared-secret' };
    await expect(
      confirmFromWebhook('pay-1', 'fake-external-session', 'local-shared-secret', deps),
    ).rejects.toThrow('YouPI webhook cannot confirm payment');
    await expect(
      markFailedFromWebhook('pay-1', 'fake-external-session', 'local-shared-secret', deps),
    ).rejects.toThrow('YouPI webhook cannot change the payment state');
    expect(prisma.payment.update).not.toHaveBeenCalled();
  });

  it('rejects direct confirmation of historical Razorpay rows when PSP is disconnected', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue({
      ...paymentRow, provider: 'razorpay', gatewayTxId: null,
    } as never);
    await expect(confirmPayment('pay-1', 'untrusted-buyer-reference', 'buyer-1'))
      .rejects.toThrow('Only explicit non-production mock payments');
    expect(prisma.payment.findFirst).not.toHaveBeenCalled();
    expect(prisma.payment.update).not.toHaveBeenCalled();
  });

  it('blocks historical Razorpay refunds when the PSP executor is disconnected', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue({
      ...paymentRow,
      provider: 'razorpay',
      gatewayTxId: 'rzp_legacy_charge',
      status: 'CONFIRMED',
    } as never);
    await expect(markRefunded('pay-1', 'support-1')).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { code: 'REFUND_EXECUTOR_UNAVAILABLE' },
    });
    expect(prisma.payment.update).not.toHaveBeenCalled();
    expect(prisma.refund.findUnique).not.toHaveBeenCalled();
  });

  it('blocks simulated refunds rather than marking actual money returned', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue({
      ...paymentRow,
      status: 'CONFIRMED',
    } as never);
    await expect(markRefunded('pay-1', 'support-1')).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(prisma.payment.update).not.toHaveBeenCalled();
  });
});
