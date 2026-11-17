export interface TodayOrdersRange {
  since: string;
  until: string;
}

/**
 * Dashboard totals are store-wide and must not inherit the Orders screen's
 * buyer/status filters. A result at the server cap is treated as ambiguous.
 */
export function todayOrdersQuery(range: TodayOrdersRange): TodayOrdersRange & { limit: 200 } {
  return { since: range.since, until: range.until, limit: 200 };
}
