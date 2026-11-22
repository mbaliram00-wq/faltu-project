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
  },
}));

import { prisma } from '@faltu/db';
import { createCheckout } from './service.js';

const getOrder = vi.fn().mockResolvedValue({
  id: 'ord-1',
  buyerId: 'user-1',
  totalPaisa: 9000,
  status: 'CREATED',
});

describe('retired Razorpay checkout does not produce new payment sessions', () => {
  beforeEach(() => vi.clearAllMocks());

  it('rejects new Razorpay checkouts even when the legacy adapter was supplied', async () => {
    const createOrder = vi.fn();
    const razorpay = { createOrder, keyId: 'unused-legacy-key' } as any;
    await expect(createCheckout(
      { orderId: 'ord-1', userId: 'user-1', provider: 'razorpay' },
      { getOrder, razorpay },
    )).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(prisma.payment.create).not.toHaveBeenCalled();
    expect(createOrder).not.toHaveBeenCalled();
  });

  it('refuses the retired provider when no current online gateway is configured', async () => {
    await expect(createCheckout(
      { orderId: 'ord-1', userId: 'user-1', provider: 'razorpay' },
      { getOrder },
    )).rejects.toThrow('retired');
    expect(prisma.payment.create).not.toHaveBeenCalled();
  });

  it('fails closed for prepaid YouPI when the sandbox provider is not configured', async () => {
    await expect(createCheckout(
      { orderId: 'ord-1', userId: 'user-1', provider: 'youpi' },
      { getOrder },
    )).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { code: 'ONLINE_PAYMENT_UNAVAILABLE' },
    });
    expect(prisma.payment.create).not.toHaveBeenCalled();
  });

  it('rejects unsupported gateways before checking client-supplied amounts', async () => {
    const createOrder = vi.fn();
    await expect(createCheckout(
      { orderId: 'ord-1', userId: 'user-1', amountPaisa: 1, provider: 'razorpay' },
      { getOrder, razorpay: { createOrder } as any },
    )).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(prisma.payment.create).not.toHaveBeenCalled();
    expect(createOrder).not.toHaveBeenCalled();
  });
});
