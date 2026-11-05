import { describe, it, expect, vi, afterEach } from 'vitest';
import { createHmac } from 'node:crypto';
import {
  createRazorpayProvider,
  RAZORPAY_REQUEST_TIMEOUT_MS,
  type RazorpayConfig,
} from './razorpay.js';

const testConfig: RazorpayConfig = {
  keyId: 'rzp_test_key',
  keySecret: 'test_secret',
  apiBase: 'https://api.razorpay.com/v1',
  webhookSecret: 'test_webhook_secret',
};

describe('Razorpay provider', () => {
  it('exports all required functions', () => {
    const provider = createRazorpayProvider(testConfig);
    expect(provider).toHaveProperty('createOrder');
    expect(provider).toHaveProperty('fetchOrder');
    expect(provider).toHaveProperty('fetchPayment');
    expect(provider).toHaveProperty('createRefund');
    expect(provider).toHaveProperty('createPayout');
    expect(provider).toHaveProperty('verifyWebhookSignature');
    expect(provider).toHaveProperty('parseWebhookEvent');
    expect(typeof provider.createOrder).toBe('function');
    expect(typeof provider.fetchOrder).toBe('function');
    expect(typeof provider.fetchPayment).toBe('function');
    expect(typeof provider.createRefund).toBe('function');
    expect(typeof provider.createPayout).toBe('function');
    expect(typeof provider.verifyWebhookSignature).toBe('function');
    expect(typeof provider.parseWebhookEvent).toBe('function');
  });

  it('verifyWebhookSignature returns false for invalid signature', () => {
    const provider = createRazorpayProvider(testConfig);
    const body = '{"event":"payment.captured"}';
    expect(provider.verifyWebhookSignature(body, 'invalid_sig')).toBe(false);
    expect(provider.verifyWebhookSignature(body, '')).toBe(false);
    expect(provider.verifyWebhookSignature('', 'sig')).toBe(false);
  });

  it('parseWebhookEvent parses valid Razorpay webhook', () => {
    const provider = createRazorpayProvider(testConfig);
    const body = {
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_test',
            amount: 10000,
            currency: 'INR',
            status: 'captured',
            order_id: 'order_test',
            method: 'upi',
            captured: true,
            created_at: 1234567890,
            email: 'test@test.com',
            contact: '9999999999',
            notes: {},
          },
        },
      },
    };
    const parsed = provider.parseWebhookEvent(body);
    expect(parsed).not.toBeNull();
    expect(parsed?.event).toBe('payment.captured');
    expect(parsed?.payload.payment?.entity.id).toBe('pay_test');
  });

  it('parseWebhookEvent returns null for invalid payload', () => {
    const provider = createRazorpayProvider(testConfig);
    expect(provider.parseWebhookEvent({})).toBeNull();
    expect(provider.parseWebhookEvent({ event: 'test' })).toBeNull();
    expect(provider.parseWebhookEvent({ payload: {} })).toBeNull();
  });

  it('verifyWebhookSignature accepts a valid HMAC', () => {
    const provider = createRazorpayProvider(testConfig);
    const body = '{"event":"payment.captured","payload":{}}';
    const sig = createHmac('sha256', 'test_webhook_secret').update(body).digest('hex');
    expect(provider.verifyWebhookSignature(body, sig)).toBe(true);
    expect(provider.verifyWebhookSignature(body, sig.slice(0, -2) + 'ff')).toBe(false);
  });
});

