import { describe, expect, it } from 'vitest';
import { actionImpact, shortTarget } from './action-safety';

describe('actionImpact', () => {
  it('marks money and irreversible actions as danger', () => {
    expect(actionImpact('CANCEL_ORDER', 'o1').tone).toBe('danger');
    expect(actionImpact('REFUND_PAYMENT', 'p1').tone).toBe('danger');
    expect(actionImpact('SETTLE_ORDER', 'o1').tone).toBe('danger');
  });

  it('marks refund audit repair as primary and non-money-moving', () => {
    const audit = actionImpact('RECORD_REFUND_AUDIT', 'pay-123');
    expect(audit.tone).toBe('primary');
    expect(audit.message).toContain('does not send another PSP request');
    expect(audit.message).toContain('pay-123');
  });

  it('marks case close as primary', () => {
    expect(actionImpact('CLOSE_CASE', 'c1').tone).toBe('primary');
  });

  it('includes the target in the message', () => {
    expect(actionImpact('REFUND_PAYMENT', 'pay-123').message).toContain('pay-123');
  });
});

describe('shortTarget', () => {
  it('truncates long ids', () => {
    expect(shortTarget('1234567890abcdef')).toBe('12345678…');
  });

  it('leaves short ids alone', () => {
    expect(shortTarget('abc')).toBe('abc');
  });
});


describe('refundOutcomeMessage', () => {
  it('distinguishes blocked, pending, failed, processed and unknown ledger outcomes', async () => {
    const { refundOutcomeMessage } = await import('./action-safety');
    expect(refundOutcomeMessage({ paymentStatus: 'REFUND_BLOCKED', ledgerStatus: null })).toMatch(/no provider request was sent/i);
    expect(refundOutcomeMessage({ paymentStatus: 'CONFIRMED', ledgerStatus: 'PENDING' })).toMatch(/pending provider confirmation/i);
    expect(refundOutcomeMessage({ paymentStatus: 'CONFIRMED', ledgerStatus: 'FAILED' })).toMatch(/provider refund failed/i);
    expect(refundOutcomeMessage({ paymentStatus: 'REFUNDED', ledgerStatus: 'PROCESSED' })).toBe('Refund processed.');
    expect(refundOutcomeMessage({ paymentStatus: 'CONFIRMED', ledgerStatus: null })).toMatch(/outcome unconfirmed/i);
    expect(refundOutcomeMessage(null)).toBeNull();
  });
});
