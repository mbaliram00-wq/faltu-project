import { describe, it, expect } from 'vitest';
import { assessRefund } from './refund-engine.js';
describe('assessRefund', () => {
    const baseCtx = {
        userId: 'user_1',
        orderId: 'ord_1',
        amountPaisa: 5000,
        reason: 'Damaged item',
        daysSinceLastRefund: 999,
        refundCount90d: 0,
        orderCount90d: 5,
        accountAgeDays: 365,
        isFirstOrder: false,
    };
    it('auto-approves low-risk refund (score <= 20)', () => {
        const r = assessRefund(baseCtx);
        expect(r.verdict).toBe('AUTO_APPROVE');
        expect(r.score).toBe(0);
        expect(r.triggeredRules).toEqual([]);
    });
    it('triggers first_order_refund rule', () => {
        const r = assessRefund({ ...baseCtx, isFirstOrder: true, amountPaisa: 25000 });
        expect(r.triggeredRules).toContain('first_order_refund');
        expect(r.score).toBe(25);
    });
    it('auto-denies high-risk refund (score > 60)', () => {
        const ctx = {
            ...baseCtx,
            amountPaisa: 200000,
            reason: 'Ok',
            refundCount90d: 5,
            daysSinceLastRefund: 0,
        };
        const r = assessRefund(ctx);
        expect(r.verdict).toBe('AUTO_DENY');
        expect(r.score).toBeGreaterThan(60);
        expect(r.triggeredRules).toContain('high_value_refund');
        expect(r.triggeredRules).toContain('reason_mismatch');
        expect(r.triggeredRules).toContain('frequent_refunds');
        expect(r.triggeredRules).toContain('rapid_refund');
    });
    it('flags manual review for medium risk', () => {
        const ctx = {
            ...baseCtx,
            amountPaisa: 25000,
            refundCount90d: 1,
            isFirstOrder: true,
            reason: 'Ok-ish prod broken',
        };
        const r = assessRefund(ctx);
        expect(r.verdict).toBe('MANUAL_REVIEW');
        expect(r.score).toBeGreaterThan(20);
        expect(r.score).toBeLessThanOrEqual(60);
    });
    it('triggers high_refund_rate when refund rate > 30%', () => {
        const ctx = { ...baseCtx, refundCount90d: 5, orderCount90d: 10 };
        const r = assessRefund(ctx);
        expect(r.triggeredRules).toContain('high_refund_rate');
    });
    it('triggers new_account for accounts under 7 days', () => {
        const ctx = { ...baseCtx, accountAgeDays: 3 };
        const r = assessRefund(ctx);
        expect(r.triggeredRules).toContain('new_account');
    });
});
//# sourceMappingURL=refund-engine.test.js.map