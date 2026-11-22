import { describe, expect, it } from 'vitest';
import { isLatestRequest } from './latest-request';

describe('isLatestRequest', () => {
  it('accepts only the most recently issued request', () => {
    expect(isLatestRequest(4, 4)).toBe(true);
    expect(isLatestRequest(3, 4)).toBe(false);
  });

  it('treats an incremented id as invalidation after clear or unmount', () => {
    expect(isLatestRequest(8, 9)).toBe(false);
  });
});
