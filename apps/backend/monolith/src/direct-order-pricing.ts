import { conflict } from '@faltu/utils/error';

/** City fee truth for the legacy direct-order route. No client-provided fees. */
export interface DirectOrderCity {
  slug: string;
  defaultStoreId?: string | null;
  deliveryFeePaisa: number;
  freeDeliveryAbovePaisa: number;
}

export interface DirectOrderPricingDeps {
  findStore: (storeId: string) => Promise<{ citySlug: string | null } | null>;
  listCities: () => Promise<DirectOrderCity[]>;
  cityDeliveryFeesEnabled: () => Promise<boolean>;
  getSurgeMultiplier: () => Promise<number>;
}

/**
 * Use the same city-based fee and surge policy as cart checkout.
 * An unknown store/city is NOT a reason to quietly grant free delivery.
 * Direct orders remain a legacy entry point; cart quote/checkout is preferred.
 */
export async function resolveDirectOrderPricing(
  storeId: string,
  deps: DirectOrderPricingDeps,
): Promise<{
  citySlug: string;
  deliveryFeePaisa: number;
  freeDeliveryAbovePaisa: number;
  surgeMultiplier: number;
  surgeFeePaisa: number;
}> {
  const store = await deps.findStore(storeId);
  if (!store) throw conflict('Store not configured for checkout', { code: 'STORE_CITY_NOT_CONFIGURED' });

  const cities = await deps.listCities();
  // Explicit outlet mapping always wins; never silently fall back to another city.
  const city = store.citySlug
    ? cities.find((candidate) => candidate.slug === store.citySlug)
    : cities.find((candidate) => candidate.defaultStoreId === storeId);
  if (!city) throw conflict('Store city is not configured for checkout', { code: 'STORE_CITY_NOT_CONFIGURED' });

  const enabled = await deps.cityDeliveryFeesEnabled();
  const baseFee = enabled ? city.deliveryFeePaisa : 0;
  const threshold = enabled ? city.freeDeliveryAbovePaisa : 0;
  if (![baseFee, threshold].every((value) => Number.isSafeInteger(value) && value >= 0)) {
    throw conflict('City delivery pricing is invalid', { code: 'CITY_PRICING_UNAVAILABLE' });
  }

  let surgeMultiplier = 1;
  let surgeFeePaisa = 0;
  if (baseFee > 0) {
    const rawSurge = await deps.getSurgeMultiplier();
    if (!Number.isFinite(rawSurge)) {
      throw conflict('Delivery surge pricing is unavailable', { code: 'CITY_PRICING_UNAVAILABLE' });
    }
    surgeMultiplier = Math.min(Math.max(rawSurge, 1), 3);
    surgeFeePaisa = Math.round(baseFee * (surgeMultiplier - 1));
  }
  if (!Number.isSafeInteger(baseFee + surgeFeePaisa)) {
    throw conflict('Delivery fee exceeds supported range', { code: 'CITY_PRICING_UNAVAILABLE' });
  }

  return {
    citySlug: city.slug,
    deliveryFeePaisa: baseFee + surgeFeePaisa,
    freeDeliveryAbovePaisa: threshold,
    surgeMultiplier,
    surgeFeePaisa,
  };
}
