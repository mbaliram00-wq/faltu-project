import { describe, it, expect } from 'vitest';
import { searchScreen, SEARCH_DEBOUNCE_MS } from './search-screen.js';

describe('S1.5 — search screen', () => {
  it('returns the empty prompt until the query reaches the minimum length', () => {
    const s = searchScreen('dishes', 'a', []);
    expect(s.hasResults).toBe(false);
    expect(s.statusText).toBe('Type to search');
    expect(s.suggestions).toEqual([]);
  });

  it('returns a no-results message when the index returns nothing', () => {
    const s = searchScreen('restaurants', 'momos', []);
    expect(s.hasResults).toBe(false);
    expect(s.statusText).toBe('No restaurants found for "momos"');
  });

  it('returns typed suggestions with the mode stamped on each hit', () => {
    const s = searchScreen('dishes', 'butter', [
      { id: 'p1', name: 'Amul Butter 500g' },
      { id: 'p2', name: 'Salted Butter 100g' },
    ]);
    expect(s.hasResults).toBe(true);
    expect(s.statusText).toBe('2 dishes found');
    expect(s.suggestions.map((x) => x.kind)).toEqual(['dish', 'dish']);
    expect(s.suggestions[0]?.id).toBe('p1');
  });

  it('exposes the debounce hint so the consumer does not pick a magic number', () => {
    expect(SEARCH_DEBOUNCE_MS).toBe(250);
  });
});
