import type { Order, Payment } from '@faltu/api-client';

export interface CheckoutOptions {
  citySlug?: string;
  /** Required short-lived server quote; backend rechecks pricing before order creation. */
  quoteId: string;
  deliveryNote?: string;
  /** Zomato parity — kitchen instructions passed through to the order. */
  cookingInstructions?: string;
  /** Zomato parity — "don't send cutlery". */
  noCutlery?: boolean;
  promoCode?: string;
  tipPaisa?: number;
  lat?: number;
  lng?: number;
  /** COD = pay at delivery; server confirms the order itself (no PSP capture). */
  paymentMethod?: 'PREPAID' | 'COD';
  /** Request deadline signal; abort stops dispatch/retry but does not cancel committed order. */
  signal?: AbortSignal;
}

const TRANSIENT_PATTERNS = [
  'network', 'timeout', 'fetch', 'econnrefused', 'enotfound',
  'etimedout', 'econnreset', 'socket', 'connect', 'refused', 'reset',
  'abort',
];

function isTransient(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return TRANSIENT_PATTERNS.some((p) => msg.toLowerCase().includes(p));
}

export class InvalidServerOrderTotalError extends Error {
  readonly orderId: string | null;
  constructor(orderId: string | null) {
    super('Checkout returned an invalid server order total. Refresh your cart and try again.');
    this.name = 'InvalidServerOrderTotalError';
    this.orderId = orderId;
  }
}

function assertServerOrderTotal(order: Order): void {
  // The checkout endpoint creates the order using server-side catalog, stock,
  // promotion and delivery-fee data. Treat that total as the sole payable
  // amount; never fall back to a client-computed cart estimate. Preserve the
  // known order identity so callers can reconcile instead of duplicating.
  if (!order?.id || !Number.isSafeInteger(order.totalPaisa) || order.totalPaisa < 0) {
    throw new InvalidServerOrderTotalError(order?.id ?? null);
  }
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 1, signal?: AbortSignal): Promise<T> {
  let last: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (signal?.aborted) throw new Error('Checkout aborted before dispatch.');
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (signal?.aborted) throw e;
      if (attempt === maxRetries || !isTransient(e)) throw e;
      await new Promise<void>((r) => {
        const finish = () => {
          clearTimeout(t);
          signal?.removeEventListener('abort', finish);
          r();
        };
        const t = setTimeout(finish, 2 ** attempt * 300);
        signal?.addEventListener('abort', finish, { once: true });
        if (signal?.aborted) finish();
      });
      if (signal?.aborted) throw new Error('Checkout aborted before dispatch.', { cause: e });
    }
  }
  throw last;
}

/**
 * A server-authorized prepaid order exists but the hosted session is unknown.
 * Do not create another order, and never label this as a successful payment.
 */
export class PendingOnlinePaymentError extends Error {
  constructor(readonly orderId: string, cause: unknown) {
    super('Order created, but the online payment page could not be started. Check this order before retrying payment.', { cause });
    this.name = 'PendingOnlinePaymentError';
  }
}

/** Only server-provided hosted HTTPS URLs may open. Local HTTP is test-only. */
export function validateYoupiCheckoutUrl(value: unknown, sandbox: boolean): string {
  if (typeof value !== 'string' || !value) throw new Error('YouPI hosted checkout URL is missing');
  const url = new URL(value);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.username || url.password || url.hash ||
    (url.protocol !== 'https:' && !(sandbox && local && url.protocol === 'http:'))) {
    throw new Error('Untrusted YouPI hosted checkout URL');
  }
  return url.toString();
}

export interface CartCheckoutOutcome {
  order: Order;
  /** This is a hosted *test* payment page, not evidence of a completed payment. */
  hostedCheckoutUrl?: string;
  paymentPending?: boolean;
}

