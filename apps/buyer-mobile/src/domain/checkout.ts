import type { Order, Payment } from '@faltu/api-client';

export interface CheckoutOptions {
  citySlug: string;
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
  },
  opts: CheckoutOptions,
  signal?: AbortSignal,
): Promise<{ order: Order }> {
  const { order } = await withRetry(() => api.checkoutCart(opts));

  // Abort check between steps
  if (signal?.aborted) throw new Error('Checkout cancelled');

  // COD: order is PAYMENT_CONFIRMED server-side at creation — no PSP capture.
  if (opts.paymentMethod === 'COD') return { order };

  // G1: If payment creation fails, throw — do NOT swallow
  let payment: Payment;
  try {
    payment = await api.createPaymentCheckout(order.id, {
      idempotencyKey: `checkout_${order.id}`,
    });
  } catch (e) {
    // Payment creation failed — order exists but payment doesn't.
    // Throw so caller can surface the error. Order may need manual resolution.
    throw new Error(`Payment creation failed for order ${order.id}: ${e instanceof Error ? e.message : String(e)}`);
  }

  if (signal?.aborted) throw new Error('Checkout cancelled');

  // G1: If confirmation fails, throw — do NOT swallow
  try {
    await api.confirmPayment(payment.id, `confirm_${order.id}`);
  } catch (e) {
    // Payment exists but confirmation failed. The webhook will eventually confirm it.
    // Still throw so caller shows appropriate state.
    throw new Error(`Payment confirmation failed for order ${order.id}: ${e instanceof Error ? e.message : String(e)}`);
  }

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
  const order = await withRetry(() =>
    api.createOrder(
      { storeId, items: [{ productId, quantity: 1 }] },
      { idempotencyKey: `order_${storeId}_${productId}:1` },
    ),
  );
  const payment = await api.createPaymentCheckout(order.id, {
    idempotencyKey: `checkout_${order.id}`,
  });
  await api.confirmPayment(payment.id, `confirm_${order.id}`);
  return api.getOrder(order.id);
}
