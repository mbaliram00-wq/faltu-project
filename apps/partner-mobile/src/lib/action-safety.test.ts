import { describe, expect, it } from 'vitest';
import { actionImpact, shortTarget, type PartnerActionKind } from './action-safety';

const KINDS: PartnerActionKind[] = ['ACCEPT_ORDER', 'COMPLETE_RETURN', 'RESTOCK', 'RESTOCK_BULK'];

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

  it('states that acceptance notifies the customer', () => {
    expect(actionImpact('ACCEPT_ORDER', 'x').message).toMatch(/customer is notified/i);
  });

  it('marks completing a return destructive and irreversible', () => {
    const impact = actionImpact('COMPLETE_RETURN', 'x');
    expect(impact.tone).toBe('destructive');
    expect(impact.message).toMatch(/cannot be undone/i);
  });

  it('keeps restock important, not destructive', () => {
    const impact = actionImpact('RESTOCK', 'x');
    expect(impact.tone).toBe('important');
    expect(impact.message).toMatch(/safe to reverse/i);
  });

  it('warns that a bulk restock can partially fail', () => {
    const impact = actionImpact('RESTOCK_BULK', '2 selected');
    expect(impact.tone).toBe('important');
    expect(impact.message).toMatch(/some may succeed while others fail/i);
    expect(impact.confirmLabel).toBe('Restock all');
  });
});

describe('shortTarget', () => {
  it('truncates long ids only', () => {
    expect(shortTarget('9872248e-c0ba')).toBe('9872248e…');
    expect(shortTarget('abc')).toBe('abc');
  });
});
