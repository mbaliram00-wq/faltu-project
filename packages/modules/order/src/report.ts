import { countsTowardRevenue, OPEN_ORDER_STATUSES } from '@faltu/utils/ops';

/**
 * Operational, created-today metrics. Unlike sales-only report buckets, this
 * includes every order state and mirrors the dark-store home KPIs.
 */
export interface TodayOpsSummary {
  total: number;
  open: number;
  unaccepted: number;
  preparing: number;
  readyToDispatch: number;
  inDelivery: number;
  delivered: number;
  cancelled: number;
  revenuePaisa: number;
  avgOrderPaisa: number;
}

export interface TodayStatusAggregate {
  status: string;
  count: number;
  totalPaisa: number;
}

export interface TodayRefundAggregate {
  settledCount: number;
  settledTotalPaisa: number;
}

/** Convert local midnight in an IANA timezone to its UTC instant. */
export function startOfLocalDay(nowMs: number, timeZone: string): Date {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const dateParts = formatter.formatToParts(new Date(nowMs));
  const value = (kind: string) => Number(dateParts.find((part) => part.type === kind)?.value);
  const year = value('year');
  const month = value('month');
  const day = value('day');
  if (![year, month, day].every(Number.isFinite)) {
    throw new RangeError('Could not determine the local calendar day');
  }

  // Treat the requested local midnight as a calendar value in UTC, then
  // iteratively correct the candidate until the formatter returns that exact
  // local calendar value. Comparing against the candidate itself is wrong for
  // negative UTC offsets (e.g. New York can still be on the prior local day at
  // 00:00 UTC). This also avoids assuming a fixed DST offset.
  const targetLocalMidnight = Date.UTC(year, month - 1, day);
  let candidate = targetLocalMidnight;
  for (let attempt = 0; attempt < 4; attempt++) {
    const parts = formatter.formatToParts(new Date(candidate));
    const part = (kind: string) => Number(parts.find((entry) => entry.type === kind)?.value);
    const representedAsUtc = Date.UTC(
      part('year'),
      part('month') - 1,
      part('day'),
      part('hour'),
      part('minute'),
      part('second'),
    );
    const correction = targetLocalMidnight - representedAsUtc;
    if (!Number.isFinite(correction) || correction === 0) break;
    candidate += correction;
  }
  return new Date(candidate);
}

export function buildTodayOpsSummary(
  groups: readonly TodayStatusAggregate[],
  refundedSettled: TodayRefundAggregate = { settledCount: 0, settledTotalPaisa: 0 },
): TodayOpsSummary {
  const summary: TodayOpsSummary = {
    total: 0,
    open: 0,
    unaccepted: 0,
    preparing: 0,
    readyToDispatch: 0,
    inDelivery: 0,
    delivered: 0,
    cancelled: 0,
    revenuePaisa: 0,
    avgOrderPaisa: 0,
  };
  let revenueOrderCount = 0;
  // Store reports can combine outlets in different timezones. Merge equal
  // statuses first so the single refunded-settlement adjustment is applied
  // once across the combined business summary.
  const groupedByStatus = new Map<string, TodayStatusAggregate>();
  for (const group of groups) {
    const status = String(group.status);
    const count = Number.isSafeInteger(group.count) && group.count > 0 ? group.count : 0;
    const amount = Number.isSafeInteger(group.totalPaisa) && group.totalPaisa >= 0 ? group.totalPaisa : 0;
    const existing = groupedByStatus.get(status);
    if (existing) {
      existing.count += count;
      existing.totalPaisa += amount;
    } else {
      groupedByStatus.set(status, { status, count, totalPaisa: amount });
    }
  }

  for (const group of groupedByStatus.values()) {
    const status = String(group.status);
    const count = group.count;
    const amount = group.totalPaisa;
    summary.total += count;
    if ((OPEN_ORDER_STATUSES as readonly string[]).includes(status)) summary.open += count;
    if (status === 'PAYMENT_CONFIRMED') summary.unaccepted += count;
    if (status === 'STORE_ACCEPTED' || status === 'PICKING' || status === 'PACKING') summary.preparing += count;
    if (status === 'PACKED') summary.readyToDispatch += count;
    if (status === 'ASSIGNED' || status === 'PICKED_UP' || status === 'IN_TRANSIT') summary.inDelivery += count;
    if (status === 'DELIVERED') summary.delivered += count;
    if (status === 'CANCELLED') summary.cancelled += count;
    if (countsTowardRevenue(status)) {
      // Some returns/refunds leave the order status SETTLED. The payment
      // ledger is authoritative for whether that settled money was returned.
      const refundedCount = status === 'SETTLED'
        ? Math.min(count, Math.max(0, refundedSettled.settledCount))
        : 0;
      const refundedPaisa = status === 'SETTLED'
        ? Math.min(amount, Math.max(0, refundedSettled.settledTotalPaisa))
        : 0;
      summary.revenuePaisa += amount - refundedPaisa;
      revenueOrderCount += count - refundedCount;
    }
  }

  summary.avgOrderPaisa = revenueOrderCount > 0
    ? Math.round(summary.revenuePaisa / revenueOrderCount)
    : 0;
  return summary;
}

