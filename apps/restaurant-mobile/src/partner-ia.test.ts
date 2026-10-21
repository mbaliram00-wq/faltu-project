import { describe, expect, it } from 'vitest';
import {
  BUSINESS_TABS,
  FEATURE_TILES,
  RATING_RANGES,
  ratingsInRange,
  splitDishRatings,
} from './partner-ia.js';

describe('Swiggy home IA', () => {
  it('keeps the Business card tabs and the eight feature tiles', () => {
    expect(BUSINESS_TABS.map((t) => t.label)).toEqual(['Sales', 'Feedback', 'Customers']);
    expect(FEATURE_TILES).toHaveLength(8);
    expect(FEATURE_TILES[0]?.label).toBe('Customer\nRatings');
    expect(FEATURE_TILES[1]?.badge).toBe('NEW');
  });
});

describe('splitDishRatings', () => {
  const dishes = [
    { productId: '1', name: 'Gulati kebab', avg: 2.3, orders: 12 },
    { productId: '2', name: 'Chole Bhature', avg: 4.1, orders: 30 },
    { productId: '3', name: 'Filter Coffee', avg: 3.7, orders: 9 },
    { productId: '4', name: 'Unrated dish', avg: null, orders: 0 },
  ];

  it('puts the worst first and the best first, skipping unrated dishes', () => {
    const { low, top } = splitDishRatings(dishes, 2);
    expect(low.map((d) => d.name)).toEqual(['Gulati kebab', 'Filter Coffee']);
    expect(top.map((d) => d.name)).toEqual(['Chole Bhature', 'Filter Coffee']);
    expect([...low, ...top].every((d) => d.name !== 'Unrated dish')).toBe(true);
  });

  it('is empty when nothing is rated', () => {
    expect(splitDishRatings([]).low).toEqual([]);
  });
});

describe('ratingsInRange', () => {
  const now = Date.parse('2026-10-20T00:00:00.000Z');
  const day = 86_400_000;
  const ratings = [
    { createdAt: new Date(now - 2 * day).toISOString() },
    { createdAt: new Date(now - 10 * day).toISOString() },
    { createdAt: new Date(now - 40 * day).toISOString() },
  ];

  it('windows the ratings by range', () => {
    expect(ratingsInRange(ratings, 'week', now)).toHaveLength(1);
    expect(ratingsInRange(ratings, 'lastweek', now)).toHaveLength(1);
    expect(ratingsInRange(ratings, 'month', now)).toHaveLength(2);
  });

  it('drops ratings without a timestamp', () => {
    expect(ratingsInRange([{ createdAt: null }], 'month', now)).toHaveLength(0);
  });
});

describe('rating ranges', () => {
  it('matches Swiggy’s wording', () => {
    expect(RATING_RANGES.map((r) => r.label)).toEqual(['This week', 'Last week', 'This month']);
  });
});
