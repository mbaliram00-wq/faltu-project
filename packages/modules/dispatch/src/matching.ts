/**
 * Delivery Matching — multi-factor RiderScore (docs/DELIVERY_MATCHING.md).
 *
 * Final Score = Σ(weight_i × normalized_factor_i), min-max across the candidate
 * pool. Lower-is-better factors (ETA, surge) are inverted. Unknown factors score
 * neutral 0.5 so a missing signal never ranks a rider out.
 */

/** Assumed city rider speed for distance→ETA proxy (no Logistics service yet). */
export const CITY_SPEED_KMH = 25;

/** Doc thresholds: below MIN only if no other option; below GOOD → expand radius. */
export const MIN_DISPATCH_SCORE = 0.2;
export const GOOD_MATCH_SCORE = 0.5;

export const RIDER_SCORE_WEIGHTS = {
  etaToStoreMin: 0.33,
  etaToBuyerMin: 0.23,
  surgeMultiplier: 0.14,
  rating: 0.09,
  minsSinceLastAssignment: 0.09,
  storeFamiliarity: 0.05,
  /** Higher = more likely to accept (lower decline rate). */
  surgeAcceptanceRate: 0.07,
} as const;

/** Lower value = better match. */
const LOWER_IS_BETTER = new Set<keyof typeof RIDER_SCORE_WEIGHTS>([
  'etaToStoreMin',
  'etaToBuyerMin',
  'surgeMultiplier',
]);

export interface RiderFactorInput {
  riderId: string;
  /** Minutes to reach the store (First Mile). */
  etaToStoreMin: number | null;
  /** Minutes store → buyer (Last Mile). */
  etaToBuyerMin: number | null;
  /** Higher surge = lower score (cost optimization). */
  surgeMultiplier: number | null;
  /** 0–5 rider rating. */
  rating: number | null;
  /** Fairness: minutes idle since last assignment. */
  minsSinceLastAssignment: number | null;
  /** Count of prior deliveries from this store. */
  storeFamiliarity: number | null;
  /** Rolling acceptance rate for surge offers (0–1, higher = more likely to accept). */
  surgeAcceptanceRate: number | null;
}

export type RiderScoreFactors = Omit<RiderFactorInput, 'riderId'>;

export interface RiderScore {
  riderId: string;
  /** 0..1 — higher = better match. */
  score: number;
  factors: RiderScoreFactors;
}

export function kmToEtaMin(km: number): number {
  return (km / CITY_SPEED_KMH) * 60;
}

/** Min-max normalize one factor across the pool; null / no-spread → 0.5. */
function normalize(
  values: (number | null)[],
  lowerIsBetter: boolean,
): number[] {
  const known = values.filter((v): v is number => v != null);
  const min = Math.min(...known);
  const max = Math.max(...known);
  const spread = max - min;
  return values.map((v) => {
    if (v == null || known.length === 0 || spread === 0) return 0.5;
    const t = (v - min) / spread;
    return lowerIsBetter ? 1 - t : t;
  });
}

/**
 * Score every candidate. Pure — factor gathering lives in service.ts.
 * Output order matches input order (stable sort is the caller's job).
 */
export function scoreCandidates(inputs: RiderFactorInput[]): RiderScore[] {
  const keys = Object.keys(RIDER_SCORE_WEIGHTS) as (keyof typeof RIDER_SCORE_WEIGHTS)[];
  const normalizedByKey = new Map<string, number[]>();
  for (const key of keys) {
    normalizedByKey.set(
      key,
      normalize(
        inputs.map((i) => i[key]),
        LOWER_IS_BETTER.has(key),
      ),
    );
  }
  return inputs.map((input, idx) => {
    let score = 0;
    for (const key of keys) {
      score += RIDER_SCORE_WEIGHTS[key] * normalizedByKey.get(key)![idx]!;
    }
    const factors: RiderScoreFactors = {
      etaToStoreMin: input.etaToStoreMin,
      etaToBuyerMin: input.etaToBuyerMin,
      surgeMultiplier: input.surgeMultiplier,
      rating: input.rating,
      minsSinceLastAssignment: input.minsSinceLastAssignment,
      storeFamiliarity: input.storeFamiliarity,
      surgeAcceptanceRate: input.surgeAcceptanceRate,
    };
    return { riderId: input.riderId, score, factors };
  });
}

/** Ranked desc by score; ties keep earlier pool entry (stable). */
export function rankCandidates(inputs: RiderFactorInput[]): RiderScore[] {
  return scoreCandidates(inputs)
    .map((r, idx) => ({ r, idx }))
    .sort((a, b) => b.r.score - a.r.score || a.idx - b.idx)
    .map(({ r }) => r);
}
