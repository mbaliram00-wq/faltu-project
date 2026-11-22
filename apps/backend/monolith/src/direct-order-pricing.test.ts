import { describe, expect, it, vi } from 'vitest';
import { resolveDirectOrderPricing, type DirectOrderPricingDeps } from './direct-order-pricing.js';

const CITY = {
  slug: 'patna',
  defaultStoreId: 'default-store',
  deliveryFeePaisa: 2_900,
  freeDeliveryAbovePaisa: 19_900,
};

function deps(
  overrides: Partial<DirectOrderPricingDeps> = {},
): DirectOrderPricingDeps {
  return {
    findStore: vi.fn().mockResolvedValue({ citySlug: 'patna' }),
    listCities: vi.fn().mockResolvedValue([CITY]),
    cityDeliveryFeesEnabled: vi.fn().mockResolvedValue(true),
    getSurgeMultiplier: vi.fn().mockResolvedValue(1),
    ...overrides,
  };
}

describe('legacy direct order server pricing', () => {
  it('uses configured city fees instead of assuming free delivery', async () => {
    expect(await resolveDirectOrderPricing('store-one', deps())).toEqual({
      citySlug: 'patna',
      deliveryFeePaisa: 2_900,
      freeDeliveryAbovePaisa: 19_900,
      surgeMultiplier: 1,
      surgeFeePaisa: 0,
    });
  });

  it('applies the same bounded surge calculation as cart checkout', async () => {
    const priced = await resolveDirectOrderPricing('store-one', deps({
      getSurgeMultiplier: vi.fn().mockResolvedValue(1.5),
    }));
    expect(priced.deliveryFeePaisa).toBe(4_350);
    expect(priced.surgeFeePaisa).toBe(1_450);
  });

  it('supports a legacy default-store city association', async () => {
    const priced = await resolveDirectOrderPricing('default-store', deps({
      findStore: vi.fn().mockResolvedValue({ citySlug: null }),
    }));
    expect(priced.citySlug).toBe('patna');
  });

  it('fails closed for a missing store or an invalid explicit city', async () => {
    await expect(resolveDirectOrderPricing('missing', deps({
      findStore: vi.fn().mockResolvedValue(null),
    }))).rejects.toMatchObject({ details: { code: 'STORE_CITY_NOT_CONFIGURED' } });

    await expect(resolveDirectOrderPricing('store-one', deps({
      findStore: vi.fn().mockResolvedValue({ citySlug: 'unknown' }),
    }))).rejects.toMatchObject({ details: { code: 'STORE_CITY_NOT_CONFIGURED' } });
  });

  it('only disables fees when the city_delivery_fees flag explicitly says so', async () => {
    const priced = await resolveDirectOrderPricing('store-one', deps({
      cityDeliveryFeesEnabled: vi.fn().mockResolvedValue(false),
    }));
    expect(priced.deliveryFeePaisa).toBe(0);
    expect(priced.surgeMultiplier).toBe(1);
  });

  it('rejects corrupt fee configuration and non-finite surge', async () => {
    await expect(resolveDirectOrderPricing('store-one', deps({
      listCities: vi.fn().mockResolvedValue([{ ...CITY, deliveryFeePaisa: -100 }]),
    }))).rejects.toMatchObject({ details: { code: 'CITY_PRICING_UNAVAILABLE' } });

    await expect(resolveDirectOrderPricing('store-one', deps({
      getSurgeMultiplier: vi.fn().mockResolvedValue(Number.NaN),
    }))).rejects.toMatchObject({ details: { code: 'CITY_PRICING_UNAVAILABLE' } });
  });
});
