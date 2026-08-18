import { describe, it, expect } from 'vitest';
import { parseAnalyticsQuery, runAnalyticsQuery, METRICS } from './nlp-analytics.js';

describe('C.3 V3 — NL B2B analytics (Zepto-GPT-style)', () => {
  it('parses metric + dimension + time range from plain language', () => {
    expect(parseAnalyticsQuery('revenue by pin last week')).toEqual({
      metric: 'revenue',
      dimension: 'pin',
      timeRange: 'week',
    });
    expect(parseAnalyticsQuery('how many orders today')).toEqual({
      metric: 'orders',
      dimension: undefined,
      timeRange: 'today',
    });
    expect(parseAnalyticsQuery('top product by spend')).toEqual({
      metric: 'spend',
      dimension: 'product',
      timeRange: 'all',
    });
  });

  it('unknown metric → null (surface falls back to LLM)', () => {
    expect(parseAnalyticsQuery('how is the weather')).toBeNull();
  });

  it('runs the query against transaction rows, sorted desc by metric', () => {
    const rows = [
      { pin: '110001', revenuePaisa: 1000, orders: 2, spendPaisa: 300, clicks: 10, impressions: 100 },
      { pin: '560001', revenuePaisa: 5000, orders: 5, spendPaisa: 900, clicks: 40, impressions: 400 },
      { pin: '700001', revenuePaisa: 2000, orders: 3, spendPaisa: 500, clicks: 20, impressions: 200 },
    ];
    const out = runAnalyticsQuery(rows, { metric: 'revenue', dimension: 'pin', timeRange: 'all' });
    expect(out.map((r) => r.pin)).toEqual(['560001', '700001', '110001']);
  });

  it('METRICS registry lists supported measures', () => {
    expect(METRICS).toEqual(['revenue', 'orders', 'spend', 'clicks', 'impressions']);
  });
});
describe('C.3 V3 — timeRange row filtering', () => {
  const rows = [
    { pin: '560001', day: '2026-08-01', revenuePaisa: 100_000 },
    { pin: '700001', day: '2026-08-17', revenuePaisa: 50_000 },
  ];
  it('week range keeps only the last 7 days (injected clock)', () => {
    const now = Date.parse('2026-08-18T00:00:00Z');
    const out = runAnalyticsQuery(rows, { metric: 'revenue', dimension: 'pin', timeRange: 'week' }, { now });
    expect(out).toHaveLength(1);
    expect(out[0]!.revenuePaisa).toBe(50_000);
  });
  it('all range keeps everything', () => {
    const out = runAnalyticsQuery(rows, { metric: 'revenue', dimension: 'pin', timeRange: 'all' });
    expect(out).toHaveLength(2);
  });
  it('rows without a day column are never dropped by a date range', () => {
    const out = runAnalyticsQuery(
      [{ pin: '560001', revenuePaisa: 30_000 }],
      { metric: 'revenue', dimension: 'pin', timeRange: 'week' },
    );
    expect(out).toHaveLength(1);
  });
});
