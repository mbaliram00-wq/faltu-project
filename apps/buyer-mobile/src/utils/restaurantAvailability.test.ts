import { describe, expect, it } from 'vitest';
import { restaurantAvailability } from './restaurantAvailability';

describe('restaurantAvailability', () => {
  it('uses the restaurant store payload when intake is explicitly open or closed', () => {
    expect(restaurantAvailability(true)).toBe('open');
    expect(restaurantAvailability(false)).toBe('closed');
  });

  it('preserves unknown when the store has no confirmed availability', () => {
    expect(restaurantAvailability()).toBe('unknown');
    expect(restaurantAvailability(null)).toBe('unknown');
    expect(restaurantAvailability(undefined)).toBe('unknown');
  });
});
