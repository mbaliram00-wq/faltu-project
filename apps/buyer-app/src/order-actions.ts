const CANCELLABLE = new Set([
  'CREATED',
  'PENDING_PAYMENT',
  'PAYMENT_CONFIRMED',
  'STORE_ACCEPTED',
  'PICKING',
  'PACKED',
]);

export function canCancelOrder(status: string): boolean {
  return CANCELLABLE.has(status);
}

export function canReturnOrder(status: string): boolean {
  return status === 'DELIVERED';
}

export const ADD_ITEMS_WINDOW_MS = 5 * 60 * 1000;

export function canAddItemsToOrder(
  order: { status: string },
  paymentConfirmedAt: string | null,
  now: number = Date.now(),
): boolean {
  if (order.status !== 'PAYMENT_CONFIRMED' && order.status !== 'STORE_ACCEPTED') return false;
  if (!paymentConfirmedAt) return true;
  return now - new Date(paymentConfirmedAt).getTime() < ADD_ITEMS_WINDOW_MS;
}
