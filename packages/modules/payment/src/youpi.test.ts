import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createYoupiProvider, paisaToInr } from './youpi.js';

const gatewayReply = (body: unknown): Response => new Response(JSON.stringify(body), {
  status: 200,
  headers: { 'content-type': 'application/json' },
});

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
    const fetchMock = vi.fn().mockResolvedValue(gatewayReply({
        paymentId: 'external-session-1',
        orderId: 'internal-payment-1',
        amountPaise: '9000',
        currency: 'INR',
        checkoutUrl: 'http://127.0.0.1:7000/checkout/external-session-1',
      }));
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
      .mockResolvedValueOnce(gatewayReply({ ...base, amountPaise: '9001' }))
      .mockResolvedValueOnce(gatewayReply({ ...base, checkoutUrl: 'https://attacker.example/checkout' }));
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
    const mockFetch = vi.fn().mockResolvedValue(gatewayReply({
        paymentId: 'external-session-2',
        orderId: 'internal-payment-1',
        amount: '90.00',
        status: 'ACTIVE',
        checkoutUrl: 'http://127.0.0.1:7000/checkout/external-session-2',
      }));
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
      .mockResolvedValueOnce(gatewayReply({ ...base, amount: '90.01' }))
      .mockResolvedValueOnce(gatewayReply({ ...base, status: 'SUCCESS' }))
      .mockResolvedValueOnce(gatewayReply({ ...base, checkoutUrl: 'http://127.0.0.1:7000/admin' }))
      .mockResolvedValueOnce(gatewayReply({ ...base, checkoutUrl: 'http://127.0.0.1:7000/checkout/other-session' }));
    vi.stubGlobal('fetch', mockFetch);
    try {
      const input = { paymentId: 'internal-payment-1', orderId: 'order-1', amountPaisa: 9000 };
      await expect(gateway().createPayment(input)).rejects.toThrow('does not match');
      await expect(gateway().createPayment(input)).rejects.toThrow('does not match');
      await expect(gateway().createPayment(input)).rejects.toThrow('direct hosted checkout');
      await expect(gateway().createPayment(input)).rejects.toThrow('matching its payment ID');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('rejects non-scalar checkout amounts and statuses rather than coercing them', async () => {
    const base = {
      paymentId: 'external-session-1',
      orderId: 'internal-payment-1',
      amountPaise: '9000',
      currency: 'INR',
      status: 'ACTIVE',
      checkoutUrl: 'http://127.0.0.1:7000/checkout/external-session-1',
    };
    const mockFetch = vi.fn();
    vi.stubGlobal('fetch', mockFetch);
    try {
      const input = { paymentId: 'internal-payment-1', orderId: 'order-1', amountPaisa: 9000 };
      for (const change of [
        { amountPaise: ['9000'] },
        { amountPaise: [9000] },
        { amountPaise: null },
        { status: ['ACTIVE'] },
        { status: null },
        { currency: ['INR'] },
        { paymentId: 'a'.repeat(129), checkoutUrl: 'http://127.0.0.1:7000/checkout/' + 'a'.repeat(129) },
      ]) {
        mockFetch.mockResolvedValueOnce(gatewayReply({ ...base, ...change }));
        await expect(gateway().createPayment(input)).rejects.toThrow('does not match');
      }
      mockFetch.mockResolvedValueOnce(gatewayReply({ ...base, amountPaise: 9000 }));
      await expect(gateway().createPayment(input)).resolves.toMatchObject({ paymentId: base.paymentId });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('rejects oversized gateway HTTP JSON bodies and malformed response JSON before parsing checkout', async () => {
    const valid = {
      paymentId: 'external-session-1',
      orderId: 'internal-payment-1',
      amountPaise: '9000',
      currency: 'INR',
      checkoutUrl: 'http://127.0.0.1:7000/checkout/external-session-1',
    };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(gatewayReply({ ...valid, padding: 'x'.repeat(20_000) }))
      .mockResolvedValueOnce(new Response('{not valid JSON', { status: 200 }))
      .mockResolvedValueOnce(new Response('', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      const input = { paymentId: 'internal-payment-1', orderId: 'order-1', amountPaisa: 9000 };
      await expect(gateway().createPayment(input)).rejects.toThrow('response too large');
      await expect(gateway().createPayment(input)).rejects.toThrow('Invalid YouPI checkout JSON');
      await expect(gateway().createPayment(input)).rejects.toThrow('Invalid YouPI checkout JSON');
      expect(fetchMock).toHaveBeenCalledTimes(3);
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

  it('verifies timestamp-bound V2 HMAC and rejects header/body drift or downgrade', () => {
    const timestamp = String(Date.now());
    const deliveryId = '2ab36bf4-f24b-4e66-a4a2-555ce5930403';
    const event = {
      event: 'OBSERVED_SUCCESS',
      orderId: 'internal-payment-1',
      paymentId: 'external-session-1',
      amountPaise: 9000,
      currency: 'INR',
      method: 'UPI',
      deliveryId,
      timestamp: Number(timestamp),
    };
    const raw = JSON.stringify(event);
    const v1 = 'sha256=' + createHmac('sha256', 'sandbox-signed-secret').update(raw).digest('hex');
    const v2 = 'sha256=' + createHmac('sha256', 'sandbox-signed-secret')
      .update(timestamp + '.' + raw).digest('hex');
    const headers = { signatureV2: v2, timestamp, deliveryId, event: 'OBSERVED_SUCCESS' };
    expect(gateway().verifyWebhook(raw, v1, headers)).toMatchObject(event);
    expect(() => gateway().verifyWebhook(raw, v1, { ...headers, signatureV2: 'sha256=' + '0'.repeat(64) }))
      .toThrow('V2 webhook signature');
    expect(() => gateway().verifyWebhook(raw, v1, { timestamp, deliveryId, event: 'OBSERVED_SUCCESS' }))
      .toThrow('V2 webhook headers');
    expect(() => gateway().verifyWebhook(raw, v1, { ...headers, deliveryId: 'different' }))
      .toThrow('delivery ID header/body mismatch');
    expect(() => gateway().verifyWebhook(raw, v1, { ...headers, event: 'RECONCILED' }))
      .toThrow('event header/body mismatch');
    const lateTimestamp = String(Date.now() - 3 * 60 * 60 * 1000);
    const lateV2 = 'sha256=' + createHmac('sha256', 'sandbox-signed-secret')
      .update(lateTimestamp + '.' + raw).digest('hex');
    expect(() => gateway().verifyWebhook(raw, v1, {
      ...headers, timestamp: lateTimestamp, signatureV2: lateV2,
    })).toThrow('Expired YouPI webhook timestamp');
  });

  it('rejects non-canonical signed webhook timestamps without coercion', () => {
    const timestamp = Date.now();
    const deliveryId = 'timestamp-test-delivery';
    const base = {
      event: 'OBSERVED_SUCCESS',
      orderId: 'internal-payment-1',
      paymentId: 'external-session-1',
      amountPaise: 9000,
      currency: 'INR',
      deliveryId,
    };
    for (const value of [[timestamp], [String(timestamp)], ' ' + timestamp,
      timestamp + ' ', timestamp + '.0', timestamp + 'e0', null, true]) {
      const raw = JSON.stringify({ ...base, timestamp: value });
      const v1 = 'sha256=' + createHmac('sha256', 'sandbox-signed-secret')
        .update(raw).digest('hex');
      expect(() => gateway().verifyWebhook(raw, v1)).toThrow('Invalid YouPI webhook timestamp');
    }
    // A signed array must not become a valid V2 timestamp via String(array).
    const raw = JSON.stringify({ ...base, timestamp: [timestamp] });
    const v1 = 'sha256=' + createHmac('sha256', 'sandbox-signed-secret').update(raw).digest('hex');
    const v2 = 'sha256=' + createHmac('sha256', 'sandbox-signed-secret')
      .update(String(timestamp) + '.' + raw).digest('hex');
    expect(() => gateway().verifyWebhook(raw, v1, {
      signatureV2: v2, timestamp: String(timestamp), deliveryId,
    })).toThrow('Invalid YouPI webhook timestamp');

    for (const value of [timestamp, String(timestamp)]) {
      const valid = JSON.stringify({ ...base, timestamp: value });
      const signature = 'sha256=' + createHmac('sha256', 'sandbox-signed-secret')
        .update(valid).digest('hex');
      expect(gateway().verifyWebhook(valid, signature).timestamp).toBe(value);
    }
  });

  it('rejects non-integer and non-positive webhook paise', () => {
    for (const amountPaise of [0, -1, null, 10.5, true, '1e3', '']) {
      const raw = JSON.stringify({
        event: 'OBSERVED_SUCCESS', orderId: 'internal-payment-1',
        paymentId: 'external-session-1', amountPaise, currency: 'INR',
      });
      const v1 = 'sha256=' + createHmac('sha256', 'sandbox-signed-secret').update(raw).digest('hex');
      expect(() => gateway().verifyWebhook(raw, v1)).toThrow('webhook event fields');
    }
  });

  it('rejects malformed signed delivery IDs and oversized correlation fields', () => {
    const base = {
      event: 'OBSERVED_SUCCESS',
      orderId: 'local-payment-1',
      paymentId: 'gateway-session-1',
      amountPaise: 9000,
      currency: 'INR',
    };
    for (const override of [
      { deliveryId: 'bad/slash' },
      { deliveryId: '' },
      { deliveryId: 123 },
      { paymentId: 'p'.repeat(129) },
      { orderId: 'o'.repeat(129) },
    ]) {
      const raw = JSON.stringify({ ...base, ...override });
      const signature = 'sha256=' + createHmac('sha256', 'sandbox-signed-secret')
        .update(raw).digest('hex');
      expect(() => gateway().verifyWebhook(raw, signature)).toThrow('webhook event fields');
    }
  });

  it('rejects oversized signed notifications without parsing or changing payment state', () => {
    const raw = JSON.stringify({
      event: 'OBSERVED_SUCCESS',
      orderId: 'internal-payment-1',
      paymentId: 'external-session-1',
      amountPaise: 9000,
      currency: 'INR',
      note: 'x'.repeat(16_384),
    });
    const signature = 'sha256=' + createHmac('sha256', 'sandbox-signed-secret')
      .update(raw).digest('hex');
    expect(() => gateway().verifyWebhook(raw, signature)).toThrow('body too large');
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
