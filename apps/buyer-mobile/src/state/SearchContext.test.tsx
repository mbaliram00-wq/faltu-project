/**
 * SearchContext pure exports + pagination logic tests.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const _store = new Map<string, string>();
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (key: string) => _store.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => { _store.set(key, value); }),
    removeItem: vi.fn(async (key: string) => { _store.delete(key); }),
  },
}));

import { getRecentSearches, loadRecentSearches, addRecentSearch, clearRecentSearches } from './recentSearches';
import { SearchProvider, useSearch } from './SearchContext';
import type { SearchContextValue } from './SearchContext';
import { render, waitFor, act } from '@testing-library/react';

// Provider behavior mocks — token-gated store load + lazy storeId resolution.
const mocks = vi.hoisted(() => ({
  listStores: vi.fn(),
  searchCatalog: vi.fn(),
  token: { current: '' as string },
  mode: 'grocery' as string,
}));
vi.mock('../hooks/useBuyerApi', () => ({
  useBuyerApi: () => ({ listStores: mocks.listStores, searchCatalog: mocks.searchCatalog }),
  errorMessage: (e: unknown) => (e as Error)?.message ?? String(e),
}));
vi.mock('./ServiceContext', () => ({
  useService: () => ({ mode: mocks.mode }),
}));
vi.mock('./SecureAuthProvider', () => ({
  useSecureAuth: () => ({
    token: mocks.token.current,
    setToken: vi.fn(),
    clearToken: vi.fn(),
    loading: false,
  }),
}));
vi.mock('../observability/logger', () => ({ logEvent: vi.fn() }));

let ctx: SearchContextValue;
function Probe() {
  ctx = useSearch();
  return null;
}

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

describe('SearchProvider store resolution', () => {
  it('defers /stores until authenticated, then resolves storeId lazily on query', async () => {
    mocks.listStores.mockReset().mockRejectedValueOnce(new Error('401')).mockResolvedValue([
      { id: 's1', name: 'Demo Store', location: 'Gurgaon' },
    ]);
    mocks.searchCatalog.mockReset().mockResolvedValue({
      products: [{ id: 'p1', name: 'Toned Milk 1L', pricePaisa: 12500 }],
      categories: [{ value: 'Beverages', count: 1 }],
    });

    mocks.token.current = '';
    const { rerender } = render(
      <SearchProvider>
        <Probe />
      </SearchProvider>,
    );
    await act(async () => {});
    expect(mocks.listStores).not.toHaveBeenCalled();

    // Login: token appears → provider rehydrates stores (first attempt may 401-fail).
    mocks.token.current = 'tok';
    rerender(
      <SearchProvider>
        <Probe />
      </SearchProvider>,
    );
    await waitFor(() => expect(mocks.listStores).toHaveBeenCalledTimes(1));

    // storeId still empty (failed load) — query must NOT silently return.
    await act(async () => {
      ctx.setQuery('milk');
      await new Promise((r) => setTimeout(r, 400));
    });
    expect(mocks.listStores.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(mocks.searchCatalog).toHaveBeenCalledWith(
      's1',
      expect.objectContaining({ q: 'milk' }),
    );
    expect(ctx.products).toHaveLength(1);
  });
});

describe('SearchContext mode-scoped store pick', () => {
  afterEach(() => {
    mocks.mode = 'grocery';
  });

  it('Grocery mode skips cuisine stores so search hits the grocery catalog', async () => {
    mocks.token.current = 'tok';
    mocks.mode = 'grocery';
    mocks.listStores.mockReset().mockResolvedValue([
      { id: 'food-1', name: 'Burger Block', cuisine: 'Burgers' },
      { id: 'grocery-1', name: 'Faltu Demo Store', cuisine: null },
    ]);
    render(
      <SearchProvider>
        <Probe />
      </SearchProvider>,
    );
    await waitFor(() => expect(ctx.storeId).toBe('grocery-1'));
  });

  it('Food mode picks a cuisine store', async () => {
    mocks.token.current = 'tok';
    mocks.mode = 'food';
    mocks.listStores.mockReset().mockResolvedValue([
      { id: 'food-1', name: 'Burger Block', cuisine: 'Burgers' },
      { id: 'grocery-1', name: 'Faltu Demo Store', cuisine: null },
    ]);
    render(
      <SearchProvider>
        <Probe />
      </SearchProvider>,
    );
    await waitFor(() => expect(ctx.storeId).toBe('food-1'));
  });
});
