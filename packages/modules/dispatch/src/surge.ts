/**
 * Rule-based surge multiplier (docs/DYNAMIC_PRICING.md "Surge Threshold" — the
 * doc's own pre-ML fallback). Consumed by Delivery Matching via the
 * `getSurgeMultiplier` seam; a real Dynamic Pricing service replaces the seam,
 * not this file's callers.
 *
 *   multiplier = max(1.0, demand_supply_ratio × time_decay × weather_factor)
 */

/** Buyer-outrage hard cap (DYNAMIC_PRICING.md failure modes). */
export const SURGE_CAP = 3.0;

export interface SurgeInput {
  /** Open orders in active fulfilment (demand). */
  activeOrders: number;
  /** Idle riders with GPS/fix known to the pool (supply). */
  availableRiders: number;
  /** Server local hour, 0–23. */
  hour: number;
  /** Rain last hour in mm; >10 → 1.3 weather factor. Default dry. */
  rainMm?: number;
}

// ponytail: doc names bands (lunch/dinner/late_night) but not hours — these are
// the chosen IST ranges, tune per city when order data exists.
export function peakHourMultiplier(hour: number): number {
  if (hour >= 12 && hour < 14) return 1.2; // lunch
  if (hour >= 19 && hour < 23) return 1.5; // dinner
  if (hour >= 23 || hour < 6) return 1.3; // late night
  return 1.0;
}

export function computeSurgeMultiplier(input: SurgeInput): number {
  const ratio = input.activeOrders / Math.max(input.availableRiders, 1);
  const weather = (input.rainMm ?? 0) > 10 ? 1.3 : 1.0;
  const raw = ratio * peakHourMultiplier(input.hour) * weather;
  const clamped = Math.min(SURGE_CAP, Math.max(1.0, raw));
  return Math.round(clamped * 100) / 100;
}
