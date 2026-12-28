import type { ServiceabilityHit } from '@faltu/modules/config';
import { conflict } from '@faltu/utils/error';

export interface CheckoutStoreCityDeps {
  findStore: (id: string) => Promise<{ citySlug: string | null } | null>;
  listCities: () => Promise<{ slug: string; defaultStoreId?: string | null }[]>;
}

/**
 * The persisted store chooses the city used for checkout fees, hours and
 * serviceability. A buyer-supplied citySlug is a hint, never a pricing authority.
 *
 * Legacy null Store.citySlug is supported only for a configured defaultStoreId.
 * Explicit invalid/empty slugs do not inherit a different city's configuration.
 *
 * Module-agnostic helper: cross-domain Prisma/config reads remain injected by
 * the monolith; no cart -> config/order module import is introduced.
 */
export async function resolveCheckoutStoreCity(
  storeId: string,
  deps: CheckoutStoreCityDeps,
): Promise<string> {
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
  return configuredCity.slug;
}

/**
 * A client-supplied or saved city must agree with the store's durable mapping.
 * Called on both quote and checkout before server pricing or HARD reservation.
 */
export async function assertCheckoutStoreCityMatch(
  storeId: string,
  citySlug: string,
  deps: CheckoutStoreCityDeps,
): Promise<void> {
  const storeCitySlug = await resolveCheckoutStoreCity(storeId, deps);
  if (storeCitySlug !== citySlug) {
    throw conflict('The selected delivery city does not match this store', {
      code: 'STORE_CITY_MISMATCH',
      citySlug,
      storeCitySlug,
    });
  }
}

/** The server already required a complete pin for a live order. Only
 * local fixtures may omit it. Never decide range from rounded display data.
 */
export function assertCheckoutDestination(
  hit: Pick<ServiceabilityHit, 'citySlug' | 'serviceable' | 'openNow' | 'openLocal' | 'closeLocal' | 'distanceKm' | 'radiusKm'>,
  hasPin: boolean,
): void {
  if (!hit.openNow) {
    throw conflict('Store is closed for delivery right now', {
      code: 'STORE_CLOSED',
      citySlug: hit.citySlug,
      openLocal: hit.openLocal,
      closeLocal: hit.closeLocal,
    });
  }
  if (hasPin && !hit.serviceable) {
    throw conflict('Location is outside delivery range', {
      code: 'NOT_SERVICEABLE',
      citySlug: hit.citySlug,
      distanceKm: hit.distanceKm,
      radiusKm: hit.radiusKm,
    });
  }
}
