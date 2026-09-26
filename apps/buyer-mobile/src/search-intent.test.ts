import { describe, it, expect } from 'vitest';
import { parseSearchIntent, parseShoppingList, normalizeLexicon, intentSummary } from './search-intent';

describe('parseSearchIntent', () => {
  it('extracts budget', () => {
    expect(parseSearchIntent('dinner under 300').budgetPaisa).toBe(30000);
  });

  it('maps Hindi/Hinglish rice', () => {
    expect(normalizeLexicon('chawal')).toBe('rice');
    expect(normalizeLexicon('चावल')).toBe('rice');
    expect(normalizeLexicon('chaval')).toBe('rice');
    expect(normalizeLexicon('chaawal')).toBe('rice');
    expect(normalizeLexicon('चउर')).toBe('rice');
  });

  it('maps doodh to milk', () => {
    expect(parseSearchIntent('doodh').text).toBe('milk');
  });
});

describe('parseShoppingList', () => {
  it('splits Hinglish grocery list', () => {
    const items = parseShoppingList('2 kilo chawal, 1 litre sarson tel, aadha kilo paneer aur Maggi');
    expect(items.map((i) => i.text)).toEqual(['rice', 'mustard oil', 'paneer', 'maggi']);
    expect(items[0].qty).toBe(2);
    expect(items[2].qty).toBe(0.5);
  });

  it('single term is not a list', () => {
    expect(parseShoppingList('milk')).toEqual([]);
  });
});

describe('intentSummary', () => {
  it('joins parts', () => {
    expect(intentSummary(parseSearchIntent('veg dinner under 200'))).toContain('under ₹200');
  });
});
