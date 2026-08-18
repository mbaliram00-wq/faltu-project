/** C.5 — Dark store location scoring (Zepto-style demand heatmap site
 *  selection). Deterministic weighted core; the data pipeline (real density /
 *  traffic / spend feeds) is the external seam. */

export interface SiteSignals {
  populationDensity: number; // people / km²
  trafficScore: number; // 0..1
  purchasingPowerPaisa: number; // avg annual spend / person
  competitorDistanceKm: number; // nearest dark-store competitor
}

export interface SiteScore {
  score: number; // 0..100
  tier: 'tier-1' | 'tier-2' | 'tier-3';
}

export const SITE_TIERS: { min: number; tier: SiteScore['tier'] }[] = [
  { min: 60, tier: 'tier-1' },
  { min: 35, tier: 'tier-2' },
  { min: 0, tier: 'tier-3' },
];

const DENSITY_CAP = 1_000; // people/km² saturating the demand term
const POWER_CAP_PAISA = 100_000; // annual spend saturating the wallet term
const COMPETITOR_CAP_KM = 3; // distance at which proximity bonus saturates

export function scoreSite(signals: SiteSignals): SiteScore {
  const density = Math.min(1, Math.max(0, signals.populationDensity / DENSITY_CAP));
  const traffic = Math.min(1, Math.max(0, signals.trafficScore));
  const power = Math.min(1, Math.max(0, signals.purchasingPowerPaisa / POWER_CAP_PAISA));
  const distance = Math.min(1, Math.max(0, signals.competitorDistanceKm / COMPETITOR_CAP_KM));
  // demand/affordability dominate; distance from competitors is a bonus
  // multiplier (0.9× at doorstep → 1.1× at cap) so a dead site stays 0.
  const raw = (0.55 * density + 0.25 * traffic + 0.15 * power) * (0.9 + 0.2 * distance);
  const score = Math.round(Math.min(1, raw) * 100);
  const tier = SITE_TIERS.find((t) => score >= t.min)!.tier;
  return { score, tier };
}