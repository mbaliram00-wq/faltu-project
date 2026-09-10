/**
 * AppError → user copy + severity. Maps the `AppError` envelope (see
 * docs/ERROR_HANDLING.md) to a UI-ready title/body/cta so every screen renders
 * failures consistently. The consumer wraps `statusText` in
 * `role="status" aria-atomic="true"` and renders the severity as an icon
 * variant (no emoji — see WAIBadge for the SVG convention).
 */

export type ErrorSeverity = 'info' | 'warning' | 'error';

export interface AppErrorView {
  severity: ErrorSeverity;
  title: string;
  body: string;
  cta: string;
  statusText: string;
}

interface AppErrorLike {
  code: string;
  message?: string;
  retryable?: boolean;
}

const COPY: Record<string, { severity: ErrorSeverity; title: string; cta: string }> = {
  NETWORK_OFFLINE: { severity: 'error', title: "You're offline", cta: 'Retry' },
  RATE_LIMITED: { severity: 'warning', title: 'Too many requests', cta: 'Wait' },
  UNAUTHORIZED: { severity: 'warning', title: 'Sign in required', cta: 'Sign in' },
  PAYMENT_DECLINED: { severity: 'error', title: 'Payment declined', cta: 'Try another method' },
  PAYMENT_TIMEOUT: { severity: 'warning', title: 'Payment timed out', cta: 'Retry payment' },
  INVENTORY_OUT_OF_STOCK: { severity: 'info', title: 'Some items are out of stock', cta: 'Edit cart' },
  STORE_CLOSED: { severity: 'warning', title: 'Store is closed', cta: 'Pick another store' },
  ADDRESS_INVALID: { severity: 'warning', title: 'Address is incomplete', cta: 'Edit address' },
  INTERNAL: { severity: 'error', title: 'Something went wrong', cta: 'Retry' },
};

export function appErrorView(err: AppErrorLike): AppErrorView {
  const c = COPY[err.code] ?? COPY.INTERNAL!;
  const body = err.message ?? c.title;
  return {
    severity: c.severity,
    title: c.title,
    body,
    cta: err.retryable === false ? 'Go back' : c.cta,
    statusText: `${c.severity}: ${c.title}`,
  };
}
