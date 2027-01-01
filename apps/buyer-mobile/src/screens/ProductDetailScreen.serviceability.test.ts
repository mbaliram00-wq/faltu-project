// @vitest-environment node
// Source-contract tests for exact-outlet eligibility on Product Detail.
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { readFileSync } from 'node:fs';

const source = readFileSync(path.join(import.meta.dirname, './ProductDetailScreen.tsx'), 'utf8');
const stepper = readFileSync(path.join(import.meta.dirname, '../components/CartStepper.tsx'), 'utf8');

describe('product detail outlet eligibility', () => {
  it('checks the resolved product store against the selected coordinates', () => {
    expect(source).toContain('getApiClient().checkServiceability({ lat: Number(lat), lng: Number(lng), storeId })');
    expect(source).toContain('resolveSearchOutletAvailability(result, storeId)');
    expect(source).toContain("state: 'unknown'");
  });

  it('does not let city-level serviceability override an exact outlet answer', () => {
    expect(source).toContain("outletDeliveryState === 'available'\n    ? true");
    expect(source).toContain("outletDeliveryState === 'unavailable'\n      ? false");
    expect(source).toContain('serviceable: serviceableForOutlet');
  });

  it('blocks Add and increment until the exact outlet is confirmed, but keeps decrement available', () => {
    expect(source).toContain('const canAdd = cta.enabled && outletCanAdd');
    expect(source).toContain('if (!product || !canAdd) return;');
    expect(source).toContain('if (!product || !canAdd) return;');
    expect(source).toContain('canAdd={outletCanAdd}');
    expect(stepper).toContain('onPress={handleDec}');
    expect(stepper).toContain('const incDisabled = !state.canInc || Boolean(disabled) || !canAdd;');
    expect(stepper).toContain('disabled={incDisabled}');
    expect(stepper).toContain('disabled={decDisabled}');
  });

  it('shows the store-scoped result rather than a contradictory city answer', () => {
    expect(source).toContain('testID="product-outlet-delivery"');
    expect(source).toContain("outletDeliveryState === 'unavailable' ?");
    expect(source).toContain("outletDeliveryState === 'available' && delivery?.etaMinutes != null");
  });
});
