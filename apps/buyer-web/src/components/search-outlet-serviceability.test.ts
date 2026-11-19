import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const readSource = (relativePath: string) =>
  readFileSync(join(here, relativePath), 'utf8');

const main = readSource('../main.ts');
const page = readSource('SearchPage.tsx');
const state = readSource('../state/store.ts');

describe('buyer-web exact-outlet search eligibility', () => {
  it('checks the selected coordinates against each exact outlet id', () => {
    expect(main).toContain('client().checkServiceability({ lat: pin.lat, lng: pin.lng, storeId })');
    expect(main).toContain("result.scope === 'store'");
    expect(main).toContain("candidate.storeId === storeId");
    expect(main).toContain("'unknown'");
  });

  it('fences old location and old search responses', () => {
    expect(main).toContain('requestId !== searchDeliveryRequestId || searchReqId !== productsRequestId');
    expect(main).toContain("searchDeliveryPinKey = pinKey");
    expect(main).toContain("const pin = selectedSearchPin()");
  });

  it('shows outlet delivery state on restaurant search cards', () => {
    expect(page).toContain('deliveryState={deliveryState}');
    expect(page).toContain('deliveryLabel={deliveryLabelFor(deliveryState)}');
  });

  it('blocks product quick-add unless the exact outlet is confirmed available', () => {
    expect(page).toContain("orderable={deliveryState === 'available'}");
    expect(page).toContain('orderabilityLabel={deliveryLabelFor(deliveryState)}');
  });

  it('offers address selection when no pin exists and targeted retry on unknown', () => {
    expect(page).toContain('needsDeliveryAddress');
    expect(page).toContain('<Link to="/addresses">{t(\'search.deliverySetAddress\')}</Link>');
    expect(page).toContain('hasUnknownDeliveryEligibility');
    expect(page).toContain('onClick={() => retrySearchDelivery?.()}');
    expect(page).toContain("t('search.retryDeliveryCheck')");
  });

  it('retries the outlet probes without re-fetching catalogue results', () => {
    expect(state).toContain('retrySearchOutletAvailability?: () => void;');
    const start = main.indexOf('retrySearchOutletAvailability: () => {');
    const end = main.indexOf('searchProducts: async', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const retry = main.slice(start, end);
    expect(retry).toContain('refreshSearchOutletAvailability(storeIds, productsRequestId)');
    expect(retry).not.toContain('loadProducts()');
    expect(retry).not.toContain('searchProducts');
  });
});
