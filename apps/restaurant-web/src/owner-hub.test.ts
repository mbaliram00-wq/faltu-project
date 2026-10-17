import { describe, it, expect } from 'vitest';

// Owner's Hub math — mirrors packages/modules/order/src/report.ts.
// Self-contained: does NOT import the TS module (Vite test runner can't resolve .ts from node_modules).
// If buildStoreReport changes, update these expectations.

const DAY_MS = 86_400_000;
const H = 3_600_000;

interface Row { id: string; status: string; totalPaisa: number; createdAt: Date }
interface Bucket { salesPaisa: number; orders: number; cancelled: number }

function buildStoreReport(rows: Row[], nowMs: number, days: number, refundedOrderIds: ReadonlySet<string> = new Set()) {
  const dayCount = Number.isInteger(days) && days > 0 ? days : 7;
  const todayStart = new Date(nowMs);
  todayStart.setHours(0, 0, 0, 0);
  const todayMs = todayStart.getTime();
  const windowStart = todayMs - (dayCount - 1) * DAY_MS;
  const prevStart = windowStart - dayCount * DAY_MS;
  const empty = (): Bucket => ({ salesPaisa: 0, orders: 0, cancelled: 0 });
  const today = empty(), window = empty();
  const prevWindow = { salesPaisa: 0, orders: 0 };
  const byHour = Array.from({ length: 24 }, () => 0);
  const byDay = Array.from({ length: dayCount }, () => 0);
  const prevByDay = Array.from({ length: dayCount }, () => 0);
  for (const row of rows) {
    const ts = row.createdAt.getTime();
    const refunded = refundedOrderIds.has(row.id);
    const done = ['DELIVERED', 'SETTLED', 'COMPLETED'].includes(row.status) && !refunded;
    const isCancelled = ['CANCELLED', 'REFUNDED', 'FAILED_DELIVERY', 'RETURNED', 'REJECTED'].includes(row.status) || refunded;
    if (ts >= windowStart) {
      if (done) {
        window.salesPaisa += row.totalPaisa; window.orders++;
        const d = Math.floor((ts - windowStart) / DAY_MS);
        if (d >= 0 && d < dayCount) byDay[d] += row.totalPaisa;
        if (ts >= todayMs) { today.salesPaisa += row.totalPaisa; today.orders++; byHour[new Date(ts).getHours()] += row.totalPaisa; }
      } else if (isCancelled) { window.cancelled++; if (ts >= todayMs) today.cancelled++; }
    } else if (ts >= prevStart && done) {
      prevWindow.salesPaisa += row.totalPaisa; prevWindow.orders++;
      const d = Math.floor((ts - prevStart) / DAY_MS);
      if (d >= 0 && d < dayCount) prevByDay[d] += row.totalPaisa;
    }
  }
  return { windowDays: dayCount, today, window, prevWindow, byHour, byDay, prevByDay };
}

const now = new Date(); now.setHours(12, 0, 0, 0);
const todayMs = now.getTime();

const rows: Row[] = [
  { id: 'o1', status: 'DELIVERED', totalPaisa: 25000, createdAt: new Date(todayMs - 2 * H) },
  { id: 'o2', status: 'DELIVERED', totalPaisa: 15000, createdAt: new Date(todayMs - 1 * H) },
  { id: 'o3', status: 'CANCELLED', totalPaisa: 8000, createdAt: new Date(todayMs - 3 * H) },
  { id: 'o4', status: 'COMPLETED', totalPaisa: 40000, createdAt: new Date(todayMs - DAY_MS - 2 * H) },
  { id: 'o5', status: 'SETTLED', totalPaisa: 50000, createdAt: new Date(todayMs - 3 * DAY_MS - H) },
  { id: 'o6', status: 'DELIVERED', totalPaisa: 30000, createdAt: new Date(todayMs - 8 * DAY_MS - H) },
  { id: 'o7', status: 'DELIVERED', totalPaisa: 20000, createdAt: new Date(todayMs - 9 * DAY_MS - H) },
];

describe('Owner\'s Hub math', () => {
  it('excludes refunded orders from sales', () => {
    const r = buildStoreReport(rows, todayMs, 7, new Set(['o5']));
    expect(r.window.salesPaisa).toBe(80000); // 25000+15000+40000 (o5 refunded excluded)
    expect(r.window.orders).toBe(3);
  });

  it('counts cancelled separately', () => {
    const r = buildStoreReport(rows, todayMs, 7, new Set(['o5']));
    expect(r.window.cancelled).toBe(2); // o3 CANCELLED + o5 refunded
    expect(r.today.cancelled).toBe(1); // o3 only (o5 is 3 days ago)
  });

  it('today bucket is correct', () => {
    const r = buildStoreReport(rows, todayMs, 7, new Set(['o5']));
    expect(r.today.salesPaisa).toBe(40000);
    expect(r.today.orders).toBe(2);
  });

  it('previous window for delta', () => {
    const r = buildStoreReport(rows, todayMs, 7, new Set(['o5']));
    expect(r.prevWindow.salesPaisa).toBe(50000); // 30000+20000
    expect(r.prevWindow.orders).toBe(2);
  });

  it('byHour tracks per-hour sales today', () => {
    const r = buildStoreReport(rows, todayMs, 7, new Set(['o5']));
    expect(r.byHour[9]).toBe(0); // o3 cancelled — doesn't add to sales
    expect(r.byHour[10]).toBe(25000); // o1
    expect(r.byHour[11]).toBe(15000); // o2
  });

  it('byDay sums to window total', () => {
    const r = buildStoreReport(rows, todayMs, 7, new Set(['o5']));
    expect(r.byDay.reduce((a, b) => a + b, 0)).toBe(80000);
    expect(r.prevByDay.reduce((a, b) => a + b, 0)).toBe(50000);
  });

  it('all money is integer paisa', () => {
    const r = buildStoreReport(rows, todayMs, 7, new Set(['o5']));
    expect(Number.isInteger(r.window.salesPaisa)).toBe(true);
    expect(Number.isInteger(r.today.salesPaisa)).toBe(true);
    expect(Number.isInteger(r.prevWindow.salesPaisa)).toBe(true);
  });
});

// Seed dishes for menu display — used by dev scripts / mock data
export const seedDishes = [
  { name: 'Paneer Tikka', category: 'starters', pricePaisa: 22000, listed: true, spiceLevel: 'medium', meatType: 'paneer', veg: true },
  { name: 'Butter Chicken', category: 'mains', pricePaisa: 32000, listed: true, spiceLevel: 'medium', meatType: 'chicken', veg: false },
  { name: 'Dal Makhani', category: 'mains', pricePaisa: 18000, listed: true, spiceLevel: 'mild', meatType: 'other', veg: true },
  { name: 'Garlic Naan', category: 'breads', pricePaisa: 6000, listed: true, spiceLevel: null, meatType: 'other', veg: true },
  { name: 'Gulab Jamun', category: 'desserts', pricePaisa: 8000, listed: false, spiceLevel: null, meatType: 'other', veg: true },
];
