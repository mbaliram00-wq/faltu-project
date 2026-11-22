import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createYoupiProvider, paisaToInr } from './youpi.js';

const gateway = () => createYoupiProvider({
  apiBase: 'http://127.0.0.1:6100',
  checkoutOrigin: 'http://127.0.0.1:7000',
  merchantId: 'merchant-test',
  apiKey: 'sandbox-key-only',
  webhookSecret: 'sandbox-signed-secret',
  returnUrl: 'http://localhost:5173/orders',
  allowLoopbackHttp: true,
});

describe('YouPI experimental adapter', () => {
  it('converts exact integer paisa without floating-point money', () => {
    expect(paisaToInr(1)).toBe('0.01');
    expect(paisaToInr(9000)).toBe('90.00');
    expect(paisaToInr(2147483647)).toBe('21474836.47');
    expect(() => paisaToInr(0)).toThrow();
    expect(() => paisaToInr(0.5)).toThrow();
  });

  it('creates a server-authoritative, idempotent checkout session', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        paymentId: 'external-session-1',
        orderId: 'internal-payment-1',
        amountPaise: '9000',
        currency: 'INR',
        checkoutUrl: 'http://127.0.0.1:7000/checkout/external-session-1',
      }),
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const result = await gateway().createPayment({
        paymentId: 'internal-payment-1',
        orderId: 'faltu-order-1',
        amountPaisa: 9000,
      });
      expect(result.paymentId).toBe('external-session-1');
      expect(result.checkoutUrl).toBe('http://127.0.0.1:7000/checkout/external-session-1');
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe('http://127.0.0.1:6100/api/v1/payments');
      const headers = options.headers as Record<string, string>;
      expect(headers['Idempotency-Key']).toBe('internal-payment-1');
      expect(options.redirect).toBe('error');
      expect(headers['X-Merchant-Key']).toBe('sandbox-key-only');
      const body = JSON.parse(options.body as string);
      expect(body).toMatchObject({
        orderId: 'internal-payment-1',
        amount: '90.00',
        currency: 'INR',
        metadata: { faltuPaymentId: 'internal-payment-1', faltuOrderId: 'faltu-order-1' },
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('rejects mismatched amounts and unexpected hosted checkout origins', async () => {
    const base = {
      paymentId: 'external-session-1',
      orderId: 'internal-payment-1',
      amountPaise: '9000',
      currency: 'INR',
      checkoutUrl: 'http://127.0.0.1:7000/checkout/external-session-1',
    };
    const mockFetch = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ...base, amountPaise: '9001' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ...base, checkoutUrl: 'https://attacker.example/checkout' }) });
    vi.stubGlobal('fetch', mockFetch);
    try {
      const input = { paymentId: 'internal-payment-1', orderId: 'faltu-order-1', amountPaisa: 9000 };
      await expect(gateway().createPayment(input)).rejects.toThrow('does not match');
      await expect(gateway().createPayment(input)).rejects.toThrow('origin mismatch');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('accepts the documented REST response variant with only exact INR amount', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        paymentId: 'external-session-2',
        orderId: 'internal-payment-1',
        amount: '90.00',
        status: 'ACTIVE',
        checkoutUrl: 'http://127.0.0.1:7000/checkout/external-session-2',
      }),
    });
    vi.stubGlobal('fetch', mockFetch);
    try {
      await expect(gateway().createPayment({
        paymentId: 'internal-payment-1', orderId: 'order-1', amountPaisa: 9000,
      })).resolves.toMatchObject({ paymentId: 'external-session-2' });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('rejects contradictory representations, non-payable sessions and checkout path injection', async () => {
    const base = {
      paymentId: 'external-session-1',
      orderId: 'internal-payment-1',
      amountPaise: '9000',
      amount: '90.00',
      currency: 'INR',
      status: 'ACTIVE',
      checkoutUrl: 'http://127.0.0.1:7000/checkout/external-session-1',
    };
    const mockFetch = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ...base, amount: '90.01' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ...base, status: 'SUCCESS' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ...base, checkoutUrl: 'http://127.0.0.1:7000/admin' }) });
    vi.stubGlobal('fetch', mockFetch);
    try {
      const input = { paymentId: 'internal-payment-1', orderId: 'order-1', amountPaisa: 9000 };
      await expect(gateway().createPayment(input)).rejects.toThrow('does not match');
      await expect(gateway().createPayment(input)).rejects.toThrow('does not match');
      await expect(gateway().createPayment(input)).rejects.toThrow('direct hosted checkout');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('authenticates exact raw bytes and rejects forged, tampered and expired callbacks', () => {
    const event = {
      event: 'OBSERVED_SUCCESS',
      orderId: 'internal-payment-1',
      paymentId: 'external-session-1',
      amountPaise: 9000,
      currency: 'INR',
      method: 'UPI',
      timestamp: Date.now(),
    };
    const raw = JSON.stringify(event);
    const signature = 'sha256=' + createHmac('sha256', 'sandbox-signed-secret').update(raw).digest('hex');
    expect(gateway().verifyWebhook(raw, signature).event).toBe('OBSERVED_SUCCESS');
    expect(() => gateway().verifyWebhook(raw.replace('9000', '9001'), signature)).toThrow('signature');
    expect(() => gateway().verifyWebhook(raw, 'sha256=' + 'a'.repeat(64))).toThrow('signature');
    const expired = JSON.stringify({ ...event, timestamp: Date.now() - 3 * 60 * 60 * 1000 });
    const signedExpired = 'sha256=' + createHmac('sha256', 'sandbox-signed-secret').update(expired).digest('hex');
    expect(() => gateway().verifyWebhook(expired, signedExpired)).toThrow('Expired');
  });

  it('refuses insecure non-loopback gateway URLs', () => {
    expect(() => createYoupiProvider({
      apiBase: 'http://example.com',
      checkoutOrigin: 'http://example.com',
      merchantId: 'm',
      apiKey: 'k',
      webhookSecret: 's',
      returnUrl: 'http://example.com',
      allowLoopbackHttp: true,
    })).toThrow('HTTPS');
  });
});
