import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Experimental YouPI HTTP adapter. This is deliberately NOT an authority for
 * settlement: observer alerts, UTR claims and even CSV-imported RECONCILED
 * events must pass an independent Faltu bank reconciliation review.
 */
export interface YoupiConfig {
  apiBase: string;
  checkoutOrigin: string;
  merchantId: string;
  apiKey: string;
  webhookSecret: string;
  returnUrl: string;
  allowLoopbackHttp?: boolean;
}

export interface YoupiCheckout {
  paymentId: string;
  checkoutUrl: string;
}

export interface YoupiWebhookHeaders {
  signatureV2?: string;
  timestamp?: string;
  deliveryId?: string;
  event?: string;
}

export interface YoupiWebhookEvent {
  event: string;
  orderId: string;
  paymentId: string;
  amountPaise: string | number;
  currency: string;
  method?: string;
  settlementState?: string;
  deliveryId?: string;
  timestamp?: number | string;
}

export function paisaToInr(amountPaisa: number): string {
  if (!Number.isSafeInteger(amountPaisa) || amountPaisa <= 0 || amountPaisa > 2_147_483_647) {
    throw new Error('Invalid positive integer paisa amount');
  }
  return String(Math.floor(amountPaisa / 100)) + '.' + String(amountPaisa % 100).padStart(2, '0');
}

function validateUrl(value: string, allowLoopbackHttp: boolean): URL {
  const url = new URL(value);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    (url.protocol !== 'https:' && !(allowLoopbackHttp && url.protocol === 'http:' && loopback)) ||
    url.username || url.password || url.hash
  ) {
    throw new Error('YouPI URL must use HTTPS (or loopback HTTP in non-production)');
  }
  return url;
}

/**
 * Bound responses from an untrusted gateway before allocating JSON objects.
 * Payment creation returns only a small session envelope; any larger result
 * is a protocol error. Stream-reading avoids response.json() buffering
 * an attacker-controlled multi-megabyte body.
 */
async function readBoundedCheckoutJson(response: Response): Promise<unknown> {
  const limit = 16_384;
  const declaredLength = response.headers.get('content-length');
  if (declaredLength !== null && /^[0-9]+$/.test(declaredLength) && Number(declaredLength) > limit) {
    throw new Error('YouPI checkout response too large');
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Empty YouPI checkout response');
  const chunks: Buffer[] = [];
  let received = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > limit) {
        await reader.cancel();
        throw new Error('YouPI checkout response too large');
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } catch {
    throw new Error('Invalid YouPI checkout JSON');
  }
}

