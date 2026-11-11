export type FoodSortKey = 'relevance' | 'rating' | 'eta';

export interface FoodFilters {
  sort: FoodSortKey;
  minRating4: boolean;
  fastDelivery: boolean;
  freeDelivery: boolean;
}

export const DEFAULT_FOOD_FILTERS: FoodFilters = {
  sort: 'relevance',
  minRating4: false,
  fastDelivery: false,
  freeDelivery: false,
};

/** Zomato quick-filter vocabulary for restaurant listings. */
export const FAST_DELIVERY_MAX_MINUTES = 30;

export const FOOD_SORT_LABELS: Record<FoodSortKey, string> = {
  relevance: 'Relevance',
  rating: 'Rating 4.0+',
  eta: 'Fastest delivery',
};

export function applyFoodFilters<
  T extends {
    rating?: { average?: number | null } | null;
    slaMinutes?: number | null;
    etaMinutes?: number | null;
    openNow?: boolean | null;
    deliveryFeePaisa?: number | null;
    freeDeliveryAbovePaisa?: number | null;
  },
>(stores: T[], filters: FoodFilters): T[] {
  const eta = (s: T) => s.slaMinutes ?? s.etaMinutes ?? null;
  const out = stores.filter((s) => {
    if (filters.minRating4 && (s.rating?.average ?? 0) < 4) return false;
    if (filters.fastDelivery) {
      const e = eta(s);
      if (e == null || e > FAST_DELIVERY_MAX_MINUTES) return false;
    }
    if (filters.freeDelivery) {
      // Unknown fee is not evidence of free delivery. Keep stores only when
      // the API confirms zero fee or a real free-delivery threshold.
      const fee = s.deliveryFeePaisa;
      const threshold = s.freeDeliveryAbovePaisa;
      if (fee == null) return false;
      if (fee !== 0 && !(fee > 0 && threshold != null && threshold > 0)) return false;
    }
    return true;
  });
  const sorted = [...out];
  if (filters.sort === 'rating') {
    sorted.sort((a, b) => (b.rating?.average ?? 0) - (a.rating?.average ?? 0));
  } else if (filters.sort === 'eta') {
    sorted.sort((a, b) => (eta(a) ?? Number.MAX_SAFE_INTEGER) - (eta(b) ?? Number.MAX_SAFE_INTEGER));
  }
  return sorted;
}
