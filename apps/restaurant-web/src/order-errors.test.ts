import { describe, expect, it } from 'vitest';
import { isStaleOrderVersion } from './order-errors.js';

describe('isStaleOrderVersion', () => {
  it('recognizes the structured top-level error code', () => {
    expect(isStaleOrderVersion({ code: 'STALE_ORDER_VERSION' })).toBe(true);
  });

  it('recognizes the structured details error code', () => {
    expect(isStaleOrderVersion({ details: { code: 'STALE_ORDER_VERSION' } })).toBe(true);
  });

  it('recognizes nested API error envelopes', () => {
    expect(isStaleOrderVersion({
      error: { details: { code: 'STALE_ORDER_VERSION' } },
    })).toBe(true);
  });

  it('recognizes the server message fallback', () => {
    expect(isStaleOrderVersion(new Error('Stale order version'))).toBe(true);
    expect(isStaleOrderVersion({ message: 'STALE_ORDER_VERSION' })).toBe(true);
  });

  it('does not classify unrelated errors as stale writes', () => {
    expect(isStaleOrderVersion(new Error('Network unavailable'))).toBe(false);
    expect(isStaleOrderVersion({ code: 'FORBIDDEN' })).toBe(false);
    expect(isStaleOrderVersion(null)).toBe(false);
  });
});
