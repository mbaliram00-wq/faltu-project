/**
 * Store-scoped delivery eligibility resolver for RestaurantDetail.
 * A city-level or different-store result must never be treated as approval
 * for this restaurant. Checkout repeats this check on the server.
 */
export type OutletDeliveryEligibility = 'available' | 'unavailable';

export interface OutletServiceabilityResult {
  hits?: Array<{
    storeId?: string | null;
    serviceable?: boolean;
  }>;
}

export function outletDeliveryEligibility(
  result: OutletServiceabilityResult,
  storeId: string,
): OutletDeliveryEligibility {
  const hit = result.hits?.find((candidate) => candidate.storeId === storeId);
  return hit?.serviceable === true ? 'available' : 'unavailable';
}
