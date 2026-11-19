// Source-contract tests for the user-facing side of global-search serviceability.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');
const search = read('./SearchScreen.tsx');

describe('buyer search outlet availability', () => {
  it('keeps a delivery-location control on the search surface', () => {
    expect(search).toContain('<LocationBar />');
    expect(search).toContain('useLocation()');
  });

  it('labels restaurant search results with their own outlet state', () => {
    expect(search).toContain('searchOutletAvailabilityFor(deliveryByStore, String(s.id), hasDeliveryPin)');
    expect(search).toContain('deliveryState={availability}');
    expect(search).toContain('deliveryLabel={deliveryLabelFor(availability)}');
  });

  it('does not enable product quick-add until the exact outlet is confirmed', () => {
    expect(search).toContain("orderable={searchOutletAvailabilityFor(deliveryByStore, String(item.storeId ?? ''), hasDeliveryPin) === 'available'}");
    expect(search).toContain('orderabilityLabel={deliveryLabelFor(');
  });

  it('keeps unknown separate from confirmed unserviceable copy', () => {
    expect(search).toContain("case 'unavailable': return t('search.deliveryUnavailable')");
    expect(search).toContain("case 'checking': return t('search.deliveryChecking')");
    expect(search).toContain("default: return hasDeliveryPin ? t('search.deliveryUnknown') : t('search.deliverySetAddress')");
  });

  it('provides a dedicated retry action when an exact-pin check is unknown', () => {
    expect(search).toContain('hasUnknownDeliveryEligibility');
    expect(search).toContain('onPress={retryOutletAvailability}');
    expect(search).toContain('testID="search-retry-delivery-check"');
  });

  it('preserves a separate server-side order gate for checkout and quotes', () => {
    const checkout = read('../utils/resolveCheckoutLocation.ts');
    expect(checkout).toContain('resolveCheckoutLocation');
    const screen = read('./CheckoutScreen.tsx');
    expect(screen).toContain('api.raw.checkServiceability');
    expect(screen).toContain('quoteCartCheckout');
  });
});
