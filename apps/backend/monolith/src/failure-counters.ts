/**
 * Maps an application error onto a bounded operational counter.
 *
 * Only the error CODE is used — never an order id, a customer id, a payment
 * reference or any free text — so the label set stays small and free of
 * personal or financial data.
 */

export interface FailureCounter {
  name: string;
  labels: Record<string, string>;
}

/** Error codes that mean "a money movement failed and ops must look". */
const REFUND_FAILURES: Record<string, string> = {
  REFUND_FAILED: 'psp_rejected',
  REFUND_ESCALATED: 'stuck_pending',
};

export function operationalFailureCounter(err: unknown): FailureCounter | null {
  const code = (err as { details?: { code?: unknown } } | null)?.details?.code;
  if (typeof code !== 'string') return null;
  const reason = REFUND_FAILURES[code];
  if (reason) return { name: 'refund_failures_total', labels: { reason } };
  return null;
}
