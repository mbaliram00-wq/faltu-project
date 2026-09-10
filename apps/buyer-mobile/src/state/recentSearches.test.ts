/**
 * RecentSearches unit tests.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

const _store = new Map<string, string>();
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (key: string) => _store.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => { _store.set(key, value); }),
    removeItem: vi.fn(async (key: string) => { _store.delete(key); }),
  },
}));

import { getRecentSearches, loadRecentSearches, addRecentSearch, clearRecentSearches } from './recentSearches';

describe('recentSearches', () => {
  beforeEach(async () => {
    await clearRecentSearches();
  });

  it('starts empty', async () => {
    await loadRecentSearches();
    expect(getRecentSearches()).toEqual([]);
  });

  it('adds a query', async () => {
    const result = await addRecentSearch('pizza');
    expect(result).toEqual(['pizza']);
    expect(getRecentSearches()).toEqual(['pizza']);
  });

  it('deduplicates by insertion order', async () => {
    await addRecentSearch('pizza');
    await addRecentSearch('burger');
    await addRecentSearch('pizza');
    expect(getRecentSearches()).toEqual(['pizza', 'burger']);
  });

  it('caps at 10', async () => {
    for (let i = 0; i < 15; i++) await addRecentSearch(`query${i}`);
    expect(getRecentSearches().length).toBe(10);
    expect(getRecentSearches()[0]).toBe('query14');
  });

  it('trims whitespace', async () => {
    await addRecentSearch('  pizza  ');
    expect(getRecentSearches()).toEqual(['pizza']);
  });

  it('ignores empty queries', async () => {
    const result = await addRecentSearch('   ');
    expect(result).toEqual([]);
    expect(getRecentSearches()).toEqual([]);
  });
});
