export type RefundVerdict = 'AUTO_APPROVE' | 'MANUAL_REVIEW' | 'AUTO_DENY';

export interface RefundContext {
  userId: string;
  orderId: string;
  amountPaisa: number;
  reason: string;
  daysSinceLastRefund: number;
  refundCount90d: number;
  orderCount90d: number;
  accountAgeDays: number;
  isFirstOrder: boolean;
}

export interface RefundAssessment {
  score: number;
  verdict: RefundVerdict;
  triggeredRules: string[];
}

interface Rule {
  name: string;
  weight: number;
  apply: (ctx: RefundContext) => boolean;
}

const rules: Rule[] = [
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

export function assessRefund(ctx: RefundContext): RefundAssessment {
  let score = 0;
  const triggered: string[] = [];

  for (const rule of rules) {
    if (rule.apply(ctx)) {
      score += rule.weight;
      triggered.push(rule.name);
    }
  }

  const verdict: RefundVerdict = score <= 20 ? 'AUTO_APPROVE' : score > 60 ? 'AUTO_DENY' : 'MANUAL_REVIEW';

  return { score, verdict, triggeredRules: triggered };
}
