import { describe, expect, it } from 'vitest';
import { buildStoreReport, buildTodayOpsSummary, startOfLocalDay } from './report.js';

function todayStartOf(nowMs: number): number {
  const d = new Date(nowMs);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

const NOW = new Date('2026-10-16T12:00:00Z').getTime();
const TODAY = todayStartOf(NOW);
const HOUR = 3_600_000;
const DAY = 86_400_000;

const at = (msFromTodayStart: number, h = 0) => new Date(TODAY + msFromTodayStart + h * HOUR);

describe('buildStoreReport', () => {
  it('zeroed report for no rows', () => {
    const r = buildStoreReport([], NOW, 7);
    expect(r.windowDays).toBe(7);
    expect(r.window).toEqual({ salesPaisa: 0, orders: 0, cancelled: 0 });
    expect(r.prevWindow).toEqual({ salesPaisa: 0, orders: 0 });
    expect(r.byHour).toHaveLength(24);
    expect(r.byHour.every((v) => v === 0)).toBe(true);
  });

  it('splits completed sales into window/today/byHour and counts cancelled', () => {
    const r = buildStoreReport(
      [
        { status: 'DELIVERED', totalPaisa: 40_000, createdAt: at(0, 9) },
        { status: 'PICKING', totalPaisa: 1, createdAt: at(0, 9) },
        { status: 'CANCELLED', totalPaisa: 15_000, createdAt: at(0, 10) },
        { status: 'COMPLETED', totalPaisa: 10_000, createdAt: at(-3 * DAY, 20) },
      ],
      NOW,
      7,
    );
    expect(r.today).toEqual({ salesPaisa: 40_000, orders: 1, cancelled: 1 });
    expect(r.window).toEqual({ salesPaisa: 50_000, orders: 2, cancelled: 1 });
    expect(r.byHour[9]).toBe(40_000);
    expect(r.byHour[20]).toBe(0);
  });

  it('counts the equal-length window before as prevWindow (deltas)', () => {
    const r = buildStoreReport(
      [
        { status: 'DELIVERED', totalPaisa: 5_000, createdAt: at(-2 * DAY, 12) },
        { status: 'DELIVERED', totalPaisa: 9_000, createdAt: at(-7 * DAY, 12) },
        { status: 'DELIVERED', totalPaisa: 9_999, createdAt: at(-20 * DAY, 12) },
      ],
      NOW,
      7,
    );
    expect(r.window.salesPaisa).toBe(5_000);
    expect(r.prevWindow).toEqual({ salesPaisa: 9_000, orders: 1 });
  });

  it('treats settled-after-refund rows as cancelled money, not sales', () => {
    const r = buildStoreReport(
      [
        { id: 'o1', status: 'SETTLED', totalPaisa: 15_900, createdAt: at(0, 9) },
        { id: 'o2', status: 'SETTLED', totalPaisa: 40_000, createdAt: at(0, 10) },
      ],
      NOW,
      7,
      new Set(['o1']),
    );
    expect(r.today).toEqual({ salesPaisa: 40_000, orders: 1, cancelled: 1 });
    expect(r.byHour[9]).toBe(0);
    expect(r.byHour[10]).toBe(40_000);
  });

  it('buckets completed sales per day for the window and the previous window', () => {
    const r = buildStoreReport(
      [
        { status: 'DELIVERED', totalPaisa: 1_000, createdAt: at(0, 9) },
        { status: 'DELIVERED', totalPaisa: 2_000, createdAt: at(-2 * DAY, 9) },
        { status: 'CANCELLED', totalPaisa: 500, createdAt: at(-1 * DAY, 9) },
        { status: 'DELIVERED', totalPaisa: 3_000, createdAt: at(-8 * DAY, 9) },
      ],
      NOW,
      7,
    );
    expect(r.byDay).toEqual([0, 0, 0, 0, 2_000, 0, 1_000]);
    expect(r.prevByDay).toEqual([0, 0, 0, 0, 0, 3_000, 0]);
  });

  it('skips unparseable timestamps and defaults bogus days to 7', () => {
    const r = buildStoreReport([{ status: 'DELIVERED', totalPaisa: 100, createdAt: 'nope' }], NOW, 0);
    expect(r.windowDays).toBe(7);
    expect(r.window.orders).toBe(0);
  });
});


describe('today operational aggregate', () => {
  it('summarizes every order status independently of the capped order-card list', () => {
    const result = buildTodayOpsSummary([
      { status: 'PAYMENT_CONFIRMED', count: 2, totalPaisa: 2_000 },
      { status: 'STORE_ACCEPTED', count: 1, totalPaisa: 1_500 },
      { status: 'PICKING', count: 3, totalPaisa: 4_500 },
      { status: 'PACKED', count: 1, totalPaisa: 1_000 },
      { status: 'ASSIGNED', count: 1, totalPaisa: 1_000 },
      { status: 'DELIVERED', count: 4, totalPaisa: 8_000 },
      { status: 'CANCELLED', count: 2, totalPaisa: 2_000 },
      { status: 'REFUNDED', count: 1, totalPaisa: 1_000 },
    ]);

    expect(result).toEqual({
      total: 15,
      open: 8,
      unaccepted: 2,
      preparing: 4,
      readyToDispatch: 1,
      inDelivery: 1,
      delivered: 4,
      cancelled: 2,
      revenuePaisa: 18_000,
      avgOrderPaisa: 1_500,
    });
  });

  it('calculates local midnight using the outlet IANA timezone across UTC offsets and DST', () => {
    const instant = new Date('2026-11-18T04:30:00.000Z').getTime();
    expect(startOfLocalDay(instant, 'Asia/Kolkata').toISOString()).toBe('2026-11-17T18:30:00.000Z');
    expect(startOfLocalDay(instant, 'UTC').toISOString()).toBe('2026-11-18T00:00:00.000Z');

    // New York changes its UTC offset in 2026; local midnight must still be
    // the first instant of each local calendar day, not UTC midnight.
    expect(startOfLocalDay(Date.parse('2026-03-08T16:00:00.000Z'), 'America/New_York').toISOString())
      .toBe('2026-03-08T05:00:00.000Z');
    expect(startOfLocalDay(Date.parse('2026-11-01T17:00:00.000Z'), 'America/New_York').toISOString())
      .toBe('2026-11-01T04:00:00.000Z');
  });

  it('excludes SETTLED orders whose payment ledger confirms a refund from daily revenue and AOV', () => {
    const result = buildTodayOpsSummary(
      [
        { status: 'SETTLED', count: 1, totalPaisa: 5_000 },
        { status: 'SETTLED', count: 2, totalPaisa: 7_000 },
        { status: 'CANCELLED', count: 1, totalPaisa: 2_000 },
      ],
      { settledCount: 2, settledTotalPaisa: 7_000 },
    );
    expect(result.total).toBe(4);
    expect(result.cancelled).toBe(1);
    expect(result.revenuePaisa).toBe(5_000);
    expect(result.avgOrderPaisa).toBe(5_000);
  });

  it('uses an aggregate override rather than the incomplete historical row sample', () => {
    const todayOps = buildTodayOpsSummary([
      { status: 'DELIVERED', count: 250, totalPaisa: 250_000 },
    ]);
    const report = buildStoreReport(
      [{ status: 'DELIVERED', totalPaisa: 100, createdAt: new Date(NOW) }],
      NOW,
      7,
      new Set(),
      todayOps,
    );
    expect(report.todayOps.total).toBe(250);
    expect(report.todayOps.revenuePaisa).toBe(250_000);
  });
});
