import { createHmac, timingSafeEqual } from 'node:crypto';

export interface RazorpayConfig {
  keyId: string;
  keySecret: string;
  apiBase: string;
  webhookSecret: string;
}

/** Bound provider latency so authorization transactions do not hold connections indefinitely. */
export const RAZORPAY_REQUEST_TIMEOUT_MS = 15_000;

export interface RazorpayOrder {
  id: string;
  entity: 'order';
  amount: number;
  amount_paid: number;
  amount_due: number;
  currency: string;
  receipt: string;
  status: 'created' | 'attempted' | 'paid';
  attempts: number;
  notes: Record<string, string>;
  created_at: number;
}

export interface RazorpayPayment {
  id: string;
  entity: 'payment';
  amount: number;
  currency: string;
  status: 'captured' | 'authorized' | 'failed' | 'refunded';
  order_id: string;
  method: string;
  captured: boolean;
  created_at: number;
  email: string;
  contact: string;
  notes: Record<string, string>;
}

export interface RazorpayRefund {
  id: string;
  entity: 'refund';
  amount: number;
  currency: string;
  payment_id: string;
  status: 'processed' | 'pending' | 'failed';
  receipt?: string;
  notes?: Record<string, string>;
  created_at: number;
}

export interface RazorpayPayout {
  id: string;
  entity: 'payout';
  fund_account_id: string;
  amount: number;
  currency: string;
  status: 'created' | 'processed' | 'pending' | 'cancelled' | 'failed' | 'reversed';
  created_at: number;
}

async function fetchRazorpay<T>(
  config: RazorpayConfig,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const url = `${config.apiBase}${path}`;
  const auth = Buffer.from(`${config.keyId}:${config.keySecret}`).toString('base64');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), RAZORPAY_REQUEST_TIMEOUT_MS);
  const abortFromCaller = () => controller.abort(init.signal?.reason);
  if (init.signal?.aborted) abortFromCaller();
  else init.signal?.addEventListener('abort', abortFromCaller, { once: true });
  try {
    const res = await fetch(url, {
      ...init,
      // Always use the bounded controller so caller cancellation cannot bypass
      // the provider timeout. Caller abort is forwarded into this controller.
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Basic ${auth}`,
        ...init.headers,
      },
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: { description: 'Unknown error' } }));
      throw new Error(`Razorpay ${res.status}: ${err.error?.description ?? res.statusText}`);
    }
    // Await body parsing before leaving try/finally; otherwise the timeout
    // would be cleared at headers and a stalled response body could keep the
    // case-authorization transaction open indefinitely.
    return await res.json() as T;
  } catch (error) {
    if (controller.signal.aborted && !init.signal?.aborted) {
      throw new Error(`Razorpay request timed out after ${RAZORPAY_REQUEST_TIMEOUT_MS}ms`, { cause: error });
    }
    throw error;
  } finally {
    clearTimeout(timeout);
    init.signal?.removeEventListener('abort', abortFromCaller);
  }
}

export function createRazorpayProvider(config: RazorpayConfig) {
  return {
    keyId: config.keyId,
    async createOrder(
      amountPaisa: number,
      receipt: string,
      notes: Record<string, string> = {},
    ): Promise<RazorpayOrder> {
      return fetchRazorpay<RazorpayOrder>(config, '/orders', {
        method: 'POST',
        body: JSON.stringify({
          amount: amountPaisa,
          currency: 'INR',
          receipt,
          notes,
        }),
      });
    },

    async fetchOrder(orderId: string): Promise<RazorpayOrder> {
      return fetchRazorpay<RazorpayOrder>(config, `/orders/${orderId}`);
    },

    async fetchPayment(paymentId: string): Promise<RazorpayPayment> {
      return fetchRazorpay<RazorpayPayment>(config, `/payments/${paymentId}`);
    },

    async createRefund(
      paymentId: string,
      amountPaisa: number,
      notes: Record<string, string> = {},
      idempotencyKey?: string,
    ): Promise<RazorpayRefund> {
      const headers: Record<string, string> = {};
      if (idempotencyKey) headers['X-Refund-Idempotency'] = idempotencyKey;
      return fetchRazorpay<RazorpayRefund>(config, `/payments/${paymentId}/refund`, {
        method: 'POST',
        headers,
        // Keep the request body stable across retries. The internal key is
        // persisted in notes for webhook recovery; do not copy it into receipt
        // (Razorpay receipt has a separate length/uniqueness contract).
        body: JSON.stringify({
          amount: amountPaisa,
          notes,
        }),
      });
    },

    /** Payouts API (C1.6): transfer to a fund account, idempotent by reference_id. */
    async createPayout(params: {
      amount: number;
      currency: string;
      mode: string;
      purpose: string;
      fundAccountId: string;
      narration: string;
      idempotencyKey: string;
    }): Promise<RazorpayPayout> {
      return fetchRazorpay<RazorpayPayout>(config, '/payouts', {
        method: 'POST',
        body: JSON.stringify({
          fund_account_id: params.fundAccountId,
          amount: params.amount,
          currency: params.currency,
          mode: params.mode,
          purpose: params.purpose,
          narration: params.narration,
          reference_id: params.idempotencyKey,
        }),
      });
    },

    verifyWebhookSignature(rawBody: string, signature: string): boolean {
      if (!rawBody || !signature || !config.webhookSecret) return false;
      const expected = createHmac('sha256', config.webhookSecret).update(rawBody).digest('hex');
      try {
        const a = Buffer.from(expected, 'utf8');
        const b = Buffer.from(signature, 'utf8');
        return a.length === b.length && timingSafeEqual(a, b);
      } catch {
        return false;
      }
    },

    parseWebhookEvent(body: unknown): {
      event: string;
      payload: { payment?: { entity: RazorpayPayment }; refund?: { entity: RazorpayRefund }; order?: { entity: RazorpayOrder } };
    } | null {
      const b = body as {
        event?: string;
        payload?: { payment?: { entity: RazorpayPayment }; refund?: { entity: RazorpayRefund }; order?: { entity: RazorpayOrder } };
      };
      if (!b.event || !b.payload) return null;
      return { event: b.event, payload: b.payload };
    },
  };
}

export type RazorpayProvider = ReturnType<typeof createRazorpayProvider>;