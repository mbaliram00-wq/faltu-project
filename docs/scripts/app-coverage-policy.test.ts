import { describe, expect, it } from 'vitest';
import {
  APP_COVERAGE_EXEMPTIONS,
  APP_COVERAGE_FLOORS,
  aggregateLineCoverage,
  getCoveragePolicyGaps,
  getLineCoverage,
} from './app-coverage-policy.mjs';

const clientApps = [
  'admin-mobile',
  'admin-web',
  'buyer-app',
  'buyer-mobile',
  'buyer-web',
  'dark-store-mobile',
  'dark-store-web',
  'delivery-app',
  'delivery-mobile',
  'manager-mobile',
  'manager-web',
  'picker-mobile',
  'picker-web',
  'restaurant-mobile',
  'restaurant-web',
  'rider-web',
  'supplier-mobile',
  'supplier-web',
  'support-mobile',
  'support-web',
];

describe('app coverage policy', () => {
  it('classifies every current app workspace as enforced or explicitly exempt', () => {
    expect(getCoveragePolicyGaps(clientApps)).toEqual({
      unclassified: [],
      stale: [],
    });
    expect(Object.keys(APP_COVERAGE_FLOORS)).toHaveLength(12);
    expect(Object.keys(APP_COVERAGE_EXEMPTIONS)).toHaveLength(10);
  });

  it('reports a newly added app without silently omitting it', () => {
    expect(getCoveragePolicyGaps([...clientApps, 'new-ops-app']).unclassified).toEqual([
      'new-ops-app',
    ]);
  });

  it('reports stale policy entries after an app workspace is removed', () => {
    expect(getCoveragePolicyGaps(clientApps.filter((name) => name !== 'supplier-mobile')).stale).toEqual([
      'supplier-mobile',
    ]);
  });

  it('aggregates absolute POSIX and Windows paths while ignoring declarations', () => {
    const coverage = aggregateLineCoverage({
      '/home/runner/work/faltu/faltu/apps/buyer-mobile/src/first.ts': {
        lines: { total: 10, covered: 8 },
      },
      'C:\\runner\\work\\faltu\\apps\\buyer-mobile\\src\\second.ts': {
        lines: { total: 5, covered: 3 },
      },
      '/home/runner/work/faltu/faltu/apps/buyer-mobile/src/types.d.ts': {
        lines: { total: 100, covered: 100 },
      },
      '/home/runner/work/faltu/faltu/packages/utils/src/index.ts': {
        lines: { total: 50, covered: 50 },
      },
    });

    expect(coverage.get('buyer-mobile')).toEqual({ total: 15, covered: 11 });
    expect(coverage.has('utils')).toBe(false);
    expect(getLineCoverage(coverage, 'buyer-mobile')).toBeCloseTo(73.333, 2);
  });

  it('returns null when an exempt app has no instrumented TypeScript data', () => {
    expect(getLineCoverage(new Map(), 'delivery-mobile')).toBeNull();
  });
});
