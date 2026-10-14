const rules = [
    // ponytail: static rules only — ML model layer when manual-review queue
    // > 100/day (monolith refund_verdicts_total counter, alert
    // HighManualReviewQueue in infra/prometheus.rules.yml).
    { name: 'first_order_refund', weight: 25, apply: (ctx) => ctx.isFirstOrder && ctx.amountPaisa > 20000 },
    { name: 'high_refund_rate', weight: 30, apply: (ctx) => ctx.refundCount90d > ctx.orderCount90d * 0.3 },
    { name: 'frequent_refunds', weight: 20, apply: (ctx) => ctx.refundCount90d >= 3 },
    { name: 'rapid_refund', weight: 25, apply: (ctx) => ctx.daysSinceLastRefund < 1 },
    { name: 'new_account', weight: 15, apply: (ctx) => ctx.accountAgeDays < 7 },
    { name: 'high_value_refund', weight: 20, apply: (ctx) => ctx.amountPaisa > 100000 },
    { name: 'reason_mismatch', weight: 20, apply: (ctx) => ctx.reason.length < 10 && ctx.amountPaisa > 50000 },
];
export function assessRefund(ctx) {
    let score = 0;
    const triggered = [];
    for (const rule of rules) {
        if (rule.apply(ctx)) {
            score += rule.weight;
            triggered.push(rule.name);
        }
    }
    const verdict = score <= 20 ? 'AUTO_APPROVE' : score > 60 ? 'AUTO_DENY' : 'MANUAL_REVIEW';
    return { score, verdict, triggeredRules: triggered };
}
//# sourceMappingURL=refund-engine.js.map