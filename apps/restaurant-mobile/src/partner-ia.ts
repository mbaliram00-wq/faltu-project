/**
 * Swiggy partner-app home IA — measured off the Play Store screenshots
 * (in.swiggy.partnerapp, fetched 2026-10-21).
 *
 * Swiggy's home is a business card (Sales | Feedback | Customers) plus a
 * 4x2 grid of feature tiles; the tiles open the deep screens. Kept free of
 * react-native imports so the node test runner can parse it.
 */

export type BusinessTab = 'sales' | 'feedback' | 'customers';

export interface BusinessTabDef {
  id: BusinessTab;
  label: string;
}

/** The segmented control inside Swiggy's Business card. */
export const BUSINESS_TABS: BusinessTabDef[] = [
  { id: 'sales', label: 'Sales' },
  { id: 'feedback', label: 'Feedback' },
  { id: 'customers', label: 'Customers' },
];

/** Feature tiles on Swiggy's home, in their order. */
export type TileId = 'ratings' | 'growth' | 'ads' | 'payouts' | 'help' | 'past';

export interface FeatureTile {
  id: TileId;
  label: string;
  /** Feather icon (the app's icon set) standing in for Swiggy's illustrated tile. */
  icon: string;
  /** Swiggy marks Growth Buddy as NEW. */
  badge?: 'NEW';
}

/**
 * Swiggy's 8 home tiles. Faltu wires the ones it can serve today; a tile
 * without a surface is not rendered (an empty door is worse than no door).
 */
export const FEATURE_TILES: FeatureTile[] = [
  { id: 'ratings', label: 'Customer\nRatings', icon: 'star' },
  { id: 'growth', label: 'Growth\nBuddy', icon: 'trending-up', badge: 'NEW' },
  // Swiggy also lists Restaurant Services and Discounts; Faltu has no
  // services catalogue and no partner discount builder, so those doors are
  // not rendered rather than pointed at something else.
  { id: 'ads', label: 'Ads', icon: 'speaker' },
  { id: 'payouts', label: 'Payouts &\nFinance', icon: 'credit-card' },
  { id: 'help', label: 'Help\nCentre', icon: 'message-circle' },
  { id: 'past', label: 'Past Orders', icon: 'rotate-ccw' },
];

/** Swiggy's rating-performance ranges (Ratings screen). */
export const RATING_RANGES = [
  { id: 'week', label: 'This week' },
  { id: 'lastweek', label: 'Last week' },
  { id: 'month', label: 'This month' },
] as const;

export type RatingRange = (typeof RATING_RANGES)[number]['id'];

/**
 * Lowest / highest rated items from the dish ratings, Swiggy-style: the
 * worst first on the left, the best first on the right.
 */
export function splitDishRatings<T extends { productId: string; name: string | null; avg: number | null; orders: number }>(
  dishes: T[],
  limit = 3,
): { low: T[]; top: T[] } {
  const rated = dishes.filter((d) => typeof d.avg === 'number' && d.avg > 0);
  const sorted = [...rated].sort((a, b) => (a.avg ?? 0) - (b.avg ?? 0));
  return {
    low: sorted.slice(0, limit),
    top: sorted.slice(-limit).reverse(),
  };
}

/** Ratings inside a window (the "Your Performance" ranges). */
export function ratingsInRange<T extends { createdAt?: string | null; repliedAt?: string | null }>(
  ratings: T[],
  range: RatingRange,
  now = Date.now(),
): T[] {
  const day = 86_400_000;
  // "This week" = the last 7 days, "Last week" = the 7 days before that,
  // "This month" = the last 30 days (Swiggy's chips).
  const from =
    range === 'week' ? now - 7 * day : range === 'lastweek' ? now - 14 * day : now - 30 * day;
  const to = range === 'lastweek' ? now - 7 * day : now;
  return ratings.filter((r) => {
    const ts = r.createdAt ? Date.parse(r.createdAt) : NaN;
    return Number.isFinite(ts) && ts >= from && ts < to;
  });
}
