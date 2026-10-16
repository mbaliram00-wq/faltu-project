import { describe, expect, it } from 'vitest';
import { buildStoreReport } from './report.js';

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
