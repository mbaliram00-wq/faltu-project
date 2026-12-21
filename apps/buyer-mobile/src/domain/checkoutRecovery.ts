import { OPEN_ORDER_STATUSES } from '@faltu/utils/ops';
import { TERMINAL_ORDER_STATUSES } from '../utils/orderTrackingRiderCard';
import { ApiError } from '@faltu/api-client';
import type { CheckoutOptions } from './checkout';

export interface CheckoutIntent {
  quoteId: string;
  options: CheckoutOptions;
  createdAt: number;
  protectedOptions?: boolean;
}

export function readCheckoutIntent(raw: string): CheckoutIntent | null {
  try {
    const value = JSON.parse(raw) as Partial<CheckoutIntent> | null;
    if (!value || typeof value.quoteId !== 'string' || !value.quoteId.trim() ||
        typeof value.createdAt !== 'number' || !Number.isFinite(value.createdAt) ||
        value.options?.quoteId !== value.quoteId ||
        (value.options.paymentMethod !== 'COD' && value.options.paymentMethod !== 'PREPAID')) return null;
    return value as CheckoutIntent;
  } catch {
    return null;
  }
}

export function recentIntent(intent: CheckoutIntent): boolean {
  const age = Date.now() - intent.createdAt;
  return age >= 0 && age <= 5 * 60 * 1000;
}

// Never clear a recovery pointer solely because an HTTP response was 4xx.
// Coordination and ownership failures can be 409s too.
const REJECTIONS = new Set([
  'CHECKOUT_QUOTE_EXPIRED', 'CHECKOUT_QUOTE_CHANGED', 'CART_INSUFFICIENT_STOCK',
  'STORE_NOT_ACCEPTING', 'STORE_CLOSED', 'NOT_SERVICEABLE', 'PRODUCT_NOT_AVAILABLE', 'ADDON_NOT_AVAILABLE', 'PIN_REQUIRED',
  'PROMO_INVALID', 'PROMO_MIN_SUBTOTAL', 'OUT_OF_RANGE', 'CITY_NOT_FOUND',
]);

export function rejectedCheckout(error: unknown): boolean {
  if (!(error instanceof ApiError) || ![400, 409, 422].includes(error.status)) return false;
  const code = (error.details as { code?: unknown } | null)?.code ?? error.code;
  return typeof code === 'string' && REJECTIONS.has(code);
}

// Clear a pointer only for recognized fulfilment or tracking responses.
// Other statuses keep their pointer for a later review in Orders.
export function confirmedStatus(order: { id: string; status: string }, expectedId: string): boolean {
  return !!expectedId && order?.id === expectedId &&
    (order.status === 'CREATED' || order.status === 'PENDING_PAYMENT' ||
      OPEN_ORDER_STATUSES.some((status) => status === order.status) || TERMINAL_ORDER_STATUSES.has(order.status));
}

// A replay can return a previously committed order with HTTP 200, even when
// it has since been cancelled. Use the same tracking path as the 409 replay
// before reporting success or starting a hosted payment.
export function checkForTerminalOrder(order: { id: string; status: string }): void {
  if (TERMINAL_ORDER_STATUSES.has(order?.status)) {
    throw new ApiError(409, 'CONFLICT', 'Check the existing order in Orders.', {
      code: 'CHECKOUT_ALREADY_PLACED', orderId: order.id,
    });
  }
}

export function pendingCheckoutError(): ApiError {
  return new ApiError(409, 'CHECKOUT_IN_FLIGHT', 'Check Orders before retrying this checkout.');
}

/** Stop waiting even when the native transport ignores AbortSignal. */
export function withinCheckoutDeadline<T>(request: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(Object.assign(new Error('Checkout timed out. Check Orders before retrying.'), {
      name: 'TimeoutError',
    }));
    signal.addEventListener('abort', stop, { once: true });
    if (signal.aborted) stop();
    request.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}
