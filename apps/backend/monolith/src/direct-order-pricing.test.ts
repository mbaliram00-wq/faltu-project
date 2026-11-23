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
    serviceabilityEnforced: vi.fn().mockResolvedValue(true),
    assertCheckoutAllowed: vi.fn().mockResolvedValue(undefined),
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

  it('does not interpret an empty explicit city slug as a legacy association', async () => {
    await expect(resolveDirectOrderPricing('default-store', deps({
      findStore: vi.fn().mockResolvedValue({ citySlug: '' }),
    }))).rejects.toMatchObject({ details: { code: 'STORE_CITY_NOT_CONFIGURED' } });
  });

  it('fails closed for a missing store or an invalid explicit city', async () => {
    await expect(resolveDirectOrderPricing('missing', deps({
      findStore: vi.fn().mockResolvedValue(null),
    }))).rejects.toMatchObject({ details: { code: 'STORE_CITY_NOT_CONFIGURED' } });

    await expect(resolveDirectOrderPricing('store-one', deps({
      findStore: vi.fn().mockResolvedValue({ citySlug: 'unknown' }),
    }))).rejects.toMatchObject({ details: { code: 'STORE_CITY_NOT_CONFIGURED' } });
  });

  it('uses the same checkout serviceability guard with the buyer delivery pin', async () => {
    const assertCheckoutAllowed = vi.fn().mockResolvedValue(undefined);
    const d = deps({ assertCheckoutAllowed });
    await resolveDirectOrderPricing('store-one', d, { lat: 25.6, lng: 85.1 });
    expect(assertCheckoutAllowed).toHaveBeenCalledWith({
      storeId: 'store-one',
      citySlug: 'patna',
      lat: 25.6,
      lng: 85.1,
    });
  });

  it('does not create a price for blocked or out-of-range destinations', async () => {
    const assertCheckoutAllowed = vi.fn().mockRejectedValue(new Error('NOT_SERVICEABLE'));
    await expect(resolveDirectOrderPricing('store-one', deps({ assertCheckoutAllowed }), {
      lat: 28.5,
      lng: 77.2,
    })).rejects.toThrow('NOT_SERVICEABLE');
  });

  it('does not skip serviceability when PIN_REQUIRED is returned', async () => {
    const assertCheckoutAllowed = vi.fn().mockRejectedValue(new Error('PIN_REQUIRED'));
    await expect(resolveDirectOrderPricing('store-one', deps({ assertCheckoutAllowed })))
      .rejects.toThrow('PIN_REQUIRED');
  });

  it('matches the cart behavior when serviceability enforcement is explicitly disabled', async () => {
    const assertCheckoutAllowed = vi.fn().mockResolvedValue(undefined);
    const d = deps({
      serviceabilityEnforced: vi.fn().mockResolvedValue(false),
      assertCheckoutAllowed,
    });
    await resolveDirectOrderPricing('store-one', d);
    expect(assertCheckoutAllowed).not.toHaveBeenCalled();
  });

  it('cannot disable live serviceability with the rollout flag', async () => {
    const current = process.env['NODE_ENV'];
    process.env['NODE_ENV'] = 'production';
    try {
      const assertCheckoutAllowed = vi.fn().mockRejectedValue(new Error('NOT_SERVICEABLE'));
      await expect(resolveDirectOrderPricing('store-one', deps({
        serviceabilityEnforced: vi.fn().mockResolvedValue(false),
        assertCheckoutAllowed,
      }), { lat: 29, lng: 77 })).rejects.toThrow('NOT_SERVICEABLE');
      expect(assertCheckoutAllowed).toHaveBeenCalledTimes(1);
    } finally {
      if (current === undefined) delete process.env['NODE_ENV'];
      else process.env['NODE_ENV'] = current;
    }
  });

  it('refuses a production quote without a real delivery pin even when flags are disabled', async () => {
    const current = process.env['NODE_ENV'];
    process.env['NODE_ENV'] = 'production';
    try {
      const assertCheckoutAllowed = vi.fn().mockResolvedValue(undefined);
      await expect(resolveDirectOrderPricing('store-one', deps({
        serviceabilityEnforced: vi.fn().mockResolvedValue(false),
        assertCheckoutAllowed,
      }))).rejects.toMatchObject({ details: { code: 'PIN_REQUIRED' } });
      expect(assertCheckoutAllowed).not.toHaveBeenCalled();
    } finally {
      if (current === undefined) delete process.env['NODE_ENV'];
      else process.env['NODE_ENV'] = current;
    }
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
