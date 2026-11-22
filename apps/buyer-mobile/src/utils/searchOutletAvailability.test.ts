import { describe, expect, it } from 'vitest';
import {
  resolveSearchOutletAvailability,
  searchOutletAvailabilityFor,
} from './searchOutletAvailability';

describe('global search outlet delivery availability', () => {
  it('uses only an exact store-scoped hit', () => {
    expect(resolveSearchOutletAvailability({
      scope: 'store',
      serviceable: true,
      hits: [
        { storeId: 'store-a', serviceable: true },
        { storeId: 'store-b', serviceable: false },
      ],
    }, 'store-a')).toBe('available');
    expect(resolveSearchOutletAvailability({
      scope: 'store',
      hits: [{ storeId: 'store-b', serviceable: false }],
    }, 'store-a')).toBe('unknown');
  });

  it('does not treat a city-wide hit as proof for an outlet', () => {
    expect(resolveSearchOutletAvailability({
      scope: 'city',
      hits: [{ storeId: null, serviceable: true }],
    }, 'store-a')).toBe('unknown');
  });

  it('keeps missing or partial serviceability data unknown', () => {
    expect(resolveSearchOutletAvailability({}, 'store-a')).toBe('unknown');
    expect(resolveSearchOutletAvailability({
      scope: 'store',
      hits: [{ storeId: 'store-a' }],
    }, 'store-a')).toBe('unknown');
  });

  it('does not claim availability without a selected delivery pin', () => {
    expect(searchOutletAvailabilityFor({ 'store-a': 'available' }, 'store-a', false)).toBe('unknown');
  });

  it('defaults an unprobed store with a pin to checking, not available', () => {
    expect(searchOutletAvailabilityFor({}, 'store-a', true)).toBe('checking');
  });
});
