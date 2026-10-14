/**
 * deliveryFee — client mirror of the server's applyDeliveryFee
 * (packages/modules/order/src/service.ts): the fee is charged unless the
 * subtotal reaches the city's free-delivery threshold (threshold 0 disables).
 *
 * The fee is never invented: it comes from GET /config/cities/:slug, the same
 * city record the server reads at checkout. null = not loaded yet → callers
 * fall back to "Calculated at checkout" instead of guessing.
 */
import type { CityConfig } from '@faltu/api-client';

/**
 * Server default city when the device has no slug yet — mirrors
 * cartDeps.defaultCitySlug in apps/backend/monolith/src/server.ts.
 */
export const DEFAULT_CITY_SLUG = 'gurgaon';

export interface CityFee {
  deliveryFeePaisa: number;
  freeDeliveryAbovePaisa: number;
}

/** Subset of the city config this module needs (keeps tests free of the full type). */
export function cityFee(city: CityConfig | null | undefined): CityFee | null {
  if (!city) return null;
  return {
    deliveryFeePaisa: city.deliveryFeePaisa,
    freeDeliveryAbovePaisa: city.freeDeliveryAbovePaisa,
  };
}

/**
 * Fee in paisa charged for this subtotal, or null when the city config has
 * not loaded (unknown ≠ free — callers must say "Calculated at checkout").
 */
export function effectiveDeliveryFeePaisa(
  subtotalPaisa: number,
  fee: CityFee | null,
): number | null {
  if (!fee) return null;
  const base = Math.max(0, fee.deliveryFeePaisa);
  const freeAbove = Math.max(0, fee.freeDeliveryAbovePaisa);
  if (base > 0 && freeAbove > 0 && subtotalPaisa >= freeAbove) return 0;
  return base;
}

/**
 * Paisa still needed to unlock free delivery (0 when already free, when there
 * is no threshold, or when the fee is unknown).
 */
export function freeDeliveryGapPaisa(
  subtotalPaisa: number,
  fee: CityFee | null,
): number {
  const charged = effectiveDeliveryFeePaisa(subtotalPaisa, fee);
  if (charged === null || charged === 0 || !fee) return 0;
  const freeAbove = Math.max(0, fee.freeDeliveryAbovePaisa);
  if (freeAbove <= 0) return 0;
  return Math.max(0, freeAbove - subtotalPaisa);
}
