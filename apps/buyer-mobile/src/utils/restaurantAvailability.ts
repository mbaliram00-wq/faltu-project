/**
 * Resolve the buyer-visible restaurant availability without treating missing
 * data as an affirmative "open" signal. Address-zone data takes precedence
 * over a potentially stale store snapshot.
 */
export type RestaurantAvailability = 'open' | 'closed' | 'unknown';

export function restaurantAvailability(
  deliveryOpenNow?: boolean | null,
  storeOpenNow?: boolean | null,
): RestaurantAvailability {
  const value = deliveryOpenNow ?? storeOpenNow;
  if (value === true) return 'open';
  if (value === false) return 'closed';
  return 'unknown';
}
