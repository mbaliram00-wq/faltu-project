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
    expect(result.order.id).toBe('order_1');
    expect(result.paymentPending).toBe(false);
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
    expect(result.order.id).toBe('order_1');
    expect(result.paymentPending).toBe(false);
    expect(api.createOrder).toHaveBeenCalledTimes(2);
  });

  it('routes real one-tap payments through native Razorpay without mock confirmation', async () => {
    const api = {
      createOrder: vi.fn().mockResolvedValue(mockOrder),
      createPaymentCheckout: vi.fn().mockResolvedValue({
        ...mockPayment,
        razorpay: { orderId: 'rz_order_1', keyId: 'rz_test' },
      }),
      confirmPayment: vi.fn(),
      openRazorpay: vi.fn().mockResolvedValue({
        razorpay_payment_id: 'rz_pay_1',
        razorpay_order_id: 'rz_order_1',
        razorpay_signature: 'signed-by-psp',
      }),
      getOrder: vi.fn().mockResolvedValue({ ...mockOrder, status: 'PENDING_PAYMENT' }),
    };
    const result = await runBuy(api as any, 'store_1', 'prod_1', 'quick-buy-razorpay-001', {
      lat: 25.61, lng: 85.13,
    });
    expect(api.openRazorpay).toHaveBeenCalledWith({
      key: 'rz_test', amount: ORDER_TOTAL, currency: 'INR', order_id: 'rz_order_1', name: 'Faltu',
    });
    expect(api.confirmPayment).not.toHaveBeenCalled();
    expect(result.paymentPending).toBe(true);
  });

  it('fails closed if real Razorpay is unavailable without calling mock confirm', async () => {
    const api = {
      createOrder: vi.fn().mockResolvedValue(mockOrder),
      createPaymentCheckout: vi.fn().mockResolvedValue({
        ...mockPayment,
        razorpay: { orderId: 'rz_order_1', keyId: 'rz_test' },
      }),
      confirmPayment: vi.fn(),
      getOrder: vi.fn(),
    };
    await expect(runBuy(api as any, 'store_1', 'prod_1', 'quick-buy-razorpay-002'))
      .rejects.toThrow('Razorpay checkout is unavailable');
    expect(api.confirmPayment).not.toHaveBeenCalled();
  });

  it('treats a lost status read after provider callback as unconfirmed, not paid', async () => {
    const api = {
      createOrder: vi.fn().mockResolvedValue(mockOrder),
      createPaymentCheckout: vi.fn().mockResolvedValue({
        ...mockPayment,
        razorpay: { orderId: 'rz_order_1', keyId: 'rz_test' },
      }),
      openRazorpay: vi.fn().mockResolvedValue({}),
      confirmPayment: vi.fn(),
      getOrder: vi.fn().mockRejectedValue(new Error('network offline')),
    };
    const result = await runBuy(api as any, 'store_1', 'prod_1', 'quick-buy-razorpay-003');
    expect(result.paymentPending).toBe(true);
    expect(result.order.id).toBe('order_1');
    expect(api.confirmPayment).not.toHaveBeenCalled();
  });

  it('does not reopen Razorpay for an existing pending payment on a replayed order', async () => {
    const api = {
      createOrder: vi.fn().mockResolvedValue(mockOrder),
      getPaymentByOrder: vi.fn().mockResolvedValue({ ...mockPayment, status: 'PENDING' }),
      createPaymentCheckout: vi.fn(),
      confirmPayment: vi.fn(),
      getOrder: vi.fn(),
      openRazorpay: vi.fn(),
    };
    const result = await runBuy(api as any, 'store_1', 'prod_1', 'quick-buy-replay-001');
    expect(result.paymentPending).toBe(true);
    expect(api.createPaymentCheckout).not.toHaveBeenCalled();
    expect(api.openRazorpay).not.toHaveBeenCalled();
    expect(api.confirmPayment).not.toHaveBeenCalled();
  });

  it('reconciles an already confirmed payment without a second charge', async () => {
    const api = {
      createOrder: vi.fn().mockResolvedValue(mockOrder),
      getPaymentByOrder: vi.fn().mockResolvedValue({ ...mockPayment, status: 'CONFIRMED' }),
      createPaymentCheckout: vi.fn(),
      confirmPayment: vi.fn(),
      getOrder: vi.fn().mockResolvedValue({ ...mockOrder, status: 'PAYMENT_CONFIRMED' }),
      openRazorpay: vi.fn(),
    };
    const result = await runBuy(api as any, 'store_1', 'prod_1', 'quick-buy-replay-002');
    expect(result.paymentPending).toBe(false);
    expect(result.order.status).toBe('PAYMENT_CONFIRMED');
    expect(api.createPaymentCheckout).not.toHaveBeenCalled();
    expect(api.confirmPayment).not.toHaveBeenCalled();
  });

  it('fails closed when existing payment status is unreadable', async () => {
    const api = {
      createOrder: vi.fn().mockResolvedValue(mockOrder),
      getPaymentByOrder: vi.fn().mockRejectedValue(new Error('Network offline')),
      createPaymentCheckout: vi.fn(),
      confirmPayment: vi.fn(),
      getOrder: vi.fn(),
    };
    await expect(runBuy(api as any, 'store_1', 'prod_1', 'quick-buy-replay-003'))
      .rejects.toThrow('Network offline');
    expect(api.createPaymentCheckout).not.toHaveBeenCalled();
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