export function createYoupiProvider(config: YoupiConfig) {
  if (!config.merchantId || !config.apiKey || !config.webhookSecret) {
    throw new Error('YouPI merchant and webhook credentials are required');
  }
  const allowLocal = config.allowLoopbackHttp === true;
  const apiUrl = validateUrl(config.apiBase, allowLocal);
  const portalOrigin = validateUrl(config.checkoutOrigin, allowLocal).origin;
  validateUrl(config.returnUrl, allowLocal);
  if (apiUrl.pathname !== '/' || apiUrl.search || apiUrl.hash) {
    throw new Error('YouPI API base must be an origin, not an API path');
  }
  if (new URL(config.checkoutOrigin).origin !== new URL(config.checkoutOrigin).href.replace(/\/$/, '')) {
    throw new Error('YouPI checkout origin must not include a path');
  }

  return {
    async createPayment(input: { paymentId: string; orderId: string; amountPaisa: number }): Promise<YoupiCheckout> {
      const amount = paisaToInr(input.amountPaisa);
      const response = await fetch(new URL('/api/v1/payments', apiUrl).toString(), {
        method: 'POST',
        // Never follow gateway-controlled redirects while transmitting merchant keys.
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
          'X-Merchant-Id': config.merchantId,
          'X-Merchant-Key': config.apiKey,
          'Idempotency-Key': input.paymentId,
        },
        body: JSON.stringify({
          orderId: input.paymentId, // Stable, unique merchant correlation key (Faltu Payment.id).
          amount,
          currency: 'INR',
          returnUrl: config.returnUrl,
          metadata: { faltuPaymentId: input.paymentId, faltuOrderId: input.orderId },
        }),
        signal: AbortSignal.timeout(12_000),
      });
      if (!response.ok) {
        // Do not propagate response bodies: vendors sometimes echo private data.
        throw new Error('YouPI checkout failed with HTTP ' + response.status);
      }
      const body: unknown = await readBoundedCheckoutJson(response);
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Invalid YouPI checkout response');
      const data = body as Record<string, unknown>;
      if (
        typeof data['paymentId'] !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(data['paymentId']) ||
        data['orderId'] !== input.paymentId ||
        // YouPI's published REST guide returns "amount", while its OpenAPI
        // also documents "amountPaise". Require at least one and validate both
        // if present; do not coerce floats or round any payment amount.
        (data['amountPaise'] === undefined && data['amount'] === undefined) ||
        (data['amountPaise'] !== undefined && data['amountPaise'] !== String(input.amountPaisa) &&
          data['amountPaise'] !== input.amountPaisa) ||
        (data['amount'] !== undefined && data['amount'] !== amount) ||
        data['currency'] !== undefined && data['currency'] !== 'INR' ||
        (data['status'] !== undefined && (typeof data['status'] !== 'string' ||
          !['INITIATED', 'ACTIVE', 'QUEUED', 'PROCESSING'].includes(data['status']))) ||
        typeof data['checkoutUrl'] !== 'string'
      ) {
        throw new Error('YouPI checkout response does not match Faltu payment');
      }
      const url = validateUrl(data['checkoutUrl'], allowLocal);
      if (url.origin !== portalOrigin) throw new Error('YouPI checkout URL origin mismatch');
      if (!/^\/checkout\/[A-Za-z0-9_-]+\/?$/.test(url.pathname) || url.search ||
          url.pathname.replace(/^\/checkout\//, '').replace(/\/$/, '') !== data['paymentId']) {
        throw new Error('YouPI checkout URL must be a direct hosted checkout session matching its payment ID');
      }
      return { paymentId: data['paymentId'], checkoutUrl: url.toString() };
    },
    verifyWebhook(
      rawBody: string,
      signature: string | undefined,
      headers: YoupiWebhookHeaders = {},
    ): YoupiWebhookEvent {
      // Reject oversized callbacks before HMAC/JSON work. Provider event bodies
      // contain only identifiers and a few status fields, never large payloads.
      if (Buffer.byteLength(rawBody, 'utf8') > 16_384) {
        throw new Error('YouPI webhook body too large');
      }
      if (!rawBody || !signature || !/^sha256=[a-f0-9]{64}$/i.test(signature)) {
        throw new Error('Invalid YouPI webhook signature');
      }
      const expected = createHmac('sha256', config.webhookSecret).update(rawBody).digest();
      const supplied = Buffer.from(signature.slice(7), 'hex');
      if (supplied.length !== expected.length || !timingSafeEqual(expected, supplied)) {
        throw new Error('Invalid YouPI webhook signature');
      }
      // Upstream sends both a legacy HMAC(rawBody) and a timestamp-bound V2
      // HMAC(timestamp + '.' + rawBody). Verify both when V2 is supplied:
      // silently falling back to V1 after a malformed V2 is a downgrade.
      const hasV2Headers = headers.signatureV2 !== undefined ||
        headers.timestamp !== undefined || headers.deliveryId !== undefined;
      if (hasV2Headers) {
        if (!headers.signatureV2 || !headers.timestamp || !headers.deliveryId ||
            !/^sha256=[a-f0-9]{64}$/i.test(headers.signatureV2) ||
            !/^\d{13}$/.test(headers.timestamp)) {
          throw new Error('Invalid YouPI V2 webhook headers');
        }
        const deliveryTime = Number(headers.timestamp);
        // Upstream retries signed deliveries for up to one hour. Keep a
        // two-hour window to allow clock skew and retry backoff.
        if (!Number.isSafeInteger(deliveryTime) ||
            Math.abs(Date.now() - deliveryTime) > 2 * 60 * 60 * 1000) {
          throw new Error('Expired YouPI webhook timestamp');
        }
        const v2Expected = createHmac('sha256', config.webhookSecret)
          .update(headers.timestamp + '.' + rawBody).digest();
        const v2Supplied = Buffer.from(headers.signatureV2.slice(7), 'hex');
        if (v2Expected.length !== v2Supplied.length || !timingSafeEqual(v2Expected, v2Supplied)) {
          throw new Error('Invalid YouPI V2 webhook signature');
        }
      }
      const parsed: unknown = JSON.parse(rawBody);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Invalid YouPI webhook event');
      }
      const event = parsed as Record<string, unknown>;
      if (
        typeof event['event'] !== 'string' || !event['event'] || event['event'].length > 128 ||
        typeof event['paymentId'] !== 'string' || !event['paymentId'] || event['paymentId'].length > 128 ||
        typeof event['orderId'] !== 'string' || !event['orderId'] || event['orderId'].length > 128 ||
        (event['deliveryId'] !== undefined &&
          (typeof event['deliveryId'] !== 'string' ||
            !/^[A-Za-z0-9._:-]{1,128}$/.test(event['deliveryId']))) ||
        !((typeof event['amountPaise'] === 'number' && Number.isSafeInteger(event['amountPaise'])) ||
          (typeof event['amountPaise'] === 'string' && /^[1-9][0-9]*$/.test(event['amountPaise']) &&
            Number.isSafeInteger(Number(event['amountPaise'])))) ||
        Number(event['amountPaise']) <= 0 ||
        typeof event['currency'] !== 'string'
      ) {
        throw new Error('Invalid YouPI webhook event fields');
      }
      if (event['timestamp'] !== undefined) {
        const signedTimestamp = event['timestamp'];
        // Accept only canonical millisecond integers (numeric or decimal text).
        // Arrays and other coercible JSON values are not signed timestamp scalars.
        if (!((typeof signedTimestamp === 'number' && Number.isSafeInteger(signedTimestamp) &&
          /^\d{13}$/.test(String(signedTimestamp))) ||
          (typeof signedTimestamp === 'string' && /^\d{13}$/.test(signedTimestamp)))) {
          throw new Error('Invalid YouPI webhook timestamp');
        }
        const timestamp = Number(signedTimestamp);
        if (Math.abs(Date.now() - timestamp) > 2 * 60 * 60 * 1000) {
          throw new Error('Expired YouPI webhook timestamp');
        }
      }
      if (headers.timestamp && String(event['timestamp']) !== headers.timestamp) {
        throw new Error('YouPI webhook timestamp header/body mismatch');
      }
      if (headers.deliveryId && event['deliveryId'] !== headers.deliveryId) {
        throw new Error('YouPI webhook delivery ID header/body mismatch');
      }
      if (headers.event && event['event'] !== headers.event) {
        throw new Error('YouPI webhook event header/body mismatch');
      }
      return event as unknown as YoupiWebhookEvent;
    },
  };
}

export type YoupiProvider = ReturnType<typeof createYoupiProvider>;
