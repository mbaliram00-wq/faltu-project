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

/**
 * The order total is computed by the backend at cart checkout. The payment
 * amount is independently returned by the payment service. Never open/confirm
 * a payment if those server-side amounts disagree.
 */
function assertPaymentMatchesOrder(order: Order, payment: Payment): void {
  if (
    !Number.isSafeInteger(payment.amountPaisa) ||
    payment.amountPaisa < 0 ||
    payment.amountPaisa !== order.totalPaisa
  ) {
    throw new Error(
      `Payment amount mismatch for order ${order.id}: expected ${order.totalPaisa}, received ${payment.amountPaisa}; payment was not started`,
    );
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
  const { order } = await withRetry(() => api.checkoutCart(opts));

  assertServerOrderTotal(order);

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
    throw new Error(`Payment creation failed for order ${order.id}: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
  }

  if (signal?.aborted) throw new Error('Checkout cancelled');

  assertPaymentMatchesOrder(order, payment);

  const rz = (payment as { razorpay?: { orderId: string; keyId: string } }).razorpay;
  if (rz?.orderId && rz?.keyId) {
    // Real PSP: open native Razorpay checkout. The order is marked paid only by
    // the backend (webhook or verified signature) — never by this callback.
    if (!api.openRazorpay) {
      throw new Error('Razorpay checkout is unavailable in this build (native module missing)');
    }
    try {
      await api.openRazorpay({
        key: rz.keyId,
        amount: payment.amountPaisa,
        currency: 'INR',
        order_id: rz.orderId,
        name: 'Faltu',
      });
    } catch (e) {
      throw new Error(`Razorpay checkout failed: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
    }
    // Webhook confirms the order server-side; client does not call confirmPayment.
  } else {
    // Mock PSP (dev/test): client-side confirm is allowed.
    try {
      await api.confirmPayment(payment.id, `confirm_${order.id}`);
    } catch (e) {
      throw new Error(`Payment confirmation failed for order ${order.id}: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
    }
  }

  return { order };
}

/** A successful PSP checkout can still be waiting on the authoritative webhook. */
export interface QuickBuyResult {
  order: Order;
  paymentPending: boolean;
}

export async function runBuy(
  api: {
    createOrder: (
      input: { storeId: string; items: { productId: string; quantity: number }[]; deliveryLat?: number; deliveryLng?: number },
      opts: { idempotencyKey: string },
    ) => Promise<Order>;
    createPaymentCheckout: (orderId: string, opts: { idempotencyKey: string }) => Promise<Payment>;
    confirmPayment: (paymentId: string, gatewayTxId: string) => Promise<Payment>;
    getOrder: (orderId: string) => Promise<Order>;
    getPaymentByOrder?: (orderId: string) => Promise<Payment>;
    openRazorpay?: (opts: {
      key: string;
      amount: number;
      currency: string;
      order_id: string;
      name?: string;
    }) => Promise<{ razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }>;
  },
  storeId: string,
  productId: string,
  idempotencyKey: string,
  delivery?: { lat: number; lng: number },
): Promise<QuickBuyResult> {
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey)) {
    throw new Error('A durable purchase request key is required');
  }
  const order = await withRetry(() =>
    api.createOrder(
      {
        storeId,
        items: [{ productId, quantity: 1 }],
        ...(delivery ? { deliveryLat: delivery.lat, deliveryLng: delivery.lng } : {}),
      },
      { idempotencyKey },
    ),
  );
  assertServerOrderTotal(order);
  if (api.getPaymentByOrder) {
    // A retried order might already have a PSP attempt. Do not launch a new
    // payment flow until the existing payment has been reconciled.
    let existing: Payment | null = null;
    try {
      existing = await api.getPaymentByOrder(order.id);
    } catch (error) {
      if ((error as { status?: number } | null)?.status !== 404) throw error;
    }
    if (existing) {
      assertPaymentMatchesOrder(order, existing);
      if (existing.status === 'CONFIRMED') {
        const latest = await api.getOrder(order.id).catch(() => null);
        // Captured money is not proof that the order lifecycle advanced.
        return {
          order: latest ?? order,
          paymentPending: latest == null || ['CREATED', 'PENDING_PAYMENT'].includes(latest.status),
        };
      }
      if (existing.status === 'PENDING') {
        return { order, paymentPending: true };
      }
      // A failed or refunded attempt needs explicit recovery via Orders,
      // never automatic payment replay under a stale intent.
      throw new Error('A previous payment requires review. Check Orders before retrying.');
    }
  }
  const payment = await api.createPaymentCheckout(order.id, {
    idempotencyKey: `checkout_${order.id}`,
  });
  assertPaymentMatchesOrder(order, payment);

  const razorpay = (payment as { razorpay?: { orderId: string; keyId: string } }).razorpay;
  if (razorpay?.orderId && razorpay?.keyId) {
    // Live capture must be performed by Razorpay and verified by the server.
    // Never call mock confirmPayment for a real PSP checkout.
    if (!api.openRazorpay) {
      throw new Error('Razorpay checkout is unavailable in this build');
    }
    await api.openRazorpay({
      key: razorpay.keyId,
      amount: payment.amountPaisa,
      currency: 'INR',
      order_id: razorpay.orderId,
      name: 'Faltu',
    });
    // A client callback is not a payment confirmation. Polling/reconciliation
    // belongs to the order-status flow, not an optimistic success toast.
    const updated = await api.getOrder(order.id).catch(() => null);
    if (updated && ['CANCELLED', 'REFUNDED'].includes(updated.status)) {
      throw new Error('Order was cancelled or refunded. Check Orders before retrying.');
    }
    return {
      order: updated ?? order,
      paymentPending: updated == null || ['CREATED', 'PENDING_PAYMENT'].includes(updated.status),
    };
  }

  // Development-only mock PSP: the production monolith disables this path.
  await api.confirmPayment(payment.id, `confirm_${order.id}`);
  return { order: await api.getOrder(order.id), paymentPending: false };
}
