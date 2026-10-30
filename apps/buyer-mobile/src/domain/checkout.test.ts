import { describe, expect, it, vi } from 'vitest';
import { runCheckoutCart, runBuy } from './checkout';

const mockOrder = { id: 'order_1', status: 'CONFIRMED', totalPaisa: 12_345 } as const;
const mockPayment = { id: 'pay_1', amountPaisa: 12_345 } as const;

describe('runCheckoutCart', () => {
  it('happy path', async () => {
    const api = {
      checkoutCart: vi.fn().mockResolvedValue({ order: mockOrder }),
      createPaymentCheckout: vi.fn().mockResolvedValue(mockPayment),
      confirmPayment: vi.fn().mockResolvedValue(mockPayment),
    };
    const result = await runCheckoutCart(api as any, { citySlug: 'gurgaon' });
    expect(result.order.id).toBe('order_1');
    expect(api.checkoutCart).toHaveBeenCalledTimes(1);
    expect(api.createPaymentCheckout).toHaveBeenCalledWith('order_1', { idempotencyKey: 'checkout_order_1' });
    expect(api.confirmPayment).toHaveBeenCalledWith('pay_1', 'confirm_order_1');
  });

  it('COD: skips payment create/confirm (server confirms at creation)', async () => {
    const api = {
      checkoutCart: vi.fn().mockResolvedValue({ order: mockOrder }),
      createPaymentCheckout: vi.fn(),
      confirmPayment: vi.fn(),
    };
    const result = await runCheckoutCart(api as any, {
      citySlug: 'gurgaon',
      paymentMethod: 'COD',
    });
    expect(result.order.id).toBe('order_1');
    expect(api.checkoutCart).toHaveBeenCalledWith(
      expect.objectContaining({ paymentMethod: 'COD' }),
    );
    expect(api.createPaymentCheckout).not.toHaveBeenCalled();
    expect(api.confirmPayment).not.toHaveBeenCalled();
  });

  it('retries on transient network failure then succeeds', async () => {
    const api = {
      checkoutCart: vi
        .fn()
        .mockRejectedValueOnce(new Error('network error'))
        .mockResolvedValueOnce({ order: mockOrder }),
      createPaymentCheckout: vi.fn().mockResolvedValue(mockPayment),
      confirmPayment: vi.fn().mockResolvedValue(mockPayment),
    };
    const result = await runCheckoutCart(api as any, { citySlug: 'gurgaon' });
    expect(result.order.id).toBe('order_1');
    expect(api.checkoutCart).toHaveBeenCalledTimes(2);
  });

  it('throws immediately on non-transient error', async () => {
    const api = {
      checkoutCart: vi.fn().mockRejectedValue(new Error('insufficient inventory')),
      createPaymentCheckout: vi.fn(),
      confirmPayment: vi.fn(),
    };
    await expect(runCheckoutCart(api as any, { citySlug: 'gurgaon' })).rejects.toThrow('insufficient inventory');
    expect(api.checkoutCart).toHaveBeenCalledTimes(1);
  });

  it('retries on timeout', async () => {
    const api = {
      checkoutCart: vi
        .fn()
        .mockRejectedValueOnce(new Error('request timeout'))
        .mockResolvedValue({ order: mockOrder }),
      createPaymentCheckout: vi.fn().mockResolvedValue(mockPayment),
      confirmPayment: vi.fn().mockResolvedValue(mockPayment),
    };
    const result = await runCheckoutCart(api as any, { citySlug: 'gurgaon' });
    expect(result.order.id).toBe('order_1');
    expect(api.checkoutCart).toHaveBeenCalledTimes(2);
  });

  it('throws on payment creation failure (G1: no silent swallowing)', async () => {
    const api = {
      checkoutCart: vi.fn().mockResolvedValue({ order: mockOrder }),
      createPaymentCheckout: vi.fn().mockRejectedValue(new Error('payment provider error')),
      confirmPayment: vi.fn(),
    };
    try {
      await runCheckoutCart(api as any, { citySlug: 'gurgaon' });
    } catch (e) {
      expect((e as Error).message).toContain('Payment creation failed');
      expect(api.confirmPayment).not.toHaveBeenCalled();
      return;
    }
    expect('should have thrown').toBe(false);
  });

  it('does not start payment when payment amount differs from server order total', async () => {
    const api = {
      checkoutCart: vi.fn().mockResolvedValue({ order: mockOrder }),
      createPaymentCheckout: vi.fn().mockResolvedValue({ ...mockPayment, amountPaisa: 12_344 }),
      confirmPayment: vi.fn(),
      openRazorpay: vi.fn(),
    };
    await expect(runCheckoutCart(api as any, { citySlug: 'gurgaon' }))
      .rejects.toThrow('Payment amount mismatch');
    expect(api.confirmPayment).not.toHaveBeenCalled();
    expect(api.openRazorpay).not.toHaveBeenCalled();
  });

  it('does not confirm a one-tap buy when payment amount differs from order total', async () => {
    const api = {
      createOrder: vi.fn().mockResolvedValue(mockOrder),
      createPaymentCheckout: vi.fn().mockResolvedValue({ ...mockPayment, amountPaisa: 1 }),
      confirmPayment: vi.fn(),
      getOrder: vi.fn(),
    };
    await expect(runBuy(api as any, 'store_1', 'prod_1'))
      .rejects.toThrow('Payment amount mismatch');
    expect(api.confirmPayment).not.toHaveBeenCalled();
  });

  it('throws on payment confirmation failure (G1: no silent swallowing)', async () => {
    const api = {
      checkoutCart: vi.fn().mockResolvedValue({ order: mockOrder }),
      createPaymentCheckout: vi.fn().mockResolvedValue(mockPayment),
      confirmPayment: vi.fn().mockRejectedValue(new Error('confirm error')),
    };
    try {
      await runCheckoutCart(api as any, { citySlug: 'gurgaon' });
    } catch (e) {
      expect((e as Error).message).toContain('Payment confirmation failed');
      return;
    }
    expect('should have thrown').toBe(false);
  });
});

describe('runBuy', () => {
  it('happy path', async () => {
    const api = {
      createOrder: vi.fn().mockResolvedValue({ id: 'order_1', status: 'CONFIRMED' }),
      createPaymentCheckout: vi.fn().mockResolvedValue(mockPayment),
      confirmPayment: vi.fn().mockResolvedValue({ id: 'pay_1' }),
      getOrder: vi.fn().mockResolvedValue(mockOrder),
    };
    const result = await runBuy(api as any, 'store_1', 'prod_1');
    expect(result.id).toBe('order_1');
    expect(api.createOrder).toHaveBeenCalledWith(
      { storeId: 'store_1', items: [{ productId: 'prod_1', quantity: 1 }] },
      { idempotencyKey: 'order_store_1_prod_1:1' },
    );
  });

  it('retries createOrder on transient failure', async () => {
    const api = {
      createOrder: vi
        .fn()
        .mockRejectedValueOnce(new Error('ECONNREFUSED'))
        .mockResolvedValue({ id: 'order_1', status: 'CONFIRMED' }),
      createPaymentCheckout: vi.fn().mockResolvedValue({ id: 'pay_1' }),
      confirmPayment: vi.fn().mockResolvedValue({ id: 'pay_1' }),
      getOrder: vi.fn().mockResolvedValue({ id: 'order_1', status: 'CONFIRMED' }),
    };
    const result = await runBuy(api as any, 'store_1', 'prod_1');
    expect(result.id).toBe('order_1');
    expect(api.createOrder).toHaveBeenCalledTimes(2);
  });
});
