/**
 * Resolve the buyer-visible restaurant availability without treating missing
 * data as an affirmative "open" signal. The active delivery-context value
 * takes precedence over the store snapshot; missing values remain unknown.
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