/**
 * Partner Owner's Hub aggregates (pure math, no IO): completed sales/orders +
 * cancelled counts for the trailing window, the window before it (deltas),
 * and today's sales per local hour (the app renders Zomato-style bars).
 */

export interface StoreReportBucket {
  /** Integer paisa, completed orders only. */
  salesPaisa: number;
  /** Completed order count. */
  orders: number;
  /** Orders that ended cancelled (either side). */
  cancelled: number;
}

export interface StoreReport {
  windowDays: number;
  today: StoreReportBucket;
  window: StoreReportBucket;
  prevWindow: { salesPaisa: number; orders: number };
  /** Today's completed sales in paisa per local hour, index 0–23. */
  byHour: number[];
  byDay: number[];
  prevByDay: number[];
  /** Uncapped operational aggregate for the local created-today window. */
  todayOps: TodayOpsSummary;
}

/** Mirrors bucketOf() COMPLETED / CANCELLED groups — keep in sync. */
const DONE_STATUSES = new Set(['DELIVERED', 'SETTLED', 'COMPLETED']);
const CANCELLED_STATUSES = new Set([
  'CANCELLED',
  'REFUNDED',
  'FAILED_DELIVERY',
  'RETURNED',
  'REJECTED',
]);

const DAY_MS = 86_400_000;

export function buildStoreReport(
  rows: { id?: string; status: string; totalPaisa: number; createdAt: Date | string }[],
  nowMs: number,
  days: number,
  refundedOrderIds: ReadonlySet<string> = new Set(),
  todayOpsOverride?: TodayOpsSummary,
): StoreReport {
  const dayCount = Number.isInteger(days) && days > 0 ? days : 7;
  const todayStart = new Date(nowMs);
  todayStart.setHours(0, 0, 0, 0);
  const todayMs = todayStart.getTime();
  const windowStart = todayMs - (dayCount - 1) * DAY_MS;
  const prevStart = windowStart - dayCount * DAY_MS;

  const empty = (): StoreReportBucket => ({ salesPaisa: 0, orders: 0, cancelled: 0 });
  const today = empty();
  const window = empty();
  const prevWindow = { salesPaisa: 0, orders: 0 };
  const byHour = Array.from({ length: 24 }, () => 0);
  const byDay = Array.from({ length: dayCount }, () => 0);
  const prevByDay = Array.from({ length: dayCount }, () => 0);
  const todayRows: TodayStatusAggregate[] = [];

  for (const row of rows) {
    const ts = row.createdAt instanceof Date ? row.createdAt.getTime() : Date.parse(row.createdAt);
    if (!Number.isFinite(ts)) continue;
    const refunded = row.id !== undefined && refundedOrderIds.has(row.id);
    const done = DONE_STATUSES.has(String(row.status)) && !refunded;
    const isCancelled = CANCELLED_STATUSES.has(String(row.status)) || refunded;
    if (ts >= todayMs && ts <= nowMs) {
      todayRows.push({ status: row.status, count: 1, totalPaisa: row.totalPaisa });
    }
    if (ts >= windowStart) {
      if (done) {
        window.salesPaisa += row.totalPaisa;
        window.orders++;
        const d = Math.floor((ts - windowStart) / DAY_MS);
        if (d >= 0 && d < dayCount) byDay[d] = (byDay[d] ?? 0) + row.totalPaisa;
        if (ts >= todayMs) {
          today.salesPaisa += row.totalPaisa;
          today.orders++;
          const h = new Date(ts).getHours();
          byHour[h] = (byHour[h] ?? 0) + row.totalPaisa;
        }
      } else if (isCancelled) {
        window.cancelled++;
        if (ts >= todayMs) today.cancelled++;
      }
    } else if (ts >= prevStart && done) {
      prevWindow.salesPaisa += row.totalPaisa;
      prevWindow.orders++;
      const d = Math.floor((ts - prevStart) / DAY_MS);
      if (d >= 0 && d < dayCount) prevByDay[d] = (prevByDay[d] ?? 0) + row.totalPaisa;
    }
  }

  return {
    windowDays: dayCount,
    today,
    window,
    prevWindow,
    byHour,
    byDay,
    prevByDay,
    todayOps: todayOpsOverride ?? buildTodayOpsSummary(todayRows),
  };
}
