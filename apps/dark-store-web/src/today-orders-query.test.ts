import { describe, expect, it } from 'vitest';
import { todayOrdersQuery } from './today-orders-query.js';

describe('todayOrdersQuery', () => {
  it('requests store-wide daily totals without order-screen filters', () => {
    expect(todayOrdersQuery({
      since: '2026-11-17T00:00:00.000+05:30',
      until: '2026-11-18T00:00:00.000+05:30',
    })).toEqual({
      since: '2026-11-17T00:00:00.000+05:30',
      until: '2026-11-18T00:00:00.000+05:30',
      limit: 200,
    });
  });
});
