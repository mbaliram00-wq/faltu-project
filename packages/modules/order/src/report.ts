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
  /** Completed sales per local day of the current window, oldest → newest. */
  byDay: number[];
  /** Same for the equal-length window before — the sparkline comparison basis. */
  prevByDay: number[];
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
  /**
   * Ids whose payment was refunded. A settled-after-refund order (merchant
   * reject, return) is cancelled money — counting it as sales inflates the
   * partner's revenue with money that already went back to the buyer.
   */
  refundedOrderIds: ReadonlySet<string> = new Set(),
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

  for (const row of rows) {
    const ts = row.createdAt instanceof Date ? row.createdAt.getTime() : Date.parse(row.createdAt);
    if (!Number.isFinite(ts)) continue;
    const refunded = row.id !== undefined && refundedOrderIds.has(row.id);
    const done = DONE_STATUSES.has(String(row.status)) && !refunded;
    const isCancelled = CANCELLED_STATUSES.has(String(row.status)) || refunded;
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

  return { windowDays: dayCount, today, window, prevWindow, byHour, byDay, prevByDay };
}
