import { describe, it, expect } from 'vitest';
import {
  scoreCandidates,
  rankCandidates,
  kmToEtaMin,
  RIDER_SCORE_WEIGHTS,
  type RiderFactorInput,
} from './matching.js';

const NEUTRAL: Omit<RiderFactorInput, 'riderId'> = {
  etaToStoreMin: null,
  etaToBuyerMin: null,
  surgeMultiplier: null,
  rating: null,
  minsSinceLastAssignment: null,
  storeFamiliarity: null,
  surgeAcceptanceRate: null,
};

describe('RIDER_SCORE_WEIGHTS', () => {
  it('sum to 1.0 (DELIVERY_MATCHING.md model)', () => {
    const sum = Object.values(RIDER_SCORE_WEIGHTS).reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1, 10);
  });
});

describe('kmToEtaMin', () => {
  it('converts at CITY_SPEED_KMH', () => {
    expect(kmToEtaMin(0)).toBe(0);
    expect(kmToEtaMin(25)).toBeCloseTo(60, 5);
  });
});

describe('scoreCandidates', () => {
  it('all-neutral pool → everyone 0.5', () => {
    const [a, b] = scoreCandidates([
      { riderId: 'a', ...NEUTRAL },
      { riderId: 'b', ...NEUTRAL },
    ]);
    expect(a!.score).toBeCloseTo(0.5, 10);
    expect(b!.score).toBeCloseTo(0.5, 10);
  });

  it('lower ETA to store beats higher ETA (lower-is-better inversion)', () => {
    const [near, far] = scoreCandidates([
      { riderId: 'near', ...NEUTRAL, etaToStoreMin: 2 },
      { riderId: 'far', ...NEUTRAL, etaToStoreMin: 20 },
    ]);
    // near: 0.33*1 + 0.67*0.5 = 0.665 ; far: 0.33*0 + 0.67*0.5 = 0.335
    expect(near!.score).toBeCloseTo(0.665, 10);
    expect(far!.score).toBeCloseTo(0.335, 10);
  });

  it('higher rating beats lower rating (higher-is-better)', () => {
    const [good, bad] = scoreCandidates([
      { riderId: 'good', ...NEUTRAL, rating: 5 },
      { riderId: 'bad', ...NEUTRAL, rating: 1 },
    ]);
    expect(good!.score).toBeGreaterThan(bad!.score);
  });

  it('higher surge scores lower (cost optimization)', () => {
    const [calm, surged] = scoreCandidates([
      { riderId: 'calm', ...NEUTRAL, surgeMultiplier: 1 },
      { riderId: 'surged', ...NEUTRAL, surgeMultiplier: 3 },
    ]);
    expect(calm!.score).toBeGreaterThan(surged!.score);
  });

  it('longer idle time wins the fairness factor', () => {
    const [idle, busy] = scoreCandidates([
      { riderId: 'idle', ...NEUTRAL, minsSinceLastAssignment: 120 },
      { riderId: 'busy', ...NEUTRAL, minsSinceLastAssignment: 5 },
    ]);
    expect(idle!.score).toBeGreaterThan(busy!.score);
  });

  it('store familiarity is rewarded', () => {
    const [regular, newbie] = scoreCandidates([
      { riderId: 'regular', ...NEUTRAL, storeFamiliarity: 30 },
      { riderId: 'newbie', ...NEUTRAL, storeFamiliarity: 0 },
    ]);
    expect(regular!.score).toBeGreaterThan(newbie!.score);
  });

  it('no-spread factor contributes neutral 0.5 (equal ETAs tie)', () => {
    const [a, b] = scoreCandidates([
      { riderId: 'a', ...NEUTRAL, etaToStoreMin: 10 },
      { riderId: 'b', ...NEUTRAL, etaToStoreMin: 10 },
    ]);
    expect(a!.score).toBeCloseTo(b!.score, 10);
  });

  it('null factor never ranks a rider out vs known-equal peers', () => {
    const [unknown, a, b] = scoreCandidates([
      { riderId: 'unknown', ...NEUTRAL, etaToStoreMin: null },
      { riderId: 'a', ...NEUTRAL, etaToStoreMin: 10 },
      { riderId: 'b', ...NEUTRAL, etaToStoreMin: 10 },
    ]);
    expect(unknown!.score).toBeCloseTo(a!.score, 10);
    expect(unknown!.score).toBeCloseTo(b!.score, 10);
  });
});

describe('rankCandidates', () => {
  it('sorts desc by score, stable on ties', () => {
    const ranked = rankCandidates([
      { riderId: 'far', ...NEUTRAL, etaToStoreMin: 20 },
      { riderId: 'tie1', ...NEUTRAL },
      { riderId: 'tie2', ...NEUTRAL },
      { riderId: 'near', ...NEUTRAL, etaToStoreMin: 2 },
    ]);
    expect(ranked.map((r) => r.riderId)).toEqual(['near', 'tie1', 'tie2', 'far']);
  });

  it('echoes the raw factors for the assignment log', () => {
    const [top] = rankCandidates([{ riderId: 'x', ...NEUTRAL, rating: 4.5 }]);
    expect(top!.factors.rating).toBe(4.5);
    expect(top!.factors).not.toHaveProperty('riderId');
  });
});
