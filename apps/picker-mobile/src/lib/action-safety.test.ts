import { describe, expect, it } from 'vitest';
import { actionImpact, shortTarget, type PickerActionKind } from './action-safety';

const KINDS: PickerActionKind[] = [
  'START_PICK',
  'PACK_ORDER',
  'PACK_WITH_SHORTFALL',
  'APPLY_SUBSTITUTE',
  'RESTOCK',
];

describe('actionImpact', () => {
  it('describes every kind with a title, message and confirm label', () => {
    for (const kind of KINDS) {
      const impact = actionImpact(kind, 'abc12345');
      expect(impact.title.length, kind).toBeGreaterThan(0);
      expect(impact.message.length, kind).toBeGreaterThan(0);
      expect(impact.confirmLabel.length, kind).toBeGreaterThan(0);
      expect(impact.message, kind).toContain('abc12345');
    }
  });

  it('marks packing with a shortfall as destructive and names the consequence', () => {
    const impact = actionImpact('PACK_WITH_SHORTFALL', 'x');
    expect(impact.tone).toBe('destructive');
    expect(impact.message).toMatch(/will not receive them/i);
  });

  it('keeps routine picking actions important, not destructive', () => {
    for (const kind of ['START_PICK', 'PACK_ORDER', 'APPLY_SUBSTITUTE', 'RESTOCK'] as PickerActionKind[]) {
      expect(actionImpact(kind, 'x').tone, kind).toBe('important');
    }
  });

  it('states that a substitution changes the order total', () => {
    expect(actionImpact('APPLY_SUBSTITUTE', 'x').message).toMatch(/total changes immediately/i);
  });
});

describe('shortTarget', () => {
  it('truncates long ids only', () => {
    expect(shortTarget('9872248e-c0ba')).toBe('9872248e…');
    expect(shortTarget('abc')).toBe('abc');
  });
});
