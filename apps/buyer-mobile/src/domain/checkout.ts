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

function assertServerOrderTotal(order: Order): void {
  // The checkout endpoint creates the order using server-side catalog, stock,
  // promotion and delivery-fee data. Treat that total as the sole payable
  // amount; never fall back to a client-computed cart estimate.
  if (!order?.id || !Number.isSafeInteger(order.totalPaisa) || order.totalPaisa < 0) {
    throw new Error('Checkout returned an invalid server order total. Refresh your cart and try again.');
  }
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 1): Promise<T> {
  let last: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (attempt === maxRetries || !isTransient(e)) throw e;
      await new Promise<void>((r) => setTimeout(r, 2 ** attempt * 300));
    }
  }
  throw last;
}

// G1: Payment failures must NOT be silently swallowed.
// G7: AbortController with 30s timeout on checkout.
export async function runCheckoutCart(
  api: {
    checkoutCart: (opts: CheckoutOptions) => Promise<{ order: Order }>;
    createPaymentCheckout: (orderId: string, opts: { idempotencyKey: string }) => Promise<Payment>;
    confirmPayment: (paymentId: string, gatewayTxId: string) => Promise<Payment>;
    /** Optional native Razorpay checkout. Present only in dev/prod native builds. */
    openRazorpay?: (opts: {
      key: string;
      amount: number;
      currency: string;
      order_id: string;
      name?: string;
    }) => Promise<{ razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }>;
  },
  opts: CheckoutOptions,
  signal?: AbortSignal,
): Promise<{ order: Order }> {
  if (opts.paymentMethod !== 'COD') {
    throw new Error('Online payments are unavailable in this app. Choose Cash on Delivery.');
  }
  const { order } = await withRetry(() => api.checkoutCart(opts));

  assertServerOrderTotal(order);

  // Abort check between steps.
  if (signal?.aborted) throw new Error('Checkout cancelled');

  // Mobile has no bank-verified online PSP. A COD order is advanced by the
  // server's COD tender path; it is NOT an online payment confirmation.
  return { order };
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
