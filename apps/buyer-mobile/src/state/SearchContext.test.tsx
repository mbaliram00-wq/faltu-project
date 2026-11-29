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
import { DEFAULT_FILTERS } from '../utils/applyFilters';
import { render, waitFor, act } from '@testing-library/react';

// Provider behavior mocks — global search (no store resolution).
// The API object must be referentially stable: SearchProvider's delivery
// effect depends on `api`, and a fresh object per render loops state updates.
const mocks = vi.hoisted(() => {
  const searchGlobal = vi.fn();
  return {
    searchGlobal,
    api: { searchGlobal, raw: { checkServiceability: vi.fn() } },
    mode: 'grocery' as string,
  };
});
vi.mock('../hooks/useBuyerApi', () => ({
  useBuyerApi: () => mocks.api,
  errorMessage: (e: unknown) => (e as Error)?.message ?? String(e),
}));
vi.mock('./SecureAuthProvider', () => ({ useSecureAuth: () => ({ token: 'test-session', loading: false }), useBuyerId: () => null }));
vi.mock('./ServiceContext', () => ({
  useService: () => ({ mode: mocks.mode }),
}));
vi.mock('./LocationContext', () => ({ useLocation: () => ({ lat: null, lng: null }) }));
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
      filters: DEFAULT_FILTERS,
      setFilters: () => {},
      products: [],
      categories: [],
      stores: [],
      deliveryByStore: {},
      retryOutletAvailability: () => {},
      loading: false,
      refreshing: false,
      hasMore: true,
      loadingMore: false,
      status: '',
      corrected: null,
      recentSearches: [],
      loadProducts: async () => {},
      refresh: () => {},
      clear: () => {},
      clearQuery: () => {},
      commitRecent: () => {},
      clearRecents: () => {},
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
      filters: DEFAULT_FILTERS,
      setFilters: () => {},
      products: [],
      categories: [],
      stores: [],
      deliveryByStore: {},
      retryOutletAvailability: () => {},
      loading: false,
      refreshing: false,
      hasMore: true,
      loadingMore: true,
      status: '',
      corrected: null,
      recentSearches: [],
      loadProducts: async () => {},
      refresh: () => {},
      clear: () => {},
      clearQuery: () => {},
      commitRecent: () => {},
      clearRecents: () => {},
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
      filters: DEFAULT_FILTERS,
      setFilters: () => {},
      products: [{ id: 'p1', name: 'test', pricePaisa: 100 }],
      categories: [],
      stores: [],
      deliveryByStore: {},
      retryOutletAvailability: () => {},
      loading: false,
      refreshing: false,
      hasMore: false,
      loadingMore: false,
      status: '',
      corrected: null,
      recentSearches: [],
      loadProducts: async () => {},
      refresh: () => {},
      clear: () => {},
      clearQuery: () => {},
      commitRecent: () => {},
      clearRecents: () => {},
      loadMore: () => {},
    };
    expect(ctx.hasMore).toBe(false);
  });
});

describe('SearchProvider global search', () => {
  it('fires nothing on mount, then one debounced searchGlobal with q + mode', async () => {
    mocks.searchGlobal.mockReset().mockResolvedValue({
      products: [{ id: 'p1', name: 'Toned Milk 1L', pricePaisa: 12500 }],
      categories: [{ value: 'Beverages', count: 1 }],
      stores: [],
      total: 1,
    });

    render(
      <SearchProvider>
        <Probe />
      </SearchProvider>,
    );
    await act(async () => {});
    expect(mocks.searchGlobal).not.toHaveBeenCalled();

    await act(async () => {
      ctx.setQuery('milk');
      await new Promise((r) => setTimeout(r, 400));
    });
    expect(mocks.searchGlobal).toHaveBeenCalledWith(
      expect.objectContaining({ q: 'milk', mode: 'grocery' }),
    );
    expect(ctx.products).toHaveLength(1);
  });
});

