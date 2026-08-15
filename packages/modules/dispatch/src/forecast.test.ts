import { describe, it, expect } from 'vitest';
import { forecastOrderRate, prePositionNeed } from './forecast.js';

const now = 1_700_000_000_000;

describe('B.3 — rider pre-positioning forecast', () => {

  it('empty history → zero rate', () => {
    expect(forecastOrderRate([], { now })).toBe(0);
  });

  it('counts only the window (o3 at t-10min excluded on 5-min window)', () => {
    const history = [
      { at: now - 60_000, orderId: 'o1' },
      { at: now - 300_000, orderId: 'o2' },
      { at: now - 600_000, orderId: 'o3' },
    ];
    expect(forecastOrderRate(history, { now, windowMinutes: 5 })).toBe(24);
    expect(forecastOrderRate(history, { now, windowMinutes: 10 })).toBe(18);
  });

  it('applies promo multiplier', () => {
    const history = [{ at: now - 30_000 }, { at: now - 90_000 }];
    expect(forecastOrderRate(history, { now, windowMinutes: 2, promoMultiplier: 1.5 })).toBe(90);
  });

  it('prePositionNeed computes deficit riders + arrival buffer', () => {
    const need = prePositionNeed({ ratePerHour: 180, avgOrderMinutes: 12, activeRiders: 5, now });
    expect(need.ridersNeeded).toBe(22);
    expect(need.deficit).toBe(17);
    expect(need.arriveBy).toBe(now + 15 * 60_000);
  });

  it('no deficit when covered', () => {
    const need = prePositionNeed({ ratePerHour: 30, avgOrderMinutes: 10, activeRiders: 4, now });
    expect(need.ridersNeeded).toBe(3);
    expect(need.deficit).toBe(0);
  });
});
describe('B.3 — edge coverage', () => {
  it('windowMinutes=0 does not blow up', () => {
    expect(forecastOrderRate([{ at: now, orderId: 'x' }], { now, windowMinutes: 0 })).toBe(60);
  });

  it('future-dated history is ignored', () => {
    expect(forecastOrderRate([{ at: now + 60_000, orderId: 'x' }], { now })).toBe(0);
  });

  it('capacityFactor and bufferMinutes overrides apply', () => {
    const need = prePositionNeed({
      ratePerHour: 120,
      avgOrderMinutes: 30,
      activeRiders: 10,
      now,
      capacityFactor: 1,
      bufferMinutes: 5,
    });
    expect(need.ridersNeeded).toBe(60);
    expect(need.deficit).toBe(50);
    expect(need.arriveBy).toBe(now + 5 * 60_000);
  });
});
