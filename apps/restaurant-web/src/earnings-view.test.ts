import { describe, expect, it } from 'vitest';
import { comparisonPercent, boundedBarPercent, reportViewKey, statementOrderCount } from './earnings-view.js';
describe('earnings display', () => {
  it('rejects zero and invalid comparison baselines', () => {
    expect(comparisonPercent(50000, 0)).toBeNull();
    expect(comparisonPercent(0, 10000)).toBe(-100);
    expect(comparisonPercent(15000, 10000)).toBe(50);
    expect(comparisonPercent(NaN, 10000)).toBeNull();
  });
  it('bounds paisa chart heights', () => {
    expect(boundedBarPercent(500000, 1000000)).toBe(50);
    expect(boundedBarPercent(1000000, 1)).toBe(100);
    expect(boundedBarPercent(0, 0)).toBe(0);
    expect(boundedBarPercent(Infinity, 10)).toBe(0);
  });
  it('separates account, role, outlet and range', () => {
    const key = reportViewKey('a', 'partner', 's1', 7);
    expect(key).not.toBe(reportViewKey('b', 'partner', 's1', 7));
    expect(key).not.toBe(reportViewKey('a', 'manager', 's1', 7));
    expect(key).not.toBe(reportViewKey('a', 'partner', 's2', 7));
    expect(key).not.toBe(reportViewKey('a', 'partner', 's1', 30));
  });
  it('distinguishes zero orders from missing count', () => {
    expect(statementOrderCount(0)).toBe('0');
    expect(statementOrderCount(42)).toBe('42');
    expect(statementOrderCount(null)).toBe('—');
    expect(statementOrderCount(-1)).toBe('—');
  });
});