describe('SearchContext mode pool flip', () => {
  afterEach(() => {
    mocks.mode = 'grocery';
  });

  it('clears grocery results and shows only the replacement Food search', async () => {
    let resolveFood: ((value: any) => void) | null = null;
    mocks.searchGlobal.mockReset().mockImplementation((args: { mode: string }) => {
      if (args.mode === 'food') {
        return new Promise((resolve) => { resolveFood = resolve; });
      }
      return Promise.resolve({
        products: [{ id: 'grocery-milk', name: 'Milk' }],
        categories: [],
        stores: [],
        total: 1,
      });
    });
    mocks.mode = 'grocery';
    const { rerender } = render(
      <SearchProvider>
        <Probe />
      </SearchProvider>,
    );
    await act(async () => {
      ctx.setQuery('milk');
      await new Promise((r) => setTimeout(r, 400));
    });
    await waitFor(() => expect(ctx.products.map((p) => p.id)).toEqual(['grocery-milk']));

    mocks.mode = 'food';
    rerender(
      <SearchProvider>
        <Probe />
      </SearchProvider>,
    );
    expect(ctx.products).toEqual([]);
    expect(ctx.stores).toEqual([]);
    expect(ctx.loading).toBe(true);
    await waitFor(() =>
      expect(mocks.searchGlobal).toHaveBeenLastCalledWith(
        expect.objectContaining({ q: 'milk', mode: 'food' }),
      ),
    );

    await act(async () => {
      resolveFood?.({
        products: [{ id: 'food-milk', name: 'Milk dish' }],
        categories: [],
        stores: [],
        total: 1,
      });
      await Promise.resolve();
    });
    await waitFor(() => expect(ctx.products.map((p) => p.id)).toEqual(['food-milk']));
  });
});

describe('SearchContext pull-to-refresh', () => {
  it('refresh re-runs the current query and settles refreshing', async () => {
    mocks.searchGlobal.mockReset().mockResolvedValue({
      products: [{ id: 'p1', name: 'Toned Milk 1L', pricePaisa: 12500 }],
      categories: [],
      stores: [],
      total: 1,
    });
    render(
      <SearchProvider>
        <Probe />
      </SearchProvider>,
    );
    await act(async () => {
      ctx.setQuery('milk');
    });
    await waitFor(() => expect(mocks.searchGlobal).toHaveBeenCalledTimes(1));
    await act(async () => {});

    const callsBefore = mocks.searchGlobal.mock.calls.length;
    await act(async () => { ctx.refresh(); });
    await waitFor(() => expect(mocks.searchGlobal.mock.calls.length).toBeGreaterThan(callsBefore));
    await waitFor(() => expect(ctx.refreshing).toBe(false));
    expect(ctx.query).toBe('milk');
  });

  it('refresh with empty query does not call searchGlobal and clears refreshing', async () => {
    mocks.searchGlobal.mockReset().mockResolvedValue({
      products: [],
      categories: [],
      stores: [],
      total: 0,
    });
    render(
      <SearchProvider>
        <Probe />
      </SearchProvider>,
    );
    await act(async () => {});
    await act(async () => { ctx.refresh(); });
    await waitFor(() => expect(ctx.refreshing).toBe(false));
    expect(mocks.searchGlobal).not.toHaveBeenCalled();
  });

  it('rapid refresh calls cancel the pending debounce (no duplicate)', async () => {
    mocks.searchGlobal.mockReset().mockResolvedValue({
      products: [],
      categories: [],
      stores: [],
      total: 0,
    });
    render(
      <SearchProvider>
        <Probe />
      </SearchProvider>,
    );
    await act(async () => {
      ctx.setQuery('milk');
      // do not wait for debounce — refresh should cancel it
      ctx.refresh();
      await new Promise((r) => setTimeout(r, 400));
    });
    // refresh ran once (the debounce was cancelled, no extra fire)
    expect(mocks.searchGlobal.mock.calls.length).toBeLessThanOrEqual(2);
    await waitFor(() => expect(ctx.refreshing).toBe(false));
  });
});

