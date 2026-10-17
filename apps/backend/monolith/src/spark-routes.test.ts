import { describe, expect, it } from 'vitest';
import { sparkDeterministicAnswer, sparkFacts, type SparkDeps, type SparkFacts } from './spark-routes.js';

const facts: SparkFacts = {
  windowDays: 7,
  salesPaisa: 450_000,
  orders: 40,
  cancelled: 4,
  prevSalesPaisa: 300_000,
  ratingAvg: 4.5,
  ratingCount: 12,
  topDish: { name: 'Butter Chicken', qty: 128 },
};

describe('sparkDeterministicAnswer', () => {
  it('revenue: window sales, order count, and honest delta vs the previous window', () => {
    const a = sparkDeterministicAnswer('how is my business this week?', facts);
    expect(a).toContain('₹4,500');
    expect(a).toContain('40 orders');
    expect(a).toContain('up 50%');
  });

  it('ratings: quotes the aggregate, singular-safe', () => {
    expect(sparkDeterministicAnswer('whats my rating?', facts)).toContain('4.5★ from 12 reviews');
    expect(
      sparkDeterministicAnswer('reviews?', { ...facts, ratingCount: 1, ratingAvg: 5 }),
    ).toContain('5.0★ from 1 review.');
  });

  it('cancelled: share of orders, guarded at zero orders', () => {
    expect(sparkDeterministicAnswer('cancellations?', facts)).toContain('4 of 40 orders');
    expect(sparkDeterministicAnswer('why cancelled?', { ...facts, orders: 0 })).toContain(
      'nothing to have cancelled',
    );
  });

  it('bestseller: name + units, honest when there is none', () => {
    expect(sparkDeterministicAnswer('top dish?', facts)).toContain('Butter Chicken — 128 units');
    expect(sparkDeterministicAnswer('best seller?', { ...facts, topDish: null })).toContain(
      'no bestseller',
    );
  });

  it('orders-only and unknown questions fall to grounded content, never improvisation', () => {
    expect(sparkDeterministicAnswer('order volume?', facts)).toContain('40 orders');
    const overview = sparkDeterministicAnswer('hello spark', facts);
    expect(overview).toContain('₹4,500');
    expect(overview).toContain('4 cancelled');
  });
});

describe('sparkFacts', () => {
  it('folds report + rating + bestseller into plain facts; failed deps stay zeroed, never throw', async () => {
    const deps: SparkDeps = {
      report: async () => ({
        windowDays: 7,
        today: { salesPaisa: 10_000, orders: 1, cancelled: 0 },
        window: { salesPaisa: 450_000, orders: 40, cancelled: 4 },
        prevWindow: { salesPaisa: 300_000, orders: 30 },
        byHour: [],
      }),
      ratingSummary: async () => ({ average: 4.5, count: 12, sum: 54, storeId: 's' }),
      topDishes: async () => [{ name: 'Butter Chicken', qty: 128 }],
      gateway: { generate: async () => ({ text: 'should not be called', degraded: false }) },
      llmEnabled: false,
    };
    const f = await sparkFacts('s', deps);
    expect(f.salesPaisa).toBe(450_000);
    expect(f.prevSalesPaisa).toBe(300_000);
    expect(f.ratingAvg).toBe(4.5);
    expect(f.topDish?.qty).toBe(128);

    const broken: SparkDeps = {
      ...deps,
      report: async () => {
        throw new Error('boom');
      },
      ratingSummary: async () => {
        throw new Error('boom');
      },
      topDishes: async () => {
        throw new Error('boom');
      },
    };
    const z = await sparkFacts('s', broken);
    expect(z.salesPaisa).toBe(0);
    expect(z.ratingCount).toBe(0);
    expect(z.topDish).toBeNull();
  });
});
