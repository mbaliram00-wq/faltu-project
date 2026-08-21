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

/** One peak window; `endHour` exclusive, `endHour <= startHour` wraps midnight. */
export interface PeakBand {
  startHour: number;
  endHour: number;
  multiplier: number;
}

export interface SurgeInput {
  /** Open orders in active fulfilment (demand). */
  activeOrders: number;
  /** Idle riders with GPS/fix known to the pool (supply). */
  availableRiders: number;
  /** Wall-clock hour 0–23 in the surge city's timezone. */
  hour: number;
  /** Rain last hour in mm; >10 → 1.3 weather factor. Default dry. */
  rainMm?: number;
  /** City-specific peak windows; defaults to DEFAULT_PEAK_BANDS. */
  peakBands?: PeakBand[];
}

// ponytail: doc names bands (lunch/dinner/late_night) but not hours — these are
// the chosen IST ranges; per-city band VALUES wait on a zone→city mapping
// (surge zones are H3 cells today), the mechanism is already injectable.
export const DEFAULT_PEAK_BANDS: PeakBand[] = [
  { startHour: 12, endHour: 14, multiplier: 1.2 }, // lunch
  { startHour: 19, endHour: 23, multiplier: 1.5 }, // dinner
  { startHour: 23, endHour: 6, multiplier: 1.3 }, // late night (wraps)
];

export function peakHourMultiplier(hour: number, bands: PeakBand[] = DEFAULT_PEAK_BANDS): number {
  for (const b of bands) {
    if (b.endHour > b.startHour) {
      if (hour >= b.startHour && hour < b.endHour) return b.multiplier;
    } else if (hour >= b.startHour || hour < b.endHour) {
      return b.multiplier; // midnight wrap
    }
  }
  return 1.0;
}

export function computeSurgeMultiplier(input: SurgeInput): number {
  const ratio = input.activeOrders / Math.max(input.availableRiders, 1);
  const weather = (input.rainMm ?? 0) > 10 ? 1.3 : 1.0;
  const raw = ratio * peakHourMultiplier(input.hour, input.peakBands) * weather;
  const clamped = Math.min(SURGE_CAP, Math.max(1.0, raw));
  return Math.round(clamped * 100) / 100;
}
