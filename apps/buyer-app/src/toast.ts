/**
 * Toast / ephemeral notification view-model.
 * For *mount* updates (empty/error states), the screen view-models return
 * `statusText`. For *events* ("Item added to cart", "Coupon applied"),
 * consumers fire a toast. The toast model is short-lived and urgent:
 * `aria-live=assertive` so screen readers interrupt.
 */

export type ToastKind = 'success' | 'info' | 'warning' | 'error';

export interface Toast {
  id: string;
  kind: ToastKind;
  title: string;
  body: string;
  /** ms; consumer auto-dismisses after this. 0 = sticky. */
  durationMs: number;
  /** Stable live-region copy (urgency = assertive). */
  statusText: string;
  /** ARIA role for the toast container. `alert` for errors/warnings so screen
   *  readers interrupt immediately. `status` for success/info (polite). */
  role: 'alert' | 'status';
}

const DEFAULT_DURATION: Record<ToastKind, number> = {
  success: 2000,
  info: 3000,
  warning: 4000,
  error: 5000,
};

export function toast(kind: ToastKind, title: string, opts: { body?: string; durationMs?: number } = {}): Toast {
  return {
    id: `t_${crypto.randomUUID()}`,
    kind,
    title,
    body: opts.body ?? '',
    durationMs: opts.durationMs ?? DEFAULT_DURATION[kind],
    statusText: kind === 'error' ? `Error: ${title}` : title,
    role: kind === 'error' || kind === 'warning' ? 'alert' : 'status',
  };
}

/** Validate a toast list (e.g. cap at 3 visible at once). */
export function isToastListValid(toasts: readonly Toast[]): boolean {
  if (toasts.length > 3) return false;
  for (const t of toasts) {
    if (t.durationMs < 0) return false;
  }
  return true;
}
