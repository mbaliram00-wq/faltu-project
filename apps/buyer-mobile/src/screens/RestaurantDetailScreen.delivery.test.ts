// Source-contract test: RestaurantDetail owns one address-specific outlet check.
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./RestaurantDetailScreen.tsx', import.meta.url), 'utf8');

describe('restaurant detail address eligibility', () => {
  it('checks the selected restaurant once for the chosen delivery pin', () => {
    expect(source).toContain('api.raw.checkServiceability({ lat, lng, storeId })');
    expect(source).toContain('outletDeliveryEligibility(result, storeId)');
    expect(source).toContain('}, [api, deliveryProbeKey, lat, lng, storeId]);');
    expect(source).not.toContain('api.raw.checkServiceability({ lat, lng })');
  });

  it('keeps the menu browsable while preventing add during checks or when out of range', () => {
    expect(source).toContain('testID="restaurant-delivery-checking"');
    expect(source).toContain('testID="restaurant-delivery-unavailable"');
    expect(source).toContain('Delivery could not be verified. Checkout will check again.');
    expect(source).toContain('orderable={canAddItems && !menuError && !menuRefreshing}');
    expect(source).toContain('outletDeliveryState !== \'unavailable\'');
  });
});
