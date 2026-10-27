import { describe, it, expect } from 'vitest';
import { funnelPct, barScaleMax, HUB_TABS } from './owner-hub.js';

describe('Owner Hub helpers', () => {
  it('funnelPct', () => {
    expect(funnelPct(0, 0)).toBe(0);
    expect(funnelPct(10, 4)).toBe(40);
    expect(funnelPct(10, 10)).toBe(100);
  });
  it('barScaleMax', () => {
    expect(barScaleMax([])).toBe(1);
    expect(barScaleMax([0, 0])).toBe(1);
    expect(barScaleMax([3, 7])).toBe(7);
  });
  it('tab ids stable', () => {
    expect(HUB_TABS.map((t) => t.id)).toEqual(['overview', 'sales', 'funnel', 'dishes']);
  });
});
