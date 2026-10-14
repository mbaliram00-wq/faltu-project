export const FAILED_DELIVERY_REASONS = [
    { code: 'CUSTOMER_UNAVAILABLE', label: 'Customer unavailable' },
    { code: 'WRONG_ADDRESS', label: 'Wrong address' },
    { code: 'CUSTOMER_REFUSED', label: 'Customer refused' },
    { code: 'PAYMENT_ISSUE', label: 'Payment issue' },
    { code: 'OPERATIONAL_ISSUE', label: 'Operational issue' },
];
export function failedReasonLabel(code) {
    return FAILED_DELIVERY_REASONS.find((r) => r.code === code)?.label ?? 'Other';
}
//# sourceMappingURL=exception-reasons.js.map