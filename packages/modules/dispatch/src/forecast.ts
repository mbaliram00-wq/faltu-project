export interface OrderAt {
  at: number;
  orderId?: string;
}

export interface ForecastOpts {
  now: number;
  /** rolling window in minutes */
  windowMinutes?: number;
  /** campaign multiplier; 1 = none */
  promoMultiplier?: number;
}

export interface PrePositionNeedOpts {
  ratePerHour: number;
  /** average minutes an order absorbs a rider */
  avgOrderMinutes?: number;
  /** riders now live near the store */
  activeRiders: number;
  now: number;
  /** only cover this share of forecast demand (rest rides natural inflow) */
  capacityFactor?: number;
  bufferMinutes?: number;
}

/** B.3 — orders/hour from trailing window, scaled by any promo lift. */
export function forecastOrderRate(history: OrderAt[], opts: ForecastOpts): number {
  const { now, windowMinutes = 5, promoMultiplier = 1 } = opts;
  const window = Math.max(1, windowMinutes);
  const cutoff = now - window * 60_000;
  const count = history.filter((h) => h.at >= cutoff && h.at <= now).length;
  return count * (60 / window) * promoMultiplier;
}

/** B.3 — riders to pull in early so the forecast hour is covered. */
export function prePositionNeed(opts: PrePositionNeedOpts): {
  ridersNeeded: number;
  deficit: number;
  arriveBy: number;
} {
  const { ratePerHour, avgOrderMinutes = 12, activeRiders, now, capacityFactor = 0.6 } = opts;
  const bufferMinutes = opts.bufferMinutes ?? 15;
  const ridersNeeded = Math.max(0, Math.ceil((ratePerHour * avgOrderMinutes) / 60 * capacityFactor));
  return {
    ridersNeeded,
    deficit: Math.max(0, ridersNeeded - activeRiders),
    arriveBy: now + bufferMinutes * 60_000,
  };
}