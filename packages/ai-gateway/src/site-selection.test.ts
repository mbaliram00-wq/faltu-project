import { describe, it, expect } from 'vitest';
import { scoreSite, SITE_TIERS } from './site-selection.js';

describe('C.5 — dark store location scoring', () => {
  it('weighs demand > purchasing power > competition proximity', () => {
    const dense = scoreSite({ populationDensity: 900, trafficScore: 0.8, purchasingPowerPaisa: 30_000, competitorDistanceKm: 0.3 });
    const sparse = scoreSite({ populationDensity: 150, trafficScore: 0.3, purchasingPowerPaisa: 8_000, competitorDistanceKm: 2.5 });
    expect(dense.score).toBeGreaterThan(sparse.score);
    expect(dense.tier).toBe('tier-1');
    expect(sparse.tier).toBe('tier-3');
  });

  it('score normalized 0–100', () => {
    const s = scoreSite({ populationDensity: 0, trafficScore: 0, purchasingPowerPaisa: 0, competitorDistanceKm: 5 });
    expect(s.score).toBe(0);
    const max = scoreSite({ populationDensity: 2000, trafficScore: 1, purchasingPowerPaisa: 200_000, competitorDistanceKm: 5 });
    expect(max.score).toBe(100);
  });

  it('nearby competitor proximity punishes, never below 0', () => {
    const s = scoreSite({ populationDensity: 800, trafficScore: 0.9, purchasingPowerPaisa: 50_000, competitorDistanceKm: 0.05 });
    expect(s.score).toBeGreaterThanOrEqual(0);
  });

  it('same demand, far competitor outranks doorstep competitor', () => {
    const near = scoreSite({ populationDensity: 600, trafficScore: 0.7, purchasingPowerPaisa: 40_000, competitorDistanceKm: 0.05 });
    const far = scoreSite({ populationDensity: 600, trafficScore: 0.7, purchasingPowerPaisa: 40_000, competitorDistanceKm: 3 });
    expect(far.score).toBeGreaterThan(near.score);
  });

  it('tiers from SITE_TIERS thresholds', () => {
    expect(SITE_TIERS).toEqual([
      { min: 60, tier: 'tier-1' },
      { min: 35, tier: 'tier-2' },
      { min: 0, tier: 'tier-3' },
    ]);
  });
});