const CANCELLABLE_ORDER_STATUSES: ReadonlySet<string> = new Set([
  'CREATED',
  'PENDING_PAYMENT',
  'PAYMENT_CONFIRMED',
  'STORE_ACCEPTED',
  'PICKING',
  'PACKED',
]);

export type ManagerOrderActionKind = 'CANCEL_ORDER' | 'MARK_RETURNED';

export interface ManagerOrderActionImpact {
  title: string;
  message: string;
  confirmLabel: string;
}

/** Mirror manager-web's explicit backend-cancellable state allow-list. */
export function canCancelOrder(status: string): boolean {
  return CANCELLABLE_ORDER_STATUSES.has(status.trim().toUpperCase());
}

/** Human-readable impact copy for destructive facility actions. */
export function managerOrderActionImpact(
  kind: ManagerOrderActionKind,
  target: string,
): ManagerOrderActionImpact {
  switch (kind) {
    case 'CANCEL_ORDER':
      return {
        title: 'Cancel order?',
        message: `Order ${target} will be cancelled and its stock released. Check the payment status separately for the refund outcome.`,
        confirmLabel: 'Cancel order',
      };
    case 'MARK_RETURNED':
      return {
        title: 'Mark returned?',
        message: `Order ${target} will be marked RETURNED and its stock will be released. Use this only after a failed delivery is confirmed.`,
        confirmLabel: 'Mark returned',
      };
  }

  const exhaustiveCheck: never = kind;
  return exhaustiveCheck;
}
