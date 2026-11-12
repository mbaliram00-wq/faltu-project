import { describe, expect, it } from 'vitest';
import { outletDeliveryEligibility } from './outletDeliveryEligibility';

describe('outletDeliveryEligibility', () => {
  it('allows the exact restaurant when its store hit is serviceable', () => {
    expect(outletDeliveryEligibility({
      hits: [
        { storeId: 'restaurant-a', serviceable: false },
        { storeId: 'restaurant-b', serviceable: true },
      ],
    }, 'restaurant-b')).toBe('available');
  });

  it('does not borrow another restaurant or a city-level hit', () => {
    expect(outletDeliveryEligibility({
      hits: [{ storeId: 'restaurant-a', serviceable: true }],
    }, 'restaurant-b')).toBe('unavailable');
  });

  it('fails closed when the explicit store probe returns no hit', () => {
    expect(outletDeliveryEligibility({ hits: [] }, 'restaurant-b')).toBe('unavailable');
    expect(outletDeliveryEligibility({}, 'restaurant-b')).toBe('unavailable');
  });
});
