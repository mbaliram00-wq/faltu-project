import { describe, expect, it } from 'vitest';
import { actionImpact, needsConfirmation, shortTarget, type AdminActionKind } from './action-safety';

const KINDS: AdminActionKind[] = [
  'ADVANCE_DELIVERED',
  'CANCEL_ORDER',
  'SETTLE_ORDER',
  'COMPLETE_RETURN',
  'REFUND_PAYMENT',
  'REFUND_RETURN',
  'REJECT_RETURN',
  'FLAG_KILL',
  'FLAG_DISABLE',
  'FLAG_ENABLE',
  'CITY_CONFIG',
  'PROMO_DISABLE',
  'PROMO_ENABLE',
  'ASSIGN_RIDER',
  'AUTO_ASSIGN',
  'RESTOCK',
];

describe('actionImpact', () => {
  it('describes every kind with a title, message and confirm label', () => {
    for (const kind of KINDS) {
      const impact = actionImpact(kind, 'abc12345');
      expect(impact.title.length, kind).toBeGreaterThan(0);
      expect(impact.message.length, kind).toBeGreaterThan(0);
      expect(impact.confirmLabel.length, kind).toBeGreaterThan(0);
    }
  });

  it('names the specific target for every targeted action', () => {
    for (const kind of KINDS.filter((k) => k !== 'AUTO_ASSIGN')) {
      expect(actionImpact(kind, 'abc12345').message, kind).toContain('abc12345');
    }
  });

  it('marks money-moving and force actions irreversible', () => {
    for (const kind of ['REFUND_PAYMENT', 'REFUND_RETURN', 'CANCEL_ORDER', 'ADVANCE_DELIVERED', 'FLAG_KILL'] as AdminActionKind[]) {
      const impact = actionImpact(kind, 'x');
      expect(impact.tone, kind).toBe('destructive');
      expect(impact.irreversible, kind).toBe(true);
    }
  });

  it('keeps dispatch assignment and restock at important, not destructive', () => {
    expect(actionImpact('ASSIGN_RIDER', 'x').tone).toBe('important');
    expect(actionImpact('AUTO_ASSIGN', 'x').tone).toBe('important');
    expect(actionImpact('RESTOCK', 'x').tone).toBe('important');
  });

  it('states that restock is facility-scoped', () => {
    expect(actionImpact('RESTOCK', 'x').message).toMatch(/one facility only/i);
  });

  it('states that auto-assign leaves assigned orders untouched', () => {
    expect(actionImpact('AUTO_ASSIGN', 'x').message).toMatch(/untouched/i);
  });
});

describe('needsConfirmation', () => {
  it('never interrupts safe actions', () => {
    expect(needsConfirmation('safe')).toBe(false);
  });

  it('requires confirmation for important and destructive actions', () => {
    expect(needsConfirmation('important')).toBe(true);
    expect(needsConfirmation('destructive')).toBe(true);
  });
});

describe('shortTarget', () => {
  it('truncates long ids only', () => {
    expect(shortTarget('9872248e-c0ba')).toBe('9872248e…');
    expect(shortTarget('abc')).toBe('abc');
  });
});
