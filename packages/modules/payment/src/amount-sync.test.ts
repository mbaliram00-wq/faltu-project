import { describe, it, expect, vi, beforeEach } from 'vitest';
import { syncAmountToOrderTotal } from './service.js';

vi.mock('@faltu/db', () => ({
  prisma: {
    payment: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
}));

/** toPayment's prisma row shape (subset the mapper reads). */
const row = (over: Record<string, unknown> = {}) => ({
  id: 'pay-1',
  orderId: 'ord-1',
  userId: 'user-1',
  amountPaisa: 4500,
  status: 'CONFIRMED',
  provider: 'mock',
  gatewayTxId: 'gw-1',
  refundedAmountPaisa: null,
  cardFingerprint: null,
  idempotencyKey: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...over,
});

const { prisma } = (await import('@faltu/db')) as unknown as {
  prisma: {
    payment: { findUnique: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
  };
};

describe('syncAmountToOrderTotal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('bumps a CONFIRMED payment to the new order total (stage-4 add-items)', async () => {
    prisma.payment.findUnique.mockResolvedValue(row({ amountPaisa: 4500 }));
    prisma.payment.update.mockResolvedValue(row({ amountPaisa: 9000 }));
    const out = await syncAmountToOrderTotal('ord-1', 9000);
    expect(out?.amountPaisa).toBe(9000);
    expect(prisma.payment.update).toHaveBeenCalledWith({ where: { id: 'pay-1' }, data: { amountPaisa: 9000 } });
  });

  it('freezes every non-CONFIRMED payment state', async () => {
    for (const status of ['PENDING', 'FAILED', 'REFUNDED']) {
      vi.clearAllMocks();
      prisma.payment.findUnique.mockResolvedValue(row({ status }));
      const out = await syncAmountToOrderTotal('ord-1', 9000);
      expect(out?.amountPaisa).toBe(4500);
      expect(prisma.payment.update).not.toHaveBeenCalled();
    }
  });

  it('refuses to raise a CAPTURED real-PSP payment (the delta needs a new charge)', async () => {
    prisma.payment.findUnique.mockResolvedValue(row({ amountPaisa: 4500, status: 'CONFIRMED' }));
    const razorpay = {
      createRefund: vi.fn(),
      createOrder: vi.fn(),
      fetchOrder: vi.fn(),
      fetchPayment: vi.fn(),
      verifyWebhookSignature: vi.fn(),
      parseWebhookEvent: vi.fn(), fetchOrdersByReceipt: vi.fn().mockResolvedValue([]),
      keyId: 'rzp_test',
    };
    await expect(syncAmountToOrderTotal('ord-1', 9000, { razorpay })).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'AMOUNT_SYNC_REQUIRES_NEW_CHARGE', capturedPaisa: 4500, requestedPaisa: 9000 },
    });
    expect(prisma.payment.update).not.toHaveBeenCalled();
  });

  it('refuses a real-PSP amount raise when a CONFIRMED row has no transaction id', async () => {
    prisma.payment.findUnique.mockResolvedValue(row({
      amountPaisa: 4500,
      provider: 'razorpay',
      gatewayTxId: null,
    }));
    const razorpay = {
      createRefund: vi.fn(),
      createOrder: vi.fn(),
      fetchOrder: vi.fn(),
      fetchPayment: vi.fn(),
      verifyWebhookSignature: vi.fn(),
      parseWebhookEvent: vi.fn(),
      fetchOrdersByReceipt: vi.fn().mockResolvedValue([]),
      keyId: 'rzp_test',
    };

    await expect(syncAmountToOrderTotal('ord-1', 9000, { razorpay })).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'AMOUNT_SYNC_REQUIRES_NEW_CHARGE' },
    });
    expect(prisma.payment.update).not.toHaveBeenCalled();
  });

  it('allows the raise without a real PSP (mock PSP — the internal row is the truth)', async () => {
    prisma.payment.findUnique.mockResolvedValue(row({ amountPaisa: 4500 }));
    prisma.payment.update.mockResolvedValue(row({ amountPaisa: 9000 }));
    const out = await syncAmountToOrderTotal('ord-1', 9000);
    expect(out?.amountPaisa).toBe(9000);
  });

  it('allows a rollback (lowering back to the captured amount)', async () => {
    prisma.payment.findUnique.mockResolvedValue(row({ amountPaisa: 9000 }));
    prisma.payment.update.mockResolvedValue(row({ amountPaisa: 4500 }));
    const razorpay = {
      createRefund: vi.fn(),
      createOrder: vi.fn(),
      fetchOrder: vi.fn(),
      fetchPayment: vi.fn(),
      verifyWebhookSignature: vi.fn(),
      parseWebhookEvent: vi.fn(), fetchOrdersByReceipt: vi.fn().mockResolvedValue([]),
      keyId: 'rzp_test',
    };
    const out = await syncAmountToOrderTotal('ord-1', 4500, { razorpay });
    expect(out?.amountPaisa).toBe(4500);
    expect(prisma.payment.update).toHaveBeenCalledWith({ where: { id: 'pay-1' }, data: { amountPaisa: 4500 } });
  });

  it('no-ops when the amount already matches', async () => {
    prisma.payment.findUnique.mockResolvedValue(row({ amountPaisa: 9000 }));
    await syncAmountToOrderTotal('ord-1', 9000);
    expect(prisma.payment.update).not.toHaveBeenCalled();
  });
});
