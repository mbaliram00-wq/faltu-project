import { describe, it, expect } from 'vitest';
import { pinLevelStats, topPins } from './index.js';

describe('C.3 V2 — PIN-code-level brand analytics (Zepto Atom pattern)', () => {
  const deliveries = [
    { pin: '110001', impressions: 1_000, clicks: 40, spendPaisa: 2_000, netRevenuePaisa: 12_000 },
    { pin: '110001', impressions: 500, clicks: 10, spendPaisa: 1_000, netRevenuePaisa: 3_000 },
    { pin: '560001', impressions: 2_000, clicks: 30, spendPaisa: 1_500, netRevenuePaisa: 9_000 },
  ];

  it('aggregates per PIN: impressions/clicks/spend/revenue/roas/ctr', () => {
    const stats = pinLevelStats(deliveries);
    const d1 = stats.find((s) => s.pin === '110001')!;
    expect(d1.impressions).toBe(1_500);
    expect(d1.clicks).toBe(50);
    expect(d1.spendPaisa).toBe(3_000);
    expect(d1.netRevenuePaisa).toBe(15_000);
    expect(d1.roas).toBe(5);
    expect(d1.ctrPct).toBeCloseTo(3.33, 1);
  });

  it('topPins ranks by spend desc, empty → empty', () => {
    const pins = topPins(pinLevelStats(deliveries), 1);
    expect(pins.map((p) => p.pin)).toEqual(['110001']);
    expect(topPins([], 5)).toEqual([]);
  });

  it('zero spend PIN → roas 0, never NaN', () => {
    const stats = pinLevelStats([{ pin: '700001', impressions: 100, clicks: 0, spendPaisa: 0, netRevenuePaisa: 0 }]);
    expect(stats[0]!.roas).toBe(0);
    expect(stats[0]!.ctrPct).toBe(0);
  });
});
describe('C.3 V2 — analytics edges', () => {
  it('zero-impression PIN → ctr 0, not NaN', () => {
    const stats = pinLevelStats([{ pin: '700002', impressions: 0, clicks: 5, spendPaisa: 100, netRevenuePaisa: 50 }]);
    expect(stats[0]!.ctrPct).toBe(0);
  });
});
