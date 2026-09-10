import { describe, it, expect } from 'vitest';
import { errorSummary } from './error-summary.js';

describe('error summary', () => {
  it('returns role=alert + tabindex=-1 so the consumer can move focus here', () => {
    const s = errorSummary('There is a problem', [
      { fieldId: 'email', message: 'Enter an email address' },
      { fieldId: 'pin', message: 'Enter a 6-digit pincode' },
    ]);
    expect(s.role).toBe('alert');
    expect(s.tabindex).toBe(-1);
    expect(s.focusable).toBe(true);
  });

  it('statusText is singular for 1 error, plural otherwise', () => {
    const one = errorSummary('t', [{ fieldId: 'a', message: 'm' }]);
    const many = errorSummary('t', [
      { fieldId: 'a', message: 'm' },
      { fieldId: 'b', message: 'm' },
    ]);
    expect(one.statusText).toBe('1 error in this form');
    expect(many.statusText).toBe('2 errors in this form');
  });

  it('rejects empty items list', () => {
    expect(() => errorSummary('t', [])).toThrow();
  });

  it('rejects items with empty fieldId', () => {
    expect(() => errorSummary('t', [{ fieldId: '', message: 'm' }])).toThrow();
  });

  it('rejects more than 20 items', () => {
    const items = Array.from({ length: 21 }, (_, i) => ({ fieldId: `f${i}`, message: 'm' }));
    expect(() => errorSummary('t', items)).toThrow();
  });
});
