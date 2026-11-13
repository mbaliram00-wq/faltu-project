import { describe, expect, it } from 'vitest';
import { actionImpact, shortTarget, type AdminActionKind } from './action-safety';

const KINDS: AdminActionKind[] = [
  'ADVANCE_DELIVERED',
  'CANCEL_ORDER',
  'SETTLE_ORDER',
  'COMPLETE_RETURN',
  'REFUND_PAYMENT',
  'REFUND_RETURN',
  'FLAG_KILL',
  'FLAG_DISABLE',
  'FLAG_ENABLE',
  'CITY_CONFIG',
  'PROMO_DISABLE',
  'PROMO_ENABLE',
  'AUTO_ASSIGN',
  'ASSIGN_RIDER',
  'RESTOCK_INVENTORY',
  'FLAG_UNKILL',
  'RESOLVE_SUPPORT_CASE',
  'CLOSE_SUPPORT_CASE',
  'REOPEN_SUPPORT_CASE',
  'REPLY_SUPPORT_CASE',
  'MODERATION_APPROVE',
  'MODERATION_REJECT',
  'MODERATION_ESCALATE',
];

describe('actionImpact', () => {
  it('covers every kind with a non-empty confirmation', () => {
    for (const kind of KINDS) {
      const a = actionImpact(kind, 'abc12345');
      expect(a.title.length).toBeGreaterThan(0);
      expect(a.message.length).toBeGreaterThan(0);
      expect(a.confirmLabel.length).toBeGreaterThan(0);
      expect(a.message).toContain('abc12345');
    }
  });

  it('marks irreversible and platform-wide actions as danger', () => {
    const danger: AdminActionKind[] = [
      'ADVANCE_DELIVERED',
      'CANCEL_ORDER',
      'SETTLE_ORDER',
      'COMPLETE_RETURN',
      'REFUND_PAYMENT',
      'REFUND_RETURN',
      'FLAG_KILL',
      'FLAG_DISABLE',
      'CITY_CONFIG',
    ];
    for (const kind of danger) {
      expect(actionImpact(kind, 'x').tone).toBe('danger');
    }
  });

  it('leaves recoverable actions as primary', () => {
    expect(actionImpact('FLAG_ENABLE', 'x').tone).toBe('primary');
    expect(actionImpact('PROMO_DISABLE', 'x').tone).toBe('primary');
    expect(actionImpact('PROMO_ENABLE', 'x').tone).toBe('primary');
    expect(actionImpact('AUTO_ASSIGN', 'x').tone).toBe('primary');
    expect(actionImpact('ASSIGN_RIDER', 'x').tone).toBe('primary');
    expect(actionImpact('RESTOCK_INVENTORY', 'x').tone).toBe('primary');
    expect(actionImpact('FLAG_UNKILL', 'x').tone).toBe('danger');
    expect(actionImpact('RESOLVE_SUPPORT_CASE', 'x').tone).toBe('primary');
    expect(actionImpact('CLOSE_SUPPORT_CASE', 'x').tone).toBe('primary');
    expect(actionImpact('REOPEN_SUPPORT_CASE', 'x').tone).toBe('primary');
    expect(actionImpact('REPLY_SUPPORT_CASE', 'x').tone).toBe('primary');
  });

  it('requires explicit confirmation for marketplace moderation decisions', () => {
    expect(actionImpact('MODERATION_APPROVE', 'r1').message).toMatch(/changed to ALLOW/i);
    expect(actionImpact('MODERATION_REJECT', 'r1').tone).toBe('danger');
    expect(actionImpact('MODERATION_ESCALATE', 'r1').message).toMatch(/ESCALATED/i);
  });

  it('warns that force-deliver skips real fulfilment', () => {
    expect(actionImpact('ADVANCE_DELIVERED', 'o1').message).toMatch(/skips real fulfilment/i);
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
