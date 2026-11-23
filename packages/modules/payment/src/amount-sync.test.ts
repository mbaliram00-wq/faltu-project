import { describe, it, expect, vi, beforeEach } from 'vitest';
import { syncAmountToOrderTotal } from './service.js';

vi.mock('@faltu/db', () => ({
  prisma: {
    payment: {
      findUnique: vi.fn(),
      updateMany: vi.fn(),
    },
  },
}));

/** Prisma payment row shape consumed by the payment repository mapper. */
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
    payment: {
      findUnique: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
    };
  };
};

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

describe('syncAmountToOrderTotal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prisma.payment.findUnique.mockReset();
    prisma.payment.updateMany.mockReset();
  });

  it('raises a CONFIRMED mock payment with a monotonic database compare-and-set', async () => {
    prisma.payment.findUnique
      .mockResolvedValueOnce(row({ amountPaisa: 4500 }))
      .mockResolvedValueOnce(row({ amountPaisa: 9000 }));
    prisma.payment.updateMany.mockResolvedValue({ count: 1 });

    const out = await syncAmountToOrderTotal('ord-1', 9000);
    expect(out?.amountPaisa).toBe(9000);
    expect(prisma.payment.updateMany).toHaveBeenCalledWith({
      where: { id: 'pay-1', status: 'CONFIRMED', provider: 'mock', amountPaisa: { lt: 9000 } },
      data: { amountPaisa: 9000 },
    });
  });

  it('rejects a concurrent provider change between the initial mock read and the database update', async () => {
    prisma.payment.findUnique
      .mockResolvedValueOnce(row({ provider: 'mock', amountPaisa: 4500 }))
      .mockResolvedValueOnce(row({ provider: 'razorpay', amountPaisa: 4500 }));
    prisma.payment.updateMany.mockResolvedValue({ count: 0 });

    await expect(syncAmountToOrderTotal('ord-1', 9000)).rejects.toMatchObject({
      details: { code: 'PAYMENT_AMOUNT_SYNC_CONFLICT' },
    });
    expect(prisma.payment.updateMany).toHaveBeenCalledWith({
      where: { id: 'pay-1', status: 'CONFIRMED', provider: 'mock', amountPaisa: { lt: 9000 } },
      data: { amountPaisa: 9000 },
    });
  });

  it('refuses a simulated production mock ledger increase without a separate charge', async () => {
    prisma.payment.findUnique.mockResolvedValue(row({ provider: 'mock', amountPaisa: 4500 }));
    vi.stubEnv('NODE_ENV', 'production');
    try {
      await expect(syncAmountToOrderTotal('ord-1', 9000)).rejects.toMatchObject({
        details: { code: 'AMOUNT_SYNC_REQUIRES_NEW_CHARGE' },
      });
      expect(prisma.payment.updateMany).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('preserves every non-CONFIRMED payment state', async () => {
    for (const status of ['PENDING', 'FAILED', 'REFUNDED']) {
      prisma.payment.findUnique.mockResolvedValueOnce(row({ status }));
      const out = await syncAmountToOrderTotal('ord-1', 9000);
      expect(out?.amountPaisa).toBe(4500);
      expect(out?.status).toBe(status);
    }
    expect(prisma.payment.updateMany).not.toHaveBeenCalled();
  });

  it('refuses to raise a captured real-PSP payment without a second charge', async () => {
    prisma.payment.findUnique.mockResolvedValue(row({ amountPaisa: 4500, provider: 'razorpay' }));
    await expect(syncAmountToOrderTotal('ord-1', 9000, { razorpay })).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'AMOUNT_SYNC_REQUIRES_NEW_CHARGE', capturedPaisa: 4500, requestedPaisa: 9000 },
    });
    expect(prisma.payment.updateMany).not.toHaveBeenCalled();
  });

  it('refuses a real-PSP amount increase even when the confirmed row has no gateway transaction ID', async () => {
    prisma.payment.findUnique.mockResolvedValue(row({
      amountPaisa: 4500,
      provider: 'razorpay',
      gatewayTxId: null,
    }));
    await expect(syncAmountToOrderTotal('ord-1', 9000, { razorpay })).rejects.toMatchObject({
      details: { code: 'AMOUNT_SYNC_REQUIRES_NEW_CHARGE' },
    });
    expect(prisma.payment.updateMany).not.toHaveBeenCalled();
  });

  it.each(['razorpay', 'youpi'])(
    'rejects raising a confirmed %s ledger amount when the provider adapter is absent',
    async (provider) => {
      prisma.payment.findUnique.mockResolvedValue(row({
        provider, amountPaisa: 4500, gatewayTxId: null,
      }));
      await expect(syncAmountToOrderTotal('ord-1', 9000)).rejects.toMatchObject({
        statusCode: 409,
        details: { code: 'AMOUNT_SYNC_REQUIRES_NEW_CHARGE' },
      });
      expect(prisma.payment.updateMany).not.toHaveBeenCalled();
    },
  );

  it('rejects lowering a confirmed amount in both mock and real PSP modes', async () => {
    for (const deps of [{}, { razorpay }]) {
      prisma.payment.findUnique.mockResolvedValueOnce(row({ amountPaisa: 9000 }));
      await expect(syncAmountToOrderTotal('ord-1', 4500, deps)).rejects.toMatchObject({
        statusCode: 409,
        details: { code: 'AMOUNT_SYNC_DECREASE_FORBIDDEN', confirmedPaisa: 9000, requestedPaisa: 4500 },
      });
    }
    expect(prisma.payment.updateMany).not.toHaveBeenCalled();
  });

  it('refuses fractional, negative, and out-of-Int32 order totals', async () => {
    for (const invalid of [1.5, -1, 2_147_483_648, Number.NaN]) {
      prisma.payment.findUnique.mockResolvedValueOnce(row());
      await expect(syncAmountToOrderTotal('ord-1', invalid)).rejects.toMatchObject({
        details: { code: 'AMOUNT_SYNC_INVALID_TOTAL' },
      });
    }
    expect(prisma.payment.updateMany).not.toHaveBeenCalled();
  });

  it('treats a concurrently committed identical amount as a safe replay', async () => {
    prisma.payment.findUnique
      .mockResolvedValueOnce(row({ amountPaisa: 4500 }))
      .mockResolvedValueOnce(row({ amountPaisa: 9000 }));
    prisma.payment.updateMany.mockResolvedValue({ count: 0 });
    expect((await syncAmountToOrderTotal('ord-1', 9000))?.amountPaisa).toBe(9000);
  });

  it('refuses a stale worker after another update raised the amount further', async () => {
    prisma.payment.findUnique
      .mockResolvedValueOnce(row({ amountPaisa: 4500 }))
      .mockResolvedValueOnce(row({ amountPaisa: 11_000 }));
    prisma.payment.updateMany.mockResolvedValue({ count: 0 });
    await expect(syncAmountToOrderTotal('ord-1', 9000)).rejects.toMatchObject({
      details: { code: 'PAYMENT_AMOUNT_SYNC_CONFLICT' },
    });
  });

  it('refuses to rewrite a payment refunded between the preflight and CAS', async () => {
    prisma.payment.findUnique
      .mockResolvedValueOnce(row({ amountPaisa: 4500 }))
      .mockResolvedValueOnce(row({ amountPaisa: 4500, status: 'REFUNDED' }));
    prisma.payment.updateMany.mockResolvedValue({ count: 0 });
    await expect(syncAmountToOrderTotal('ord-1', 9000)).rejects.toMatchObject({
      details: { code: 'PAYMENT_AMOUNT_SYNC_CONFLICT' },
    });
  });

  it('returns the confirmed payment without writing when the amount already matches', async () => {
    prisma.payment.findUnique.mockResolvedValue(row({ amountPaisa: 9000 }));
    expect((await syncAmountToOrderTotal('ord-1', 9000))?.amountPaisa).toBe(9000);
    expect(prisma.payment.updateMany).not.toHaveBeenCalled();
  });
});
