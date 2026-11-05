import { describe, it, expect } from 'vitest';
import { assessRefund } from './refund-engine.js';
import { assertSupportRefundCaseAllowed } from './service.js';

describe('assertSupportRefundCaseAllowed', () => {
  const payment = { orderId: 'order-1', userId: 'buyer-1' };
  const linkedCase = {
    id: 'case-1',
    orderId: 'order-1',
    buyerId: 'buyer-1',
    riderId: null,
    intent: 'refund',
    status: 'OPEN',
  };

  it('accepts OPEN and RESOLVED refund cases linked to the exact payment order', () => {
    expect(() => assertSupportRefundCaseAllowed(payment, linkedCase)).not.toThrow();
    expect(() => assertSupportRefundCaseAllowed(payment, { ...linkedCase, status: 'RESOLVED' })).not.toThrow();
  });

  it('rejects a missing case', () => {
    expect(() => assertSupportRefundCaseAllowed(payment, null)).toThrow('Linked support case not found');
  });

  it('rejects non-refund intent', () => {
    expect(() => assertSupportRefundCaseAllowed(payment, { ...linkedCase, intent: 'other' })).toThrow(
      'Support refunds require a refund-intent case',
    );
  });

  it('rejects CLOSED and unknown case states', () => {
    expect(() => assertSupportRefundCaseAllowed(payment, { ...linkedCase, status: 'CLOSED' })).toThrow(
      'Support refund case must be OPEN or RESOLVED',
    );
    expect(() => assertSupportRefundCaseAllowed(payment, { ...linkedCase, status: 'PENDING' })).toThrow(
      'Support refund case must be OPEN or RESOLVED',
    );
  });

  it('rejects a case linked to another order or no order', () => {
    expect(() => assertSupportRefundCaseAllowed(payment, { ...linkedCase, orderId: 'order-2' })).toThrow(
      'Support case must be linked to the payment order',
    );
    expect(() => assertSupportRefundCaseAllowed(payment, { ...linkedCase, orderId: null })).toThrow(
      'Support case must be linked to the payment order',
    );
  });

  it('rejects cases owned by a different buyer', () => {
    expect(() => assertSupportRefundCaseAllowed(payment, { ...linkedCase, buyerId: 'buyer-2' })).toThrow(
      'Support refund case must belong to the payment buyer',
    );
  });

  it('rejects rider cases even when they reference the exact order', () => {
    expect(() => assertSupportRefundCaseAllowed(payment, {
      ...linkedCase,
      buyerId: null,
      riderId: 'rider-1',
    })).toThrow('Support refund case must belong to the payment buyer');
  });
});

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
    const ctx = { ...baseCtx, amountPaisa: 200000, reason: 'Ok', refundCount90d: 5, daysSinceLastRefund: 0 };
    const r = assessRefund(ctx);
    expect(r.verdict).toBe('AUTO_DENY');
    expect(r.score).toBeGreaterThan(60);
  });

  it('flags manual review for medium risk', () => {
    const ctx = { ...baseCtx, amountPaisa: 25000, refundCount90d: 1, isFirstOrder: true, reason: 'Ok-ish prod broken' };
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
