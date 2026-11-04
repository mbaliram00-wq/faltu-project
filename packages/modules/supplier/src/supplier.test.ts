import { describe, it, expect } from 'vitest';
import { replenishmentStatusAfter, REPLENISHMENT_STATUSES } from './service.js';

describe('replenishment lifecycle', () => {
  it('exposes only the supported lifecycle states', () => {
    expect([...REPLENISHMENT_STATUSES]).toEqual(['OPEN', 'RECEIVED', 'CANCELLED']);
  });

  it('keeps a partially received request open based on cumulative quantity', () => {
    expect(replenishmentStatusAfter(10, 4)).toBe('OPEN');
    expect(replenishmentStatusAfter(10, 9)).toBe('OPEN');
  });

  it('closes a request when cumulative received quantity exactly reaches requested quantity', () => {
    expect(replenishmentStatusAfter(10, 10)).toBe('RECEIVED');
  });
});
