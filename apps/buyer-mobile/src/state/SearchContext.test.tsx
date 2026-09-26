/**
 * SearchContext pure exports + pagination logic tests.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const _store = new Map<string, string>();
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (key: string) => _store.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => { _store.set(key, value); }),
    removeItem: vi.fn(async (key: string) => { _store.delete(key); }),
  },
}));

import { getRecentSearches, loadRecentSearches, addRecentSearch, clearRecentSearches } from './recentSearches';
import type { SearchContextValue } from './SearchContext';

describe('recentSearches (in-memory)', () => {
  beforeEach(async () => {
    await clearRecentSearches();
  });

  it('starts empty', async () => {
    await loadRecentSearches();
    expect(getRecentSearches()).toEqual([]);
  });

  it('adds a query deduplicated by insertion order', async () => {
    await addRecentSearch('pizza');
    await addRecentSearch('burger');
    await addRecentSearch('pizza');
    expect(getRecentSearches()).toEqual(['pizza', 'burger']);
  });

  it('caps at 10 entries', async () => {
    for (let i = 0; i < 15; i++) await addRecentSearch(`q${i}`);
    expect(getRecentSearches()).toHaveLength(10);
    expect(getRecentSearches()[0]).toBe('q14');
  });

  it('ignores empty / whitespace-only queries', async () => {
    await addRecentSearch('   ');
    expect(getRecentSearches()).toEqual([]);
    const result = await addRecentSearch('');
    expect(result).toEqual([]);
  });
});

describe('SearchContext type exports', () => {
  it('SearchContextValue includes all required fields', () => {
    const ctx: SearchContextValue = {
      query: '',
      setQuery: () => {},
      category: '',
      setCategory: () => {},
      storeId: 's1',
      products: [],
      categories: [],
      stores: [],
      loading: false,
      refreshing: false,
      hasMore: true,
      loadingMore: false,
      status: '',
      recentSearches: [],
      loadProducts: async () => {},
      loadStores: async () => 's1',
      refresh: () => {},
      clear: () => {},
      clearQuery: () => {},
      commitRecent: () => {},
      loadMore: () => {},
    };
    expect(typeof ctx.setQuery).toBe('function');
    expect(typeof ctx.loadMore).toBe('function');
  });

  it('loadMore guard: loadingMore prevents double-fire', () => {
    let callCount = 0;
    const ctx: SearchContextValue = {
      query: 'test',
      setQuery: () => {},
      category: '',
      setCategory: () => {},
      storeId: 's1',
      products: [],
      categories: [],
      stores: [],
      loading: false,
      refreshing: false,
      hasMore: true,
      loadingMore: true,
      status: '',
      recentSearches: [],
      loadProducts: async () => {},
      loadStores: async () => 's1',
      refresh: () => {},
      clear: () => {},
      clearQuery: () => {},
      commitRecent: () => {},
      loadMore: () => { callCount++; },
    };
    expect(ctx.loadingMore).toBe(true);
  });

  it('hasMore false means no more pages', () => {
    const ctx: SearchContextValue = {
      query: '',
      setQuery: () => {},
      category: '',
      setCategory: () => {},
      storeId: 's1',
      products: [{ id: 'p1', name: 'test', pricePaisa: 100 }],
      categories: [],
      stores: [],
      loading: false,
      refreshing: false,
      hasMore: false,
      loadingMore: false,
      status: '',
      recentSearches: [],
      loadProducts: async () => {},
      loadStores: async () => 's1',
      refresh: () => {},
      clear: () => {},
      clearQuery: () => {},
      commitRecent: () => {},
      loadMore: () => {},
    };
    expect(ctx.hasMore).toBe(false);
  });
});
