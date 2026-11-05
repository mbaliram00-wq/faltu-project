import { describe, expect, it } from 'vitest';
import { actionImpact, shortTarget, type SupportActionKind } from './action-safety';

const KINDS: SupportActionKind[] = [
  'FORCE_DELIVERED',
  'CANCEL_ORDER',
  'CANCEL_REFUND',
  'COMPLETE_RETURN',
  'SETTLE_ORDER',
  'REFUND_PAYMENT',
  'RECORD_REFUND_AUDIT',
  'RETURN_APPROVE',
  'RETURN_REJECT',
];

describe('actionImpact', () => {
  it('covers every kind with a non-empty confirmation naming the target', () => {
    for (const kind of KINDS) {
      const a = actionImpact(kind, 'abc12345');
      expect(a.title.length).toBeGreaterThan(0);
      expect(a.message.length).toBeGreaterThan(0);
      expect(a.confirmLabel.length).toBeGreaterThan(0);
      expect(a.message).toContain('abc12345');
    }
  });

  it('marks money-moving and irreversible actions as danger', () => {
    const danger: SupportActionKind[] = [
      'FORCE_DELIVERED',
      'CANCEL_ORDER',
      'CANCEL_REFUND',
      'COMPLETE_RETURN',
      'SETTLE_ORDER',
      'REFUND_PAYMENT',
      'RETURN_APPROVE',
    ];
    for (const kind of danger) expect(actionImpact(kind, 'x').tone).toBe('danger');
  });

  it('keeps refund audit repair primary and distinct from a PSP refund', () => {
    const audit = actionImpact('RECORD_REFUND_AUDIT', 'pay-123');
    expect(audit.tone).toBe('primary');
    expect(audit.message).toContain('does not send another PSP request');
    expect(audit.message).toContain('pay-123');
  });

  it('leaves rejection as primary (no money moves)', () => {
    expect(actionImpact('RETURN_REJECT', 'x').tone).toBe('primary');
  });

  it('warns cancel+refund runs two irreversible steps', () => {
    expect(actionImpact('CANCEL_REFUND', 'o1').message).toMatch(/irreversible/i);
  });

  it('flags refunds as real money movement', () => {
    expect(actionImpact('REFUND_PAYMENT', 'p1').message).toMatch(/real money/i);
  });
});

describe('shortTarget', () => {
  it('shortens long ids and leaves short ones', () => {
    expect(shortTarget('abcdefghij')).toBe('abcdefgh…');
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
