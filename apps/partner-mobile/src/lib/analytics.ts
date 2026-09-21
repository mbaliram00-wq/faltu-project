/**
 * Analytics period logic for the merchant console.
 *
 * TRUTHFULNESS: there is no partner reporting endpoint. Every number here is
 * derived on-device from the orders the console has loaded, bucketed by the
 * server's own `createdAt`. Periods are labelled CURRENT (today, still moving)
 * vs HISTORICAL (closed ranges) so a merchant never reads a partial day as a
 * finished result.
 *
 * If the loaded window does not reach back far enough, the buckets simply come
 * back empty — the UI says so rather than implying zero trade.
 */

import type { Order } from '@faltu/api-client';
import { DEFAULT_DELAY_MINUTES, isDelayed, partnerBucketOf } from './orders';

export type Period = 'TODAY' | '7D' | '30D';

export const PERIODS: Period[] = ['TODAY', '7D', '30D'];

export function periodLabel(period: Period): string {
  switch (period) {
    case '7D':
      return '7 days';
    case '30D':
      return '30 days';
    default:
      return 'Today';
  }
}

/** TODAY is still in progress; longer ranges are closed history. */
export function periodKind(period: Period): 'CURRENT' | 'HISTORICAL' {
  return period === 'TODAY' ? 'CURRENT' : 'HISTORICAL';
}

export function periodDays(period: Period): number {
  switch (period) {
    case '7D':
      return 7;
    case '30D':
      return 30;
    default:
      return 1;
  }
}

function startOfLocalDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Inclusive start of the period, in local time. */
export function periodStart(period: Period, now: number): number {
  const today = startOfLocalDay(now);
  return today - (periodDays(period) - 1) * 24 * 60 * 60 * 1000;
}

export function inPeriod(order: Pick<Order, 'createdAt'>, period: Period, now: number): boolean {
  const t = Date.parse(String(order.createdAt ?? ''));
  if (!Number.isFinite(t)) return false;
  return t >= periodStart(period, now) && t <= now;
}

export interface PeriodSnapshot {
  period: Period;
  kind: 'CURRENT' | 'HISTORICAL';
  days: number;
  orders: number;
  salesPaisa: number;
  avgOrderPaisa: number;
  /** Delivered or settled — a successful fulfilment. */
  completed: number;
  /** Cancelled, rejected or failed delivery. */
  cancelled: number;
  /** Every terminal order (completed + cancelled + returned/refunded). */
  closed: number;
  delayed: number;
  /**
   * Share of *decided* orders that were fulfilled successfully. Orders still in
   * flight are excluded, so a mid-day figure is not diluted by work in progress.
   */
  completionRate: number;
}

const DELIVERED_STATUSES = new Set(['DELIVERED', 'SETTLED']);
const CANCELLED_STATUSES = new Set(['CANCELLED', 'REJECTED', 'FAILED_DELIVERY']);

export function periodSnapshot(
  orders: Order[],
  period: Period,
  now: number,
  delayThresholdMinutes = DEFAULT_DELAY_MINUTES,
): PeriodSnapshot {
  const inRange = orders.filter((o) => inPeriod(o, period, now));
  const salesPaisa = inRange.reduce((s, o) => s + (typeof o.totalPaisa === 'number' ? o.totalPaisa : 0), 0);
  const completed = inRange.filter((o) => DELIVERED_STATUSES.has(String(o.status))).length;
  const cancelled = inRange.filter((o) => CANCELLED_STATUSES.has(String(o.status))).length;
  const closed = inRange.filter((o) => partnerBucketOf(String(o.status)) === 'COMPLETED').length;

  return {
    period,
    kind: periodKind(period),
    days: periodDays(period),
    orders: inRange.length,
    salesPaisa,
    avgOrderPaisa: inRange.length > 0 ? Math.round(salesPaisa / inRange.length) : 0,
    completed,
    cancelled,
    closed,
    delayed: inRange.filter((o) => isDelayed(o, now, delayThresholdMinutes)).length,
    completionRate: closed > 0 ? Math.round((completed / closed) * 100) : 0,
  };
}

export interface DayBucket {
  /** Local `YYYY-MM-DD`. */
  day: string;
  orders: number;
  salesPaisa: number;
}

function dayKey(ms: number): string {
  const d = new Date(ms);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/**
 * One bucket per day across the period, oldest first, including days with no
 * orders so the shape of the range is honest rather than compressed.
 */
export function bucketByDay(orders: Order[], period: Period, now: number): DayBucket[] {
  const days = periodDays(period);
  const buckets: DayBucket[] = [];
  const index = new Map<string, DayBucket>();

  for (let i = days - 1; i >= 0; i -= 1) {
    const ms = startOfLocalDay(now) - i * 24 * 60 * 60 * 1000;
    const b: DayBucket = { day: dayKey(ms), orders: 0, salesPaisa: 0 };
    buckets.push(b);
    index.set(b.day, b);
  }

  for (const o of orders) {
    const t = Date.parse(String(o.createdAt ?? ''));
    if (!Number.isFinite(t) || t > now) continue;
    const b = index.get(dayKey(t));
    if (!b) continue;
    b.orders += 1;
    b.salesPaisa += typeof o.totalPaisa === 'number' ? o.totalPaisa : 0;
  }

  return buckets;
}

/** Short axis label for a day bucket, e.g. `20 Sep`. */
export function dayLabel(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d) return day;
  return new Date(y, m - 1, d).toLocaleDateString([], { day: 'numeric', month: 'short' });
}
