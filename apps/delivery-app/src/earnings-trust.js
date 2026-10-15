/** Map the payout API summary to the reconciliation shape. */
export function toSettlementSummary(p) {
    return {
        netPaisa: p.currentWeek.netPaisa,
        grossPaisa: p.currentWeek.grossPaisa,
        deliveryCount: p.currentWeek.orderCount,
        pendingPayoutPaisa: p.pendingPayouts,
        lastSettledAt: p.lastSettledWeek?.week ?? null,
    };
}
function parseTime(iso) {
    if (!iso)
        return null;
    const t = Date.parse(iso);
    return Number.isFinite(t) ? t : null;
}
/**
 * Determine what the earnings screen may truthfully display.
 *
 * - Settled money only ever comes from the settlement service.
 * - Completed history with a zeroed settlement is `PENDING_SETTLEMENT`:
 *   counts are real, money is not available yet — never show ₹0 as "earned".
 * - Settlement present is `SETTLED` (pending portion is carried separately).
 */
export function classifyEarnings(summary, history) {
    if (!summary)
        return { kind: 'UNAVAILABLE', reason: 'Earnings service unavailable' };
    const completed = history.filter((h) => h.status === 'DELIVERED');
    const settledCount = summary.deliveryCount;
    const unsettledCount = Math.max(0, completed.length - settledCount);
    const hasSettledMoney = summary.netPaisa > 0 || settledCount > 0 || summary.lastSettledAt != null;
    if (!hasSettledMoney) {
        if (completed.length > 0) {
            return { kind: 'PENDING_SETTLEMENT', summary, unsettledCount: completed.length };
        }
        return { kind: 'NO_DATA' };
    }
    if (unsettledCount > 0) {
        return { kind: 'PENDING_SETTLEMENT', summary, unsettledCount };
    }
    return { kind: 'SETTLED', summary };
}
/**
 * Count completed deliveries in a day/week window (local time) for the
 * home/earnings "deliveries" tiles. Counts only — no money involved.
 */
export function countCompletedInWindow(history, nowMs, windowMs, status = 'DELIVERED') {
    const start = nowMs - windowMs;
    return history.filter((h) => {
        if (h.status !== status)
            return false;
        const t = parseTime(h.deliveredAt) ?? parseTime(h.createdAt);
        return t != null && t >= start && t <= nowMs;
    }).length;
}
/**
 * Honest label for a history row's money: it is the order value, exposed
 * only so riders can identify an order. Returns null when absent.
 */
export function orderValueLabel(row) {
    if (typeof row.totalPaisa !== 'number' || row.totalPaisa <= 0)
        return null;
    return null; // callers must not render order value as pay; kept for future explicit "order value" chip
}
/** Reconciliation sanity: settlement count must never exceed completed history. */
export function reconciliationErrors(summary, history) {
    const errs = [];
    if (!summary)
        return errs;
    const completed = history.filter((h) => h.status === 'DELIVERED').length;
    if (summary.deliveryCount > completed && completed > 0) {
        errs.push(`settlement deliveryCount ${summary.deliveryCount} exceeds completed history ${completed}`);
    }
    if (summary.netPaisa < 0)
        errs.push('negative net payout');
    if (summary.pendingPayoutPaisa < 0)
        errs.push('negative pending payout');
    if (summary.netPaisa > 0 && summary.grossPaisa > 0 && summary.netPaisa > summary.grossPaisa) {
        errs.push('net exceeds gross');
    }
    return errs;
}
//# sourceMappingURL=earnings-trust.js.map