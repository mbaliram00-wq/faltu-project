import { describe, it, expect } from 'vitest';
import {
  scoreCandidates,
  rankCandidates,
  kmToEtaMin,
  BASE_RIDER_SCORE_WEIGHTS,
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

describe('BASE_RIDER_SCORE_WEIGHTS', () => {
  it('sum to 1.0 (DELIVERY_MATCHING.md model)', () => {
    const sum = Object.values(BASE_RIDER_SCORE_WEIGHTS).reduce((a: number, b) => a + b, 0);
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

describe('timeout penalties (DELIVERY_MATCHING.md: timeout → penalize score)', () => {
  it('docks 0.05 per timed-out offer', () => {
    const [a, b] = scoreCandidates(
      [
        { riderId: 'r1', ...NEUTRAL },
        { riderId: 'r2', ...NEUTRAL },
      ],
      { timeoutPenalties: { r1: 2 } },
    );
    expect(a!.score).toBeCloseTo(0.5 - 2 * 0.05, 10);
    expect(b!.score).toBeCloseTo(0.5, 10);
  });

  it('floors at 0 (never negative)', () => {
    const [a] = scoreCandidates([{ riderId: 'r1', ...NEUTRAL }], { timeoutPenalties: { r1: 99 } });
    expect(a!.score).toBe(0);
  });

  it('no penalties → unchanged scores', () => {
    const [a] = scoreCandidates([{ riderId: 'r1', ...NEUTRAL }]);
    expect(a!.score).toBeCloseTo(0.5, 10);
  });

  it('survives rankCandidates ranking', () => {
    const ranked = rankCandidates(
      [
        { riderId: 'r1', ...NEUTRAL },
        { riderId: 'r2', ...NEUTRAL },
      ],
      { timeoutPenalties: { r1: 9 } },
    );
    expect(ranked[0]!.riderId).toBe('r2');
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

/**
 * Pool-level baseline (Stage 1 W5). The single-factor tests above prove each
 * factor moves the score; this one freezes the WHOLE ranking for a fixed pool
 * so a change in weights, normalisation or tie-breaking shows up as a diff
 * instead of silently changing who gets the order.
 */
describe('ranking baseline (golden pool)', () => {
  const POOL: RiderFactorInput[] = [
    {
      riderId: 'rider-fast',
      etaToStoreMin: 4,
      etaToBuyerMin: 9,
      surgeMultiplier: 1.5,
      rating: 4.8,
      minsSinceLastAssignment: 3,
      storeFamiliarity: 2,
      surgeAcceptanceRate: 0.9,
    },
    {
      riderId: 'rider-middle',
      etaToStoreMin: 8,
      etaToBuyerMin: 12,
      surgeMultiplier: 1.5,
      rating: 4.2,
      minsSinceLastAssignment: 30,
      storeFamiliarity: 0,
      surgeAcceptanceRate: 0.6,
    },
    {
      riderId: 'rider-slow',
      etaToStoreMin: 15,
      etaToBuyerMin: 22,
      surgeMultiplier: 1.5,
      rating: 3.6,
      minsSinceLastAssignment: 90,
      storeFamiliarity: 0,
      surgeAcceptanceRate: 0.4,
    },
  ];

  it('ranks the pool fast → middle → slow and freezes the scores', () => {
    const ranked = rankCandidates(POOL, { surgeFactor: 1, fleetUtilization: 0.5, hour: 12 });
    expect(ranked.map((r) => r.riderId)).toEqual(['rider-fast', 'rider-middle', 'rider-slow']);
    // Golden scores — a weights/normalisation change shows up here.
    expect(ranked.map((r) => Number(r.score.toFixed(4)))).toEqual([0.8864, 0.5925, 0.1136]);
  });

  it('a timeout penalty moves a rider down without reordering the others', () => {
    const withoutPenalty = rankCandidates(POOL, { surgeFactor: 1, fleetUtilization: 0.5, hour: 12 });
    const withPenalty = rankCandidates(POOL, {
      surgeFactor: 1,
      fleetUtilization: 0.5,
      hour: 12,
      // 8 timeouts = 0.40 dock (0.05 each) — enough to drop the leader below #2.
      timeoutPenalties: { 'rider-fast': 8 },
    });
    expect(withPenalty.map((r) => r.riderId)).toEqual(['rider-middle', 'rider-fast', 'rider-slow']);
    const fastBefore = withoutPenalty.find((r) => r.riderId === 'rider-fast')!;
    const fastAfter = withPenalty.find((r) => r.riderId === 'rider-fast')!;
    expect(fastAfter.score).toBeLessThan(fastBefore.score);
  });

  it('ties keep the pool order (stable, FIFO-ish)', () => {
    const tie: RiderFactorInput[] = [
      { ...NEUTRAL, riderId: 'a' },
      { ...NEUTRAL, riderId: 'b' },
      { ...NEUTRAL, riderId: 'c' },
    ];
    expect(rankCandidates(tie).map((r) => r.riderId)).toEqual(['a', 'b', 'c']);
  });
});
