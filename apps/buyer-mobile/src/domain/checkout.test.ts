import { describe, expect, it, vi } from 'vitest';
import { runCheckoutCart, runBuy } from './checkout';

const ORDER_TOTAL = 4500;
const mockOrder = { id: 'order_1', status: 'CONFIRMED', totalPaisa: ORDER_TOTAL } as const;
const mockPayment = { id: 'pay_1', amountPaisa: ORDER_TOTAL } as const;

describe('runCheckoutCart', () => {
  it('happy path', async () => {
    const api = {
      checkoutCart: vi.fn().mockResolvedValue({ order: mockOrder }),
      createPaymentCheckout: vi.fn().mockResolvedValue(mockPayment),
      confirmPayment: vi.fn().mockResolvedValue(mockPayment),
    };
    const result = await runCheckoutCart(api as any, { citySlug: 'gurgaon', quoteId: 'quote_1' });
    expect(result.order.id).toBe('order_1');
    expect(api.checkoutCart).toHaveBeenCalledWith(expect.objectContaining({ quoteId: 'quote_1' }));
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
      quoteId: 'quote_1',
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
    const result = await runCheckoutCart(api as any, { citySlug: 'gurgaon', quoteId: 'quote_1' });
    expect(result.order.id).toBe('order_1');
    expect(api.checkoutCart).toHaveBeenCalledTimes(2);
  });

  it('throws immediately on non-transient error', async () => {
    const api = {
      checkoutCart: vi.fn().mockRejectedValue(new Error('insufficient inventory')),
      createPaymentCheckout: vi.fn(),
      confirmPayment: vi.fn(),
    };
    await expect(runCheckoutCart(api as any, { citySlug: 'gurgaon', quoteId: 'quote_1' })).rejects.toThrow('insufficient inventory');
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
    const result = await runCheckoutCart(api as any, { citySlug: 'gurgaon', quoteId: 'quote_1' });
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
      await runCheckoutCart(api as any, { citySlug: 'gurgaon', quoteId: 'quote_1' });
    } catch (e) {
      expect((e as Error).message).toContain('Payment creation failed');
      expect(api.confirmPayment).not.toHaveBeenCalled();
      return;
    }
    expect('should have thrown').toBe(false);
  });

  it('throws on payment confirmation failure (G1: no silent swallowing)', async () => {
    const api = {
      checkoutCart: vi.fn().mockResolvedValue({ order: mockOrder }),
      createPaymentCheckout: vi.fn().mockResolvedValue({ id: 'pay_1', amountPaisa: ORDER_TOTAL }),
      confirmPayment: vi.fn().mockRejectedValue(new Error('confirm error')),
    };
    try {
      await runCheckoutCart(api as any, { citySlug: 'gurgaon', quoteId: 'quote_1' });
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
      createOrder: vi.fn().mockResolvedValue({ id: 'order_1', status: 'CONFIRMED', totalPaisa: ORDER_TOTAL }),
      createPaymentCheckout: vi.fn().mockResolvedValue({ id: 'pay_1', amountPaisa: ORDER_TOTAL }),
      confirmPayment: vi.fn().mockResolvedValue({ id: 'pay_1' }),
      getOrder: vi.fn().mockResolvedValue({ id: 'order_1', status: 'CONFIRMED', totalPaisa: ORDER_TOTAL }),
    };
    const result = await runBuy(api as any, 'store_1', 'prod_1', 'quick-buy-test-0001');
    expect(result.id).toBe('order_1');
    expect(api.createOrder).toHaveBeenCalledWith(
      { storeId: 'store_1', items: [{ productId: 'prod_1', quantity: 1 }] },
      { idempotencyKey: 'quick-buy-test-0001' },
    );
  });

  it('forwards the selected delivery pin with an idempotent direct order', async () => {
    const api = {
      createOrder: vi.fn().mockResolvedValue(mockOrder),
      createPaymentCheckout: vi.fn().mockResolvedValue(mockPayment),
      confirmPayment: vi.fn().mockResolvedValue(mockPayment),
      getOrder: vi.fn().mockResolvedValue(mockOrder),
    };
    await runBuy(api as any, 'store_1', 'prod_1', 'quick-buy-test-0002', {
      lat: 25.61, lng: 85.13,
    });
    expect(api.createOrder).toHaveBeenCalledWith({
      storeId: 'store_1',
      items: [{ productId: 'prod_1', quantity: 1 }],
      deliveryLat: 25.61,
      deliveryLng: 85.13,
    }, { idempotencyKey: 'quick-buy-test-0002' });
  });

  it('retries createOrder on transient failure', async () => {
    const api = {
      createOrder: vi
        .fn()
        .mockRejectedValueOnce(new Error('ECONNREFUSED'))
        .mockResolvedValue({ id: 'order_1', status: 'CONFIRMED', totalPaisa: ORDER_TOTAL }),
      createPaymentCheckout: vi.fn().mockResolvedValue({ id: 'pay_1', amountPaisa: ORDER_TOTAL }),
      confirmPayment: vi.fn().mockResolvedValue({ id: 'pay_1' }),
      getOrder: vi.fn().mockResolvedValue({ id: 'order_1', status: 'CONFIRMED', totalPaisa: ORDER_TOTAL }),
    };
    const result = await runBuy(api as any, 'store_1', 'prod_1', 'quick-buy-test-0001');
    expect(result.id).toBe('order_1');
    expect(api.createOrder).toHaveBeenCalledTimes(2);
  });

  it('runBuy refuses to confirm when payment amount mismatches the order', async () => {
    const api = {
      createOrder: vi.fn().mockResolvedValue({ id: 'order_1', status: 'CONFIRMED', totalPaisa: ORDER_TOTAL }),
      createPaymentCheckout: vi.fn().mockResolvedValue({ id: 'pay_1', amountPaisa: 4300 }),
      confirmPayment: vi.fn(),
      getOrder: vi.fn(),
    };
    await expect(runBuy(api as any, 'store_1', 'prod_1', 'quick-buy-test-0001')).rejects.toThrow('Payment amount mismatch');
    expect(api.confirmPayment).not.toHaveBeenCalled();
  });
});

