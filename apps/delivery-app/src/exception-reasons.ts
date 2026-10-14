/**
 * Structured failed-delivery reasons. Short picker — no long free-text entry.
 */
export interface FailedReason {
  code: string;
  label: string;
}

export const FAILED_DELIVERY_REASONS: readonly FailedReason[] = [
  { code: 'CUSTOMER_UNAVAILABLE', label: 'Customer unavailable' },
  { code: 'WRONG_ADDRESS', label: 'Wrong address' },
  { code: 'CUSTOMER_REFUSED', label: 'Customer refused' },
  { code: 'PAYMENT_ISSUE', label: 'Payment issue' },
  { code: 'OPERATIONAL_ISSUE', label: 'Operational issue' },
] as const;

export function failedReasonLabel(code: string): string {
  return FAILED_DELIVERY_REASONS.find((r) => r.code === code)?.label ?? 'Other';
}