describe('Razorpay provider HTTP', () => {
  const fetchMock = vi.fn();

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  function stubFetchOk(body: unknown) {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => body,
    });
    vi.stubGlobal('fetch', fetchMock);
  }

  it('createOrder POSTs paisa amount with basic auth', async () => {
    stubFetchOk({ id: 'order_test', status: 'created', amount: 10000 });
    const provider = createRazorpayProvider(testConfig);
    const order = await provider.createOrder(10_000, 'rcpt-1');
    expect(order.id).toBe('order_test');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.razorpay.com/v1/orders');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toMatchObject({ amount: 10_000, currency: 'INR', receipt: 'rcpt-1' });
    const auth = (init.headers as Record<string, string>)['Authorization'];
    expect(auth).toContain('Basic');
  });

  it('uses Razorpay refund idempotency header and stable webhook notes without a receipt', async () => {
    const refundKey = 'refund_11111111-1111-4111-8111-111111111111';
    const notes = { orderId: 'order-1', faltuRefundIdempotencyKey: refundKey };
    stubFetchOk({ id: 'refund_test', status: 'pending', payment_id: 'pay_1' });
    const provider = createRazorpayProvider(testConfig);
    await provider.createRefund('pay_1', 5000, notes, refundKey);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>)['X-Refund-Idempotency']).toBe(refundKey);
    expect((init.headers as Record<string, string>)['Idempotency-Key']).toBeUndefined();
    expect(JSON.parse(String(init.body))).toEqual({
      amount: 5000,
      notes,
    });
    expect(JSON.parse(String(init.body))).not.toHaveProperty('receipt');
  });;

  it('createPayout POSTs to /payouts with fund account + reference id (C1.6)', async () => {
    stubFetchOk({ id: 'payout_1', status: 'processed', fund_account_id: 'fa_1', amount: 12_750, currency: 'INR' });
    const provider = createRazorpayProvider(testConfig);
    const payout = await provider.createPayout({
      amount: 12_750,
      currency: 'INR',
      mode: 'IMPS',
      purpose: 'payout',
      fundAccountId: 'fa_1',
      narration: 'Weekly payout s1',
      idempotencyKey: 'k1',
    });
    expect(payout.id).toBe('payout_1');
    expect(payout.status).toBe('processed');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.razorpay.com/v1/payouts');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toMatchObject({
      fund_account_id: 'fa_1',
      amount: 12_750,
      currency: 'INR',
      mode: 'IMPS',
      purpose: 'payout',
      narration: 'Weekly payout s1',
      reference_id: 'k1',
    });
  });

  it('aborts provider requests after the configured timeout', async () => {
    vi.useFakeTimers();
    try {
      fetchMock.mockImplementation((_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          const signal = init.signal as AbortSignal;
          signal.addEventListener('abort', () => reject(new Error('aborted')));
        }),
      );
      vi.stubGlobal('fetch', fetchMock);
      const provider = createRazorpayProvider(testConfig);
      const pending = provider.fetchPayment('pay_timeout');
      // Attach the rejection expectation before the abort fires: inside
      // advanceTimersByTimeAsync the abort listener rejects the chain, and
      // vitest reports the rejection as unhandled if no handler exists yet.
      const assertion = expect(pending).rejects.toThrow(
        `Razorpay request timed out after ${RAZORPAY_REQUEST_TIMEOUT_MS}ms`,
      );

      await vi.advanceTimersByTimeAsync(RAZORPAY_REQUEST_TIMEOUT_MS);

      await assertion;
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect((fetchMock.mock.calls[0]?.[1] as RequestInit).signal).toBeInstanceOf(AbortSignal);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the timeout active while reading a stalled response body', async () => {
    vi.useFakeTimers();
    try {
      fetchMock.mockImplementation((_url: string, init: RequestInit) => ({
        ok: true,
        status: 200,
        statusText: 'OK',
        json: () => new Promise((_resolve, reject) => {
          const signal = init.signal as AbortSignal;
          signal.addEventListener('abort', () => reject(new Error('body aborted')));
        }),
      }));
      vi.stubGlobal('fetch', fetchMock);
      const provider = createRazorpayProvider(testConfig);
      const pending = provider.fetchPayment('pay_body_timeout');
      const assertion = expect(pending).rejects.toThrow(
        `Razorpay request timed out after ${RAZORPAY_REQUEST_TIMEOUT_MS}ms`,
      );

      await vi.advanceTimersByTimeAsync(RAZORPAY_REQUEST_TIMEOUT_MS);

      await assertion;
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('throws a descriptive error on PSP failure', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 400,
      statusText: 'Bad Request',
      json: async () => ({ error: { description: 'bad fund account' } }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const provider = createRazorpayProvider(testConfig);
    await expect(provider.fetchPayment('pay_x')).rejects.toThrow('bad fund account');
  });
});