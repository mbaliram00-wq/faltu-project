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
/** Score docked per expired offer (DELIVERY_MATCHING.md: timeout → penalize rider score). */
export const TIMEOUT_PENALTY_PER_OFFER = 0.05;

/** Base weights for RiderScore (sum to 1.0). */
export const BASE_RIDER_SCORE_WEIGHTS = {
  etaToStoreMin: 0.33,
  etaToBuyerMin: 0.23,
  surgeMultiplier: 0.14,
  rating: 0.09,
  minsSinceLastAssignment: 0.09,
  storeFamiliarity: 0.05,
  /** Higher = more likely to accept (lower decline rate). */
  surgeAcceptanceRate: 0.07,
} as const;

/** Dynamic weights adjusted by surge/fleet/time (DISPATCH_SCORING_V2). */
export function computeDynamicWeights(
  surgeFactor: number,
  fleetUtilization: number,
  hour: number,
): typeof BASE_RIDER_SCORE_WEIGHTS {
  const surgeWeight = surgeFactor > 0.7 ? 1.5 : 1.0;
  const fleetWeight = fleetUtilization > 0.8 ? 2.0 : 1.0;
  const hourWeight = (hour >= 23 || hour < 6) ? 1.5 : 1.0;

  const adjusted = {
    etaToStoreMin: BASE_RIDER_SCORE_WEIGHTS.etaToStoreMin * surgeWeight,
    etaToBuyerMin: BASE_RIDER_SCORE_WEIGHTS.etaToBuyerMin * surgeWeight,
    surgeMultiplier: BASE_RIDER_SCORE_WEIGHTS.surgeMultiplier / surgeWeight,
    rating: BASE_RIDER_SCORE_WEIGHTS.rating / surgeWeight,
    minsSinceLastAssignment: BASE_RIDER_SCORE_WEIGHTS.minsSinceLastAssignment * fleetWeight,
    storeFamiliarity: BASE_RIDER_SCORE_WEIGHTS.storeFamiliarity * fleetWeight,
    surgeAcceptanceRate: BASE_RIDER_SCORE_WEIGHTS.surgeAcceptanceRate * hourWeight,
  };

  // Normalize to sum to 1.0
  const sum = Object.values(adjusted).reduce((a, b) => a + b, 0);
  return Object.fromEntries(
    Object.entries(adjusted).map(([k, v]) => [k, v / sum]),
  ) as typeof BASE_RIDER_SCORE_WEIGHTS;
}

export const RIDER_SCORE_WEIGHTS = BASE_RIDER_SCORE_WEIGHTS;

/** Lower value = better match. */
const LOWER_IS_BETTER = new Set<keyof typeof BASE_RIDER_SCORE_WEIGHTS>([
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
 * Accepts optional dynamic weight parameters (DISPATCH_SCORING_V2).
 */
export function scoreCandidates(
  inputs: RiderFactorInput[],
  options: {
    surgeFactor?: number;
    fleetUtilization?: number;
    hour?: number;
    /** riderId → count of timed-out offers; docks score 0.05 each. */
    timeoutPenalties?: Record<string, number>;
  } = {},
): RiderScore[] {
  const weights = (options.surgeFactor != null && options.fleetUtilization != null && options.hour != null)
    ? computeDynamicWeights(options.surgeFactor, options.fleetUtilization, options.hour)
    : BASE_RIDER_SCORE_WEIGHTS;
  const keys = Object.keys(weights) as (keyof typeof weights)[];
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
      score += weights[key] * normalizedByKey.get(key)![idx]!;
    }
    const timedOut = (options.timeoutPenalties?.[input.riderId] ?? 0) * TIMEOUT_PENALTY_PER_OFFER;
    // round to 1e-4 — float drift at the GOOD_MATCH_SCORE boundary would flip
    // escalation/eligibility on otherwise-identical pools (storage rounds there too)
    score = Math.round(Math.max(0, score - timedOut) * 10_000) / 10_000;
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
export function rankCandidates(
  inputs: RiderFactorInput[],
  options: {
    surgeFactor?: number;
    fleetUtilization?: number;
    hour?: number;
    timeoutPenalties?: Record<string, number>;
  } = {},
): RiderScore[] {
  return scoreCandidates(inputs, options)
    .map((r, idx) => ({ r, idx }))
    .sort((a, b) => b.r.score - a.r.score || a.idx - b.idx)
    .map(({ r }) => r);
}