describe('payment integrity (server totals only)', () => {
  const baseApi = (order: unknown, payment: unknown) => ({
    checkoutCart: vi.fn().mockResolvedValue({ order }),
    createPaymentCheckout: vi.fn().mockResolvedValue(payment),
    confirmPayment: vi.fn().mockResolvedValue({ id: 'pay_1' }),
  });

  it('rejects a missing order total', async () => {
    await expect(
      runCheckoutCart(baseApi({ id: 'o' }, mockPayment) as any, { citySlug: 'gurgaon', quoteId: 'q' }),
    ).rejects.toThrow('invalid server order total');
  });

  it.each([
    ['NaN', NaN],
    ['fractional', 4500.5],
    ['negative', -4500],
    ['unsafe', Number.MAX_SAFE_INTEGER + 1],
  ])('rejects a %s order total', async (_name, total) => {
    await expect(
      runCheckoutCart(baseApi({ id: 'o1', totalPaisa: total }, mockPayment) as any, {
        citySlug: 'gurgaon',
        quoteId: 'q',
      }),
    ).rejects.toThrow('invalid server order total');
  });

  it.each([
    ['missing', undefined],
    ['negative', -1],
    ['fractional', 4500.5],
    ['unsafe', Number.MAX_SAFE_INTEGER + 1],
  ])('rejects a %s payment amount before opening the PSP', async (_name, amount) => {
    const api = {
      ...baseApi(mockOrder, { id: 'pay_1', amountPaisa: amount }),
      openRazorpay: vi.fn(),
    };
    await expect(
      runCheckoutCart(api as any, { citySlug: 'gurgaon', quoteId: 'q' } as any),
    ).rejects.toThrow(/Payment amount mismatch/);
    expect(api.openRazorpay).not.toHaveBeenCalled();
    expect(api.confirmPayment).not.toHaveBeenCalled();
  });

  it('refuses an order/payment cross-total mismatch before Razorpay or mock confirm', async () => {
    const api = {
      ...baseApi({ ...mockOrder, totalPaisa: 4500 }, { id: 'pay_1', amountPaisa: 4700 }),
      openRazorpay: vi.fn(),
    };
    await expect(
      runCheckoutCart(api as any, { citySlug: 'gurgaon', quoteId: 'q' } as any),
    ).rejects.toThrow('Payment amount mismatch');
    expect(api.openRazorpay).not.toHaveBeenCalled();
    expect(api.confirmPayment).not.toHaveBeenCalled();
  });
});