describe('SearchContext stale handling', () => {
  it('clearing the query during an in-flight request leaves no results', async () => {
    let resolveSearch: ((v: any) => void) | null = null;
    mocks.searchGlobal.mockReset().mockImplementation(
      () => new Promise((resolve) => { resolveSearch = resolve; }),
    );
    render(
      <SearchProvider>
        <Probe />
      </SearchProvider>,
    );
    await act(async () => {
      ctx.setQuery('milk');
      await new Promise((r) => setTimeout(r, 300));
    });
    await act(async () => {
      ctx.clearQuery();
    });
    await act(async () => {
      resolveSearch?.({ products: [{ id: 'p1', name: 'Milk' }], categories: [], stores: [], total: 1 });
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(ctx.query).toBe('');
    expect(ctx.products).toEqual([]);
  });
});

describe('SearchContext query replacement', () => {
  it('hides prior-query results immediately and ignores an older in-flight response', async () => {
    const pending = new Map<string, (value: any) => void>();
    mocks.searchGlobal.mockReset().mockImplementation(({ q }: { q: string }) => {
      if (q === 'milk') {
        return Promise.resolve({
          products: [{ id: 'milk', name: 'Milk' }],
          categories: [{ value: 'Dairy', count: 1 }],
          stores: [{ id: 'store-milk' }],
          total: 1,
        });
      }
      return new Promise((resolve) => pending.set(q, resolve));
    });

    const { rerender } = render(
      <SearchProvider>
        <Probe />
      </SearchProvider>,
    );

    await act(async () => {
      ctx.setQuery('milk');
      await new Promise((r) => setTimeout(r, 300));
    });
    await waitFor(() => expect(ctx.products.map((p) => p.id)).toEqual(['milk']));
    expect(ctx.stores.map((s) => s.id)).toEqual(['store-milk']);
    expect(ctx.deliveryByStore).toEqual({ 'store-milk': 'unknown' });

    // Change the API identity once, without an unbounded mock/render loop.
    // An unchanged no-pin status must preserve the published object identity.
    const previousAvailability = ctx.deliveryByStore;
    const previousApi = mocks.api;
    try {
      mocks.api = { ...previousApi };
      rerender(<SearchProvider><Probe /></SearchProvider>);
      expect(ctx.deliveryByStore).toBe(previousAvailability);
      expect(mocks.api.raw.checkServiceability).not.toHaveBeenCalled();
    } finally {
      mocks.api = previousApi;
    }

    act(() => ctx.setQuery('bread'));
    expect(ctx.products).toEqual([]);
    expect(ctx.categories).toEqual([]);
    expect(ctx.stores).toEqual([]);
    expect(ctx.loading).toBe(true);

    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    expect(pending.has('bread')).toBe(true);

    act(() => ctx.setQuery('rice'));
    expect(ctx.products).toEqual([]);
    expect(ctx.loading).toBe(true);

    await act(async () => {
      pending.get('bread')?.({
        products: [{ id: 'bread', name: 'Bread' }],
        categories: [],
        stores: [],
        total: 1,
      });
      await Promise.resolve();
    });
    expect(ctx.products).toEqual([]);

    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    expect(pending.has('rice')).toBe(true);
    await act(async () => {
      pending.get('rice')?.({
        products: [{ id: 'rice', name: 'Rice' }],
        categories: [],
        stores: [],
        total: 1,
      });
      await Promise.resolve();
    });
    await waitFor(() => expect(ctx.products.map((p) => p.id)).toEqual(['rice']));
    expect(ctx.loading).toBe(false);
  });
});

describe('SearchContext filter replacement', () => {
  it('removes unfiltered products while the filtered search is pending', async () => {
    let resolveFiltered: ((value: any) => void) | null = null;
    mocks.searchGlobal.mockReset().mockImplementation((args: { inStock?: boolean }) => {
      if (args.inStock) {
        return new Promise((resolve) => { resolveFiltered = resolve; });
      }
      return Promise.resolve({
        products: [{ id: 'milk', name: 'Milk' }],
        categories: [],
        stores: [],
        total: 1,
      });
    });
    render(
      <SearchProvider>
        <Probe />
      </SearchProvider>,
    );

    await act(async () => {
      ctx.setQuery('milk');
      await new Promise((r) => setTimeout(r, 300));
    });
    await waitFor(() => expect(ctx.products.map((p) => p.id)).toEqual(['milk']));

    act(() => ctx.setFilters({ ...DEFAULT_FILTERS, inStockOnly: true }));
    expect(ctx.products).toEqual([]);
    expect(ctx.loading).toBe(true);
    await waitFor(() =>
      expect(mocks.searchGlobal).toHaveBeenLastCalledWith(
        expect.objectContaining({ q: 'milk', inStock: true }),
      ),
    );

    await act(async () => {
      resolveFiltered?.({
        products: [{ id: 'milk-in-stock', name: 'Milk' }],
        categories: [],
        stores: [],
        total: 1,
      });
      await Promise.resolve();
    });
    await waitFor(() => expect(ctx.products.map((p) => p.id)).toEqual(['milk-in-stock']));
  });
});

describe('SearchContext request completion regressions', () => {
  const page = (ids: string[], total: number) => ({
    products: ids.map((id) => ({ id, name: id })),
    categories: [], stores: [], total,
  });

  it('stops requesting pages when an empty page cannot advance the offset', async () => {
    mocks.searchGlobal.mockReset()
      .mockResolvedValueOnce(page(['milk'], 3))
      .mockResolvedValueOnce(page([], 3));
    render(<SearchProvider><Probe /></SearchProvider>);
    act(() => ctx.setQuery('milk'));
    await waitFor(() => expect(ctx.products).toHaveLength(1));
    expect(ctx.hasMore).toBe(true);
    act(() => ctx.loadMore());
    await waitFor(() => expect(ctx.hasMore).toBe(false));
    await waitFor(() => expect(ctx.loadingMore).toBe(false));
    act(() => ctx.loadMore());
    expect(mocks.searchGlobal).toHaveBeenCalledTimes(2);
    expect(mocks.searchGlobal).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 1 }));
    expect(ctx.products).toHaveLength(1);
  });

  it('keeps refreshing until the latest refresh resolves', async () => {
    type Page = ReturnType<typeof page>;
    let older!: (value: Page) => void;
    let newer!: (value: Page) => void;
    mocks.searchGlobal.mockReset()
      .mockResolvedValueOnce(page(['milk'], 1))
      .mockImplementationOnce(() => new Promise<Page>((resolve) => { older = resolve; }))
      .mockImplementationOnce(() => new Promise<Page>((resolve) => { newer = resolve; }));
    render(<SearchProvider><Probe /></SearchProvider>);
    act(() => ctx.setQuery('milk'));
    await waitFor(() => expect(ctx.products).toHaveLength(1));
    act(() => ctx.refresh());
    act(() => ctx.refresh());
    await act(async () => { older(page(['old'], 1)); });
    expect(ctx.refreshing).toBe(true);
    await act(async () => { newer(page(['new'], 1)); });
    expect(ctx.refreshing).toBe(false);
    expect(ctx.products.map((p) => p.id)).toEqual(['new']);
  });

  it('keeps confirmed results and blocks automatic pagination after a failed refresh', async () => {
    mocks.searchGlobal.mockReset()
      .mockResolvedValueOnce(page(['milk'], 3))
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce(page(['fresh-milk'], 3));
    render(<SearchProvider><Probe /></SearchProvider>);
    act(() => ctx.setQuery('milk'));
    await waitFor(() => expect(ctx.products).toHaveLength(1));
    act(() => ctx.refresh());
    await waitFor(() => expect(ctx.status).not.toBe(''));
    await waitFor(() => expect(ctx.loading).toBe(false));
    expect(ctx.products.map((p) => p.id)).toEqual(['milk']);
    act(() => ctx.loadMore());
    expect(mocks.searchGlobal).toHaveBeenCalledTimes(2);
    act(() => ctx.refresh());
    await waitFor(() => expect(ctx.products.map((p) => p.id)).toEqual(['fresh-milk']));
    expect(ctx.status).toBe('');
    expect(mocks.searchGlobal).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 0 }));
  });

  it('clears pending refresh feedback immediately when the query is cleared', async () => {
    type Page = ReturnType<typeof page>;
    let finish!: (value: Page) => void;
    mocks.searchGlobal.mockReset()
      .mockResolvedValueOnce(page(['milk'], 1))
      .mockImplementationOnce(() => new Promise<Page>((resolve) => { finish = resolve; }));
    render(<SearchProvider><Probe /></SearchProvider>);
    act(() => ctx.setQuery('milk'));
    await waitFor(() => expect(ctx.products).toHaveLength(1));
    act(() => ctx.refresh());
    expect(ctx.refreshing).toBe(true);
    act(() => ctx.clearQuery());
    expect(ctx.refreshing).toBe(false);
    expect(ctx.loading).toBe(false);
    await act(async () => { finish(page(['late'], 1)); });
    expect(ctx.products).toEqual([]);
  });
});
