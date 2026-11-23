import { conflict } from '@faltu/utils/error';

/**
 * Bind a cart's durable store to its configured city before any quote, fee
 * lookup or HARD reservation. The city slug in the request is untrusted.
 *
 * Keep this helper free of Prisma/config module imports; the monolith owns
 * the cross-domain dependency wiring.
 */
export async function assertCheckoutStoreCityMatch(
  storeId: string,
  citySlug: string,
  deps: {
    findStore: (id: string) => Promise<{ citySlug: string | null } | null>;
    listCities: () => Promise<{ slug: string; defaultStoreId?: string | null }[]>;
  },
): Promise<void> {
  const [store, cities] = await Promise.all([
    deps.findStore(storeId),
    deps.listCities(),
  ]);
  if (!store) {
    throw conflict('Checkout store does not exist', { code: 'STORE_CITY_NOT_CONFIGURED' });
  }
  const configuredCity = store.citySlug != null
    ? cities.find((candidate) => candidate.slug === store.citySlug)
    : cities.find((candidate) => candidate.defaultStoreId === storeId);
  if (!configuredCity) {
    throw conflict('Store city is not configured for checkout', { code: 'STORE_CITY_NOT_CONFIGURED' });
  }
  if (configuredCity.slug !== citySlug) {
    throw conflict('The selected delivery city does not match this store', {
      code: 'STORE_CITY_MISMATCH',
      citySlug,
      storeCitySlug: configuredCity.slug,
    });
  }
}
