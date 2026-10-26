/**
 * Operator copy for cancel and refund results.
 * Only echoes fields the cancel/refund responses actually carry
 * (order status, payment status, payment id, integer paisa).
 * Never claims a PSP submission — that field is not on the response.
 */
import { paisa, shortId } from './format';

type OutcomeKind = 'success' | 'error' | 'unknown';

const CANCELLED_ORDER = new Set(['CANCELLED', 'REFUNDED', 'SETTLED']);
const STATUS = /^[A-Z0-9_]{1,32}$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

export interface OperatorResult {
  outcome: OutcomeKind;
  message: string;
  reference: string | null;
}

function statusToken(value: unknown): string | null {
  return typeof value === 'string' && STATUS.test(value) ? value : null;
}

function refOf(id: unknown): string | null {
  if (typeof id !== 'string' || !ID.test(id)) return null;
  return shortId(id);
}

function amountOf(n: unknown): string {
  if (typeof n !== 'number' || !Number.isInteger(n)) return '';
  return ` ${paisa(n)}`;
}

function paymentBit(refund: { paymentId?: unknown; paymentStatus?: unknown; amountPaisa?: unknown; ledgerStatus?: unknown } | null | undefined): string {
  const ledger = statusToken(refund?.ledgerStatus);
  const status = statusToken(refund?.paymentStatus);
  const ref = refOf(refund?.paymentId);
  const who = ref ? `Payment ${ref}` : 'Payment';
  if (ledger === 'PROCESSED' || status === 'REFUNDED') return `${who} status REFUNDED${amountOf(refund?.amountPaisa)}.`;
  if (ledger === 'PENDING') return `${who} ledger status PENDING. Refund is not confirmed.`;
  if (ledger === 'FAILED') return `${who} ledger status FAILED. Refund did not succeed.`;
  if (status === 'PENDING') return `${who} status PENDING. Refund is not confirmed.`;
  if (status === 'FAILED') return `${who} status FAILED. Refund did not succeed.`;
  if (status === 'CONFIRMED') return `${who} status CONFIRMED. Refund is not confirmed.`;
  return 'Refund status was not returned. It is not confirmed.';
}

function refundOutcome(payStatus: string | null, ledgerStatus: string | null): OutcomeKind {
  if (ledgerStatus === 'PROCESSED' || payStatus === 'REFUNDED') return 'success';
  if (ledgerStatus === 'FAILED' || payStatus === 'FAILED') return 'error';
  return 'unknown';
}

/** Map POST /orders/:id/cancel. refund null means the server did not confirm a refund. */
export function describeCancel(order: {
  status?: unknown;
  refund?: { paymentId?: unknown; paymentStatus?: unknown; amountPaisa?: unknown; ledgerStatus?: unknown } | null;
}): OperatorResult {
  const orderStatus = statusToken(order.status);
  const cancelled = orderStatus !== null && CANCELLED_ORDER.has(orderStatus);
  const payStatus = statusToken(order.refund?.paymentStatus);
  const ledgerStatus = statusToken(order.refund?.ledgerStatus);
  const check = 'Open the payment before retrying.';
  if (!cancelled) {
    const saw = orderStatus ? `Server returned ${orderStatus}.` : 'Cancel response did not include a confirmed order status.';
    return {
      outcome: 'unknown',
      message: `${saw} Cancellation is not confirmed. Refund is not confirmed. ${check}`,
      reference: refOf(order.refund?.paymentId),
    };
  }
  const outcome = refundOutcome(payStatus, ledgerStatus);
  const tail = outcome === 'success' ? '' : ` ${check}`;
  return {
    outcome,
    message: `Order cancelled (${orderStatus}). ${paymentBit(order.refund)}${tail}`,
    reference: refOf(order.refund?.paymentId),
  };
}

/** Map POST /payments/:id/refund. Status is the payment row, not a provider receipt. */
export function describeRefund(payment: {
  id?: unknown;
  status?: unknown;
  amountPaisa?: number;
}): OperatorResult {
  const status = statusToken(payment.status);
  const ref = refOf(payment.id);
  const who = ref ? `Payment ${ref}` : 'Payment';
  const check = 'Open the payment before retrying.';
  if (status === 'REFUNDED') {
    return {
      outcome: 'success',
      message: `${who} status REFUNDED${amountOf(payment.amountPaisa)}. This is the payment row, not a provider receipt.`,
      reference: ref,
    };
  }
  if (status === 'PENDING') {
    return { outcome: 'unknown', message: `${who} status PENDING. Refund is not confirmed. ${check}`, reference: ref };
  }
  if (status === 'FAILED') {
    return { outcome: 'error', message: `${who} status FAILED. Refund did not succeed. ${check}`, reference: ref };
  }
  if (status) {
    return { outcome: 'unknown', message: `${who} status ${status}. Refund is not confirmed. ${check}`, reference: ref };
  }
  return { outcome: 'unknown', message: `Refund status was not returned. It is not confirmed. ${check}`, reference: ref };
}

export function unknownMutationMessage(): string {
  return 'Request timed out. Outcome is unknown. The request was not sent again. Check the order and payment before retrying.';
}

export function isTransportUnknown(e: unknown): boolean {
  const m = (e instanceof Error ? e.message : String(e)).toLowerCase();
  return /timeout|timed out|abort|network request failed|failed to fetch|socket/.test(m);
}

/** Thrown cancel/refund: never a success, and a timeout is not sent again. */
export function failureOutcome(e: unknown): { outcome: 'error' | 'unknown'; message: string } {
  if (isTransportUnknown(e)) return { outcome: 'unknown', message: unknownMutationMessage() };
  const raw = e instanceof Error ? e.message : String(e);
  const message = raw.replace(/[\u0000-\u001f]/g, ' ').slice(0, 240).trim();
  return { outcome: 'error', message: message || 'Request failed.' };
}

/** Second tap while a mutation is in flight must not start another request. */
export function claimInFlight(flag: { current: boolean }): boolean {
  if (flag.current) return false;
  flag.current = true;
  return true;
}
