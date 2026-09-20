import { describe, expect, it } from 'vitest';
import {
  LOW_STOCK_AT,
  matchesQuery,
  needsRestock,
  sortForRestock,
  stockBand,
  stockCounts,
  stockLabel,
} from './catalog';

describe('stockBand', () => {
  it('bands zero and negative as OUT', () => {
    expect(stockBand(0)).toBe('OUT');
    expect(stockBand(-3)).toBe('OUT');
    expect(stockBand(null)).toBe('OUT');
    expect(stockBand(undefined)).toBe('OUT');
  });

  it('bands low stock up to the threshold', () => {
    expect(stockBand(1)).toBe('LOW');
    expect(stockBand(LOW_STOCK_AT)).toBe('LOW');
  });

  it('bands above the threshold as OK', () => {
    expect(stockBand(LOW_STOCK_AT + 1)).toBe('OK');
    expect(stockBand(100)).toBe('OK');
  });
});

describe('stockLabel', () => {
  it('labels every band without claiming availability', () => {
    expect(stockLabel('OUT')).toBe('Out of stock');
    expect(stockLabel('LOW')).toBe('Low stock');
    expect(stockLabel('OK')).toBe('In stock');
  });
});

describe('sortForRestock', () => {
  const products = [
    { id: 'ok', name: 'Butter' },
    { id: 'out', name: 'Cheese' },
    { id: 'low', name: 'Milk' },
  ];
  const available = (id: string) => ({ ok: 50, out: 0, low: 2 })[id] ?? 0;

  it('puts out-of-stock first, then low, then healthy', () => {
    expect(sortForRestock(products, available).map((p) => p.id)).toEqual(['out', 'low', 'ok']);
  });

  it('breaks ties by name', () => {
    const two = [
      { id: 'z', name: 'Zucchini' },
      { id: 'a', name: 'Apple' },
    ];
    expect(sortForRestock(two, () => 10).map((p) => p.id)).toEqual(['a', 'z']);
  });

  it('does not mutate the input', () => {
    const input = [...products];
    sortForRestock(input, available);
    expect(input.map((p) => p.id)).toEqual(['ok', 'out', 'low']);
  });
});

describe('stockCounts', () => {
  it('counts each band', () => {
    const counts = stockCounts([{ id: 'a' }, { id: 'b' }, { id: 'c' }], (id) =>
      ({ a: 0, b: 3, c: 20 })[id] ?? 0,
    );
    expect(counts).toEqual({ total: 3, out: 1, low: 1, ok: 1 });
  });

  it('is all zeros for an empty catalogue', () => {
    expect(stockCounts([], () => 0)).toEqual({ total: 0, out: 0, low: 0, ok: 0 });
  });
});

describe('needsRestock', () => {
  const products = [{ id: 'ok' }, { id: 'out' }, { id: 'low' }];
  const available = (id: string) => ({ ok: 50, out: 0, low: 2 })[id] ?? 0;

  it('selects out-of-stock and low items only', () => {
    expect(needsRestock(products, available).map((p) => p.id)).toEqual(['out', 'low']);
  });

  it('is empty when everything is healthy', () => {
    expect(needsRestock(products, () => 99)).toEqual([]);
  });

  it('treats unknown stock as out of stock', () => {
    expect(needsRestock([{ id: 'missing' }], () => 0).map((p) => p.id)).toEqual(['missing']);
  });
});

describe('matchesQuery', () => {
  const item = { id: 'abc-123', name: 'Chicken Biryani', category: 'Mains' };

  it('matches everything for a blank query', () => {
    expect(matchesQuery(item, '')).toBe(true);
    expect(matchesQuery(item, '   ')).toBe(true);
  });

  it('matches name, category and id case-insensitively', () => {
    expect(matchesQuery(item, 'biryani')).toBe(true);
    expect(matchesQuery(item, 'MAINS')).toBe(true);
    expect(matchesQuery(item, 'abc-1')).toBe(true);
  });

  it('rejects a non-match', () => {
    expect(matchesQuery(item, 'pizza')).toBe(false);
  });

  it('tolerates missing optional fields', () => {
    expect(matchesQuery({ id: 'x' }, 'x')).toBe(true);
    expect(matchesQuery({ id: 'x' }, 'name')).toBe(false);
  });
});
