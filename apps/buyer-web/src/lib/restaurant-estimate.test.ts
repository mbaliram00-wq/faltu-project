import { describe, expect, it } from 'vitest';
import { restaurantDeliveryEstimate } from './media';

describe('restaurant delivery estimate', () => {
  it('does not substitute preparation time or an SLA for delivery ETA', () => {
    expect(restaurantDeliveryEstimate({ openNow: true, etaMinutes: null, prepMinutes: 15, slaMinutes: 10 }, 'available')).toBeNull();
    expect(restaurantDeliveryEstimate({ openNow: true, prepMinutes: 15 }, 'available')).toBeNull();
  });

  it('shows a positive finite server estimate only when open and available', () => {
    expect(restaurantDeliveryEstimate({ openNow: true, etaMinutes: 32 }, 'available')).toBe(32);
    for (const etaMinutes of [0, -1, Infinity, NaN]) {
      expect(restaurantDeliveryEstimate({ openNow: true, etaMinutes }, 'available')).toBeNull();
    }
  });

  it('does not promise delivery for closed, unknown, checking or unserviceable outlets', () => {
    expect(restaurantDeliveryEstimate({ openNow: false, etaMinutes: 32 }, 'available')).toBeNull();
    expect(restaurantDeliveryEstimate({ openNow: null, etaMinutes: 32 }, 'available')).toBeNull();
    const store = { openNow: true, etaMinutes: 32 };
    for (const state of ['unavailable', 'unknown', 'checking', undefined] as const) {
      expect(restaurantDeliveryEstimate(store, state)).toBeNull();
    }
  });
});
