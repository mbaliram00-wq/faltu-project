import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@faltu/db', () => ({
  prisma: {
    payment: {
      create: vi.fn().mockResolvedValue({
        id: 'pay-1',
        orderId: 'ord-1',
        userId: 'user-1',
        amountPaisa: 9000,
        status: 'PENDING',
        provider: 'razorpay',
        gatewayTxId: null,
        cardFingerprint: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    processedWebhook: { upsert: vi.fn() },
    refund: { upsert: vi.fn(), findMany: vi.fn().mockResolvedValue([]), aggregate: vi.fn() },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({})),
  },
}));

import { prisma } from '@faltu/db';
import { createCheckout } from './service.js';

describe('createCheckout Razorpay wiring', () => {
  beforeEach(() => vi.clearAllMocks());

  it('invokes the configured Razorpay provider with the server-calculated amount', async () => {
    const getOrder = vi.fn().mockResolvedValue({
      id: 'ord-1',
      buyerId: 'user-1',
      totalPaisa: 9000,
      status: 'CREATED',
    });
    const createOrder = vi.fn().mockResolvedValue({ id: 'order_rzp_1', amount: 9000, currency: 'INR' });
    const razorpay = { keyId: 'rzp_test_key', createOrder, fetchOrder: vi.fn(), fetchPayment: vi.fn(), createRefund: vi.fn(), verifyWebhookSignature: vi.fn(), parseWebhookEvent: vi.fn(), fetchOrdersByReceipt: vi.fn().mockResolvedValue([]) } as any;

    const result = await createCheckout(
      { orderId: 'ord-1', userId: 'user-1', provider: 'razorpay' },
      { getOrder, razorpay },
    );

    expect(createOrder).toHaveBeenCalledWith(9000, 'pay-1', { orderId: 'ord-1', paymentId: 'pay-1' });
    expect(result.razorpay).toEqual({ orderId: 'order_rzp_1', keyId: 'rzp_test_key' });
    expect(result.replayed).toBe(false);
  });

  it('does not call Razorpay when no provider is configured (mock path)', async () => {
    const getOrder = vi.fn().mockResolvedValue({
      id: 'ord-1',
      buyerId: 'user-1',
      totalPaisa: 9000,
      status: 'CREATED',
    });
    const result = await createCheckout(
      { orderId: 'ord-1', userId: 'user-1', provider: 'razorpay' },
      { getOrder },
    );
    expect(result.razorpay).toBeUndefined();
  });

  it('propagates Razorpay createOrder failure (no silent mock fallback)', async () => {
    const getOrder = vi.fn().mockResolvedValue({
      id: 'ord-1',
      buyerId: 'user-1',
      totalPaisa: 9000,
      status: 'CREATED',
    });
    const razorpay = {
      keyId: 'rzp_test_key',
      createOrder: vi.fn().mockRejectedValue(new Error('rzp down')),
      fetchOrder: vi.fn(), fetchPayment: vi.fn(), createRefund: vi.fn(),
      verifyWebhookSignature: vi.fn(), parseWebhookEvent: vi.fn(), fetchOrdersByReceipt: vi.fn().mockResolvedValue([]),
    } as any;
    await expect(
      createCheckout({ orderId: 'ord-1', userId: 'user-1', provider: 'razorpay' }, { getOrder, razorpay }),
    ).rejects.toThrow('rzp down');
    expect(prisma.payment.create).toHaveBeenCalled();
  });

  it('rejects amount mismatch before touching Razorpay', async () => {
    const getOrder = vi.fn().mockResolvedValue({
      id: 'ord-1',
      buyerId: 'user-1',
      totalPaisa: 9000,
      status: 'CREATED',
    });
    const createOrder = vi.fn();
    const razorpay = { keyId: 'k', createOrder, fetchOrder: vi.fn(), fetchPayment: vi.fn(), createRefund: vi.fn(), verifyWebhookSignature: vi.fn(), parseWebhookEvent: vi.fn(), fetchOrdersByReceipt: vi.fn().mockResolvedValue([]) } as any;
    await expect(
      createCheckout({ orderId: 'ord-1', userId: 'user-1', amountPaisa: 1, provider: 'razorpay' }, { getOrder, razorpay }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(createOrder).not.toHaveBeenCalled();
  });
});
