import { describe, expect, it } from 'vitest';
import { restaurantAvailability } from './restaurantAvailability';

describe('restaurantAvailability', () => {
  it('uses active delivery-context availability when it is known', () => {
    expect(restaurantAvailability(true, false)).toBe('open');
    expect(restaurantAvailability(false, true)).toBe('closed');
  });

  it('falls back to the store snapshot when zone availability is absent', () => {
    expect(restaurantAvailability(undefined, true)).toBe('open');
    expect(restaurantAvailability(null, false)).toBe('closed');
  });

  it('preserves unknown instead of claiming the restaurant is open', () => {
    expect(restaurantAvailability()).toBe('unknown');
    expect(restaurantAvailability(null, undefined)).toBe('unknown');
  });
});