// G1: never swallow PSP initiation failures or interpret gateway UI as bank settlement.
// G7: AbortController timeout applies to the order request, not external-browser payment.
export async function runCheckoutCart(
  api: {
    checkoutCart: (opts: CheckoutOptions) => Promise<{ order: Order }>;
    createPaymentCheckout: (orderId: string, opts: { idempotencyKey: string; provider?: string }) => Promise<Payment>;
    confirmPayment: (paymentId: string, gatewayTxId: string) => Promise<Payment>;
    /** Mobile release builds and production must NEVER start experimental YouPI. */
    onlineSandboxEnabled?: boolean;
  },
  opts: CheckoutOptions,
  signal: AbortSignal | undefined = opts.signal,
): Promise<CartCheckoutOutcome> {
  // Never let an omitted tender silently become prepaid. The server quote
  // binds the tender, and the buyer must choose an explicit payment method.
  if (opts.paymentMethod !== 'COD' && opts.paymentMethod !== 'PREPAID') {
    throw new Error('Choose an explicit payment method before checkout.');
  }
  const online = opts.paymentMethod === 'PREPAID';
  // Fail before reserving stock or inserting an order in release builds.
  if (online && !api.onlineSandboxEnabled) {
    throw new Error('Online payments are unavailable in this app. Choose Cash on Delivery.');
  }
  const { order } = await withRetry(() => api.checkoutCart({ ...opts, signal }), 1, signal);
  assertServerOrderTotal(order);
  // The server already inserted the order. A local abort cannot roll it back;
  // preserve its identity instead of allowing another checkout request.
  if (signal?.aborted && online) {
    throw new PendingOnlinePaymentError(order.id, new Error('Checkout cancelled after order creation'));
  }
  if (!online) return { order };

  try {
    // Backend only enables this provider with YOUPI_SANDBOX_ENABLED in a
    // non-production runtime. Its HTTP quote/checkout tender gate is authoritative.
    const payment = await api.createPaymentCheckout(order.id, {
      provider: 'youpi',
      idempotencyKey: `checkout_${order.id}`,
    });
    if (payment.orderId !== order.id || payment.amountPaisa !== order.totalPaisa ||
      !Number.isSafeInteger(payment.amountPaisa) || payment.amountPaisa <= 0 ||
      payment.provider !== 'youpi' || payment.status !== 'PENDING') {
      throw new Error('Online payment session does not match the pending server order');
    }
    const session = payment.youpi;
    if (!session || typeof session !== 'object' || Array.isArray(session)) {
      throw new Error('YouPI hosted checkout session is unavailable');
    }
    const hosted = session as { paymentId?: unknown; checkoutUrl?: unknown };
    if (typeof hosted.paymentId !== 'string' || !hosted.paymentId) {
      throw new Error('YouPI provider payment reference is missing');
    }
    // Missing DB session linkage is not enough to trust a client redirect.
    if (payment.youpiPaymentId !== hosted.paymentId) {
      throw new Error('YouPI provider session correlation mismatch');
    }
    return { order, hostedCheckoutUrl: validateYoupiCheckoutUrl(hosted.checkoutUrl, true) };
  } catch (cause) {
    // Order INSERT already succeeded. Preserve its ID and show tracking;
    // repeating checkout here can create another stock/payment obligation.
    throw new PendingOnlinePaymentError(order.id, cause);
  }
}

export async function runBuy(
  api: {
    createOrder: (
      input: { storeId: string; items: { productId: string; quantity: number }[] },
      opts: { idempotencyKey: string },
    ) => Promise<Order>;
    createPaymentCheckout: (orderId: string, opts: { idempotencyKey: string }) => Promise<Payment>;
    confirmPayment: (paymentId: string, gatewayTxId: string) => Promise<Payment>;
    getOrder: (orderId: string) => Promise<Order>;
  },
  storeId: string,
  productId: string,
): Promise<Order> {
  // Direct buy-now historically defaulted to PREPAID, created an order,
  // then simulated confirmation. Disable it before any order or stock mutation.
  // Use cart checkout with explicit COD instead.
  throw new Error('Direct prepaid purchase is unavailable. Add the item to your cart and choose Cash on Delivery.');
}
