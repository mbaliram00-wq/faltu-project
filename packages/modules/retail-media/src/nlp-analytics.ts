/** C.3 V3 — Zepto-GPT-style NL B2B analytics: plain-language query →
 *  metric/dimension/timeRange → aggregation over transaction rows. The LLM
 *  path is the seam; this is the deterministic parse + run core. */

export const METRICS = ['revenue', 'orders', 'spend', 'clicks', 'impressions'] as const;
export type AnalyticsMetric = (typeof METRICS)[number];
export type AnalyticsDimension = 'pin' | 'product' | 'day' | 'campaign';
export type AnalyticsTimeRange = 'today' | 'week' | 'month' | 'all';

export interface AnalyticsQuery {
  metric: AnalyticsMetric;
  dimension?: AnalyticsDimension;
  timeRange: AnalyticsTimeRange;
}

export type AnalyticsRow = Record<string, number | string>;

const TIME_RULES: [AnalyticsTimeRange, RegExp][] = [
  ['today', /today|last 24|past day/],
  ['week', /week|7 days/],
  ['month', /month|30 days/],
];

const DIM_RULES: [AnalyticsDimension, RegExp][] = [
  ['pin', /\bpin\b|pincode|postal|area/],
  ['product', /\bproduct\b|\bsku\b|\bitem\b/],
  ['day', /per day|daily|by date/],
  ['campaign', /\bcampaign\b|\bad\b/],
];

const METRIC_COLUMN: Record<AnalyticsMetric, string> = {
  revenue: 'revenuePaisa',
  orders: 'orders',
  spend: 'spendPaisa',
  clicks: 'clicks',
  impressions: 'impressions',
};

export function parseAnalyticsQuery(text: string): AnalyticsQuery | null {
  const t = text.toLowerCase();
  const metric = METRICS.find((m) => t.includes(m));
  if (!metric) return null;
  const dimension = DIM_RULES.find(([, re]) => re.test(t))?.[0];
  const timeRange = TIME_RULES.find(([, re]) => re.test(t))?.[0] ?? 'all';
  return { metric, dimension, timeRange };
}

/** rows are kept when they carry no day column — date ranges never drop them */
function inRange(row: AnalyticsRow, timeRange: AnalyticsTimeRange, now: number): boolean {
  const day = row.day;
  if (day === undefined) return true;
  const dayStr = String(day);
  const iso = (offsetDays: number) => new Date(now - offsetDays * 86_400_000).toISOString().slice(0, 10);
  if (timeRange === 'today') return dayStr === iso(0);
  if (timeRange === 'week') return dayStr >= iso(7);
  if (timeRange === 'month') return dayStr >= iso(30);
  return true;
}

export function runAnalyticsQuery(
  rows: AnalyticsRow[],
  query: AnalyticsQuery,
  opts: { now?: number } = {},
): Record<string, number | string>[] {
  const now = opts.now ?? Date.now();
  const column = METRIC_COLUMN[query.metric];
  const groups = new Map<string, AnalyticsRow>();
  for (const row of rows) {
    if (!inRange(row, query.timeRange, now)) continue;
    const key = query.dimension ? String(row[query.dimension] ?? 'unknown') : '__none__';
    const acc = groups.get(key) ?? { ...row, [query.metric]: 0 };
    acc[query.metric] = Number(acc[query.metric] ?? 0) + Number(row[column] ?? 0);
    groups.set(key, acc);
  }
  return [...groups.values()].sort((a, b) => Number(b[query.metric]) - Number(a[query.metric]));
}