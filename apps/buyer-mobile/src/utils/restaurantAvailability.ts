/**
 * Resolve restaurant intake/hours from the store's own server payload.
 * Store.openNow is city-anchor/server-clock data and includes the merchant's
 * manual intake switch. A buyer's generic LocationContext delivery hit must
 * never override this per-store value.
 */
export type RestaurantAvailability = 'open' | 'closed' | 'unknown';

export function restaurantAvailability(
  storeOpenNow?: boolean | null,
): RestaurantAvailability {
  if (storeOpenNow === true) return 'open';
  if (storeOpenNow === false) return 'closed';
  return 'unknown';
}
