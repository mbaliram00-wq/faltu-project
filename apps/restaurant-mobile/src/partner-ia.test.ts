import { describe, expect, it } from 'vitest';
import {
  BUSINESS_TABS,
  FEATURE_TILES,
  RATING_RANGES,
  ratingsInRange,
  splitDishRatings,
} from './partner-ia.js';

describe('Faltu partner home IA', () => {
  it('keeps the Business card tabs and Faltu feature shortcuts', () => {
    expect(BUSINESS_TABS.map((t) => t.label)).toEqual(['Sales', 'Feedback', 'Customers']);
    expect(FEATURE_TILES[0]?.label).toBe('Customer\nRatings');
    expect(FEATURE_TILES[1]?.label).toBe('Business\nInsights');
    expect(FEATURE_TILES[1]?.badge).toBe('NEW');
  });

  it('only lists Faltu shortcuts that have a real surface behind them', () => {
    // Faltu has no Restaurant Services or discount builder,
    // so a tile must never point at something else.
    const ids = FEATURE_TILES.map((t) => t.id);
    expect(ids).toEqual(['ratings', 'growth', 'ads', 'payouts', 'help', 'past']);
    expect(ids).not.toContain('services');
    expect(ids).not.toContain('discounts');
  });

  it('uses icon names the icon set actually ships', () => {
    // 'megaphone' is not a Feather glyph — it rendered as "?".
    for (const t of FEATURE_TILES) expect(t.icon).not.toBe('megaphone');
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
  it('uses familiar reporting range labels', () => {
    expect(RATING_RANGES.map((r) => r.label)).toEqual(['This week', 'Last week', 'This month']);
  });
});
