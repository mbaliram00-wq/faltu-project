import { describe, expect, it } from 'vitest';
import type { Order } from '@faltu/api-client';
import {
  bucketByDay,
  dayLabel,
  inPeriod,
  periodDays,
  periodKind,
  periodLabel,
  periodSnapshot,
  periodStart,
} from './analytics';

// Local noon so day bucketing is unambiguous regardless of the runner's zone.
const NOW = new Date(2026, 8, 20, 12, 0, 0).getTime();

function order(over: Partial<Order>): Order {
  return {
    id: 'o1',
    userId: 'u1',
    storeId: 's1',
    status: 'DELIVERED',
    totalPaisa: 10000,
    createdAt: new Date(2026, 8, 20, 10, 0, 0).toISOString(),
    ...over,
  };
}

const at = (y: number, m: number, d: number, h = 10) => new Date(y, m - 1, d, h, 0, 0).toISOString();

describe('period metadata', () => {
  it('labels periods', () => {
    expect(periodLabel('TODAY')).toBe('Today');
    expect(periodLabel('7D')).toBe('7 days');
    expect(periodLabel('30D')).toBe('30 days');
  });

  it('marks today as current and longer ranges as historical', () => {
    expect(periodKind('TODAY')).toBe('CURRENT');
    expect(periodKind('7D')).toBe('HISTORICAL');
    expect(periodKind('30D')).toBe('HISTORICAL');
  });

  it('counts days inclusively', () => {
    expect(periodDays('TODAY')).toBe(1);
    expect(periodDays('7D')).toBe(7);
    expect(periodDays('30D')).toBe(30);
  });
});

describe('periodStart', () => {
  it('starts at local midnight today for TODAY', () => {
    expect(periodStart('TODAY', NOW)).toBe(new Date(2026, 8, 20, 0, 0, 0, 0).getTime());
  });

  it('spans 7 inclusive days for 7D', () => {
    expect(periodStart('7D', NOW)).toBe(new Date(2026, 8, 14, 0, 0, 0, 0).getTime());
  });

  it('spans 30 inclusive days for 30D', () => {
    expect(periodStart('30D', NOW)).toBe(new Date(2026, 7, 22, 0, 0, 0, 0).getTime());
  });
});

describe('inPeriod', () => {
  it('includes an order from earlier today', () => {
    expect(inPeriod(order({ createdAt: at(2026, 9, 20, 9) }), 'TODAY', NOW)).toBe(true);
  });

  it('excludes yesterday from TODAY but includes it in 7D', () => {
    const yesterday = order({ createdAt: at(2026, 9, 19) });
    expect(inPeriod(yesterday, 'TODAY', NOW)).toBe(false);
    expect(inPeriod(yesterday, '7D', NOW)).toBe(true);
  });

  it('excludes a future timestamp and an invalid date', () => {
    expect(inPeriod(order({ createdAt: new Date(NOW + 60_000).toISOString() }), 'TODAY', NOW)).toBe(false);
    expect(inPeriod(order({ createdAt: 'nonsense' }), 'TODAY', NOW)).toBe(false);
  });

  it('excludes an order older than the 30-day window', () => {
    expect(inPeriod(order({ createdAt: at(2026, 6, 1) }), '30D', NOW)).toBe(false);
  });
});

describe('periodSnapshot', () => {
  const orders = [
    order({ id: 'a', createdAt: at(2026, 9, 20, 9), totalPaisa: 20000, status: 'DELIVERED' }),
    order({ id: 'b', createdAt: at(2026, 9, 20, 11), totalPaisa: 10000, status: 'CANCELLED' }),
    order({ id: 'c', createdAt: at(2026, 9, 18), totalPaisa: 30000, status: 'DELIVERED' }),
  ];

  it('summarises today only', () => {
    const s = periodSnapshot(orders, 'TODAY', NOW);
    expect(s.orders).toBe(2);
    expect(s.salesPaisa).toBe(30000);
    expect(s.avgOrderPaisa).toBe(15000);
    expect(s.kind).toBe('CURRENT');
  });

  it('summarises the trailing week and marks it historical', () => {
    const s = periodSnapshot(orders, '7D', NOW);
    expect(s.orders).toBe(3);
    expect(s.salesPaisa).toBe(60000);
    expect(s.kind).toBe('HISTORICAL');
  });

  it('counts only fulfilled orders as completed, not cancellations', () => {
    const s = periodSnapshot(orders, 'TODAY', NOW);
    expect(s.completed).toBe(1);
    expect(s.cancelled).toBe(1);
    expect(s.closed).toBe(2);
    expect(s.completionRate).toBe(50);
  });

  it('excludes in-flight orders from the completion rate', () => {
    const s = periodSnapshot(
      [
        order({ id: 'done', status: 'DELIVERED', createdAt: at(2026, 9, 20, 9) }),
        order({ id: 'live', status: 'PICKING', createdAt: at(2026, 9, 20, 10) }),
      ],
      'TODAY',
      NOW,
    );
    expect(s.orders).toBe(2);
    expect(s.completionRate).toBe(100);
  });

  it('never divides by zero', () => {
    const s = periodSnapshot([], 'TODAY', NOW);
    expect(s.avgOrderPaisa).toBe(0);
    expect(s.completionRate).toBe(0);
  });
});

describe('bucketByDay', () => {
  it('returns one bucket per day, oldest first, including empty days', () => {
    const buckets = bucketByDay([order({ createdAt: at(2026, 9, 20, 9) })], '7D', NOW);
    expect(buckets).toHaveLength(7);
    expect(buckets[0]?.day).toBe('2026-09-14');
    expect(buckets[6]?.day).toBe('2026-09-20');
    expect(buckets.filter((b) => b.orders === 0)).toHaveLength(6);
    expect(buckets[6]?.orders).toBe(1);
  });

  it('sums sales per day', () => {
    const buckets = bucketByDay(
      [
        order({ createdAt: at(2026, 9, 20, 9), totalPaisa: 5000 }),
        order({ createdAt: at(2026, 9, 20, 11), totalPaisa: 7000 }),
      ],
      'TODAY',
      NOW,
    );
    expect(buckets).toHaveLength(1);
    expect(buckets[0]?.orders).toBe(2);
    expect(buckets[0]?.salesPaisa).toBe(12000);
  });

  it('ignores orders outside the window and future timestamps', () => {
    const buckets = bucketByDay(
      [
        order({ createdAt: at(2026, 1, 1) }),
        order({ createdAt: new Date(NOW + 86_400_000).toISOString() }),
      ],
      '7D',
      NOW,
    );
    expect(buckets.reduce((n, b) => n + b.orders, 0)).toBe(0);
  });
});

describe('dayLabel', () => {
  it('renders a short human label', () => {
    expect(dayLabel('2026-09-20')).toMatch(/20/);
    expect(dayLabel('nonsense')).toBe('nonsense');
  });
});
