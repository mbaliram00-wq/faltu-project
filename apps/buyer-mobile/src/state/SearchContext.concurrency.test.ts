// @vitest-environment jsdom
// SearchContext concurrency regressions.
//
// Sibling SearchContext.test.tsx is NOT collected by the root vitest config
// (include glob only matches .test.ts), so regressions that must actually gate
// land here as a .test.ts. The provider renders no RN views, so jsdom is enough.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, act, cleanup } from '@testing-library/react';

const _store = new Map<string, string>();
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (key: string) => _store.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => { _store.set(key, value); }),
    removeItem: vi.fn(async (key: string) => { _store.delete(key); }),
  },
}));

import { SearchProvider, useSearch } from './SearchContext';
import type { SearchContextValue } from './SearchContext';

const mocks = vi.hoisted(() => ({
  token: 'buyer-a',
  authLoading: false,
  searchGlobal: vi.fn(),
  checkServiceability: vi.fn(),
  lat: null as number | null,
  lng: null as number | null,
}));
vi.mock('../hooks/useBuyerApi', () => ({
  useBuyerApi: () => ({ searchGlobal: mocks.searchGlobal, raw: { checkServiceability: mocks.checkServiceability } }),
  errorMessage: (e: unknown) => (e as Error)?.message ?? String(e),
}));
vi.mock('./SecureAuthProvider', () => ({ useSecureAuth: () => ({ token: mocks.token, loading: mocks.authLoading }), useBuyerId: () => null }));
vi.mock('./ServiceContext', () => ({ useService: () => ({ mode: 'grocery' }) }));
vi.mock('./LocationContext', () => ({ useLocation: () => ({ lat: mocks.lat, lng: mocks.lng }) }));
vi.mock('../observability/logger', () => ({ logEvent: vi.fn() }));

let ctx: SearchContextValue;
function Probe() {
  ctx = useSearch();
  return null;
}

const DEBOUNCE = 300; // SEARCH_DEBOUNCE_MS (250) + slack
const page = (id: string, name: string) => ({ id, name, pricePaisa: 1000 });

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

async function tick(ms = 0) {
  await act(async () => { await new Promise((r) => setTimeout(r, ms)); });
}

function mount() {
  return render(React.createElement(SearchProvider, null, React.createElement(Probe)));
}

beforeEach(() => {
  // No global afterEach here — unmount by hand so a previous provider's Probe
  // cannot overwrite `ctx` when its pending promise settles.
  cleanup();
  mocks.searchGlobal.mockReset();
  mocks.checkServiceability.mockReset();
  mocks.token = 'buyer-a';
  mocks.authLoading = false;
  mocks.lat = null;
  mocks.lng = null;
});

describe('exact outlet serviceability', () => {
  it('checks each returned outlet separately and keeps its own result', async () => {
    mocks.lat = 23.7956;
    mocks.lng = 86.4304;
    mocks.searchGlobal.mockResolvedValue({
      products: [
        { ...page('p-a', 'Milk'), storeId: 'store-a' },
        { ...page('p-b', 'Bread'), storeId: 'store-b' },
      ],
      stores: [{ id: 'store-a' }, { id: 'store-b' }],
      categories: [],
      total: 2,
    });
    mocks.checkServiceability
      .mockResolvedValueOnce({ scope: 'store', hits: [{ storeId: 'store-a', serviceable: true }] })
      .mockResolvedValueOnce({ scope: 'store', hits: [{ storeId: 'store-b', serviceable: false }] });
    mount();

    await act(async () => { ctx.setQuery('milk'); });
    await tick(DEBOUNCE);
    await tick(0);
    await tick(0);

    expect(mocks.checkServiceability).toHaveBeenCalledWith({
      lat: 23.7956, lng: 86.4304, storeId: 'store-a',
    });
    expect(mocks.checkServiceability).toHaveBeenCalledWith({
      lat: 23.7956, lng: 86.4304, storeId: 'store-b',
    });
    expect(ctx.deliveryByStore['store-a']).toBe('available');
    expect(ctx.deliveryByStore['store-b']).toBe('unavailable');
  });

  it('keeps a failed or legacy city-scope lookup unknown, not unavailable', async () => {
    mocks.lat = 23.7956;
    mocks.lng = 86.4304;
    mocks.searchGlobal.mockResolvedValue({
      products: [{ ...page('p-a', 'Milk'), storeId: 'store-a' }],
      stores: [{ id: 'store-a' }],
      categories: [],
      total: 1,
    });
    mocks.checkServiceability.mockRejectedValueOnce(new Error('network down'));
    mount();

    await act(async () => { ctx.setQuery('milk'); });
    await tick(DEBOUNCE);
    await tick(0);

    expect(ctx.deliveryByStore['store-a']).toBe('unknown');
  });

  it('retries an unknown outlet without re-running the catalog search', async () => {
    mocks.lat = 23.7956;
    mocks.lng = 86.4304;
    mocks.searchGlobal.mockResolvedValue({
      products: [{ ...page('p-a', 'Milk'), storeId: 'store-a' }],
      stores: [{ id: 'store-a' }],
      categories: [],
      total: 1,
    });
    mocks.checkServiceability
      .mockRejectedValueOnce(new Error('temporary network failure'))
      .mockResolvedValueOnce({ scope: 'store', hits: [{ storeId: 'store-a', serviceable: true }] });
    mount();

    await act(async () => { ctx.setQuery('milk'); });
    await tick(DEBOUNCE);
    await tick(0);
    expect(ctx.deliveryByStore['store-a']).toBe('unknown');
    expect(mocks.searchGlobal).toHaveBeenCalledTimes(1);

    await act(async () => { ctx.retryOutletAvailability(); });
    await tick(0);
    await tick(0);

    expect(mocks.checkServiceability).toHaveBeenCalledTimes(2);
    expect(ctx.deliveryByStore['store-a']).toBe('available');
    expect(mocks.searchGlobal).toHaveBeenCalledTimes(1);
  });

  it('ignores an old pin response and rechecks if the buyer returns to that pin', async () => {
    mocks.lat = 23.7;
    mocks.lng = 86.3;
    const oldPin = deferred<any>();
    mocks.searchGlobal.mockResolvedValue({
      products: [{ ...page('p-a', 'Milk'), storeId: 'store-a' }],
      stores: [{ id: 'store-a' }],
      categories: [],
      total: 1,
    });
    mocks.checkServiceability
      .mockReturnValueOnce(oldPin.promise)
      .mockResolvedValueOnce({ scope: 'store', hits: [{ storeId: 'store-a', serviceable: true }] })
      .mockResolvedValueOnce({ scope: 'store', hits: [{ storeId: 'store-a', serviceable: true }] });
    const view = mount();

    await act(async () => { ctx.setQuery('milk'); });
    await tick(DEBOUNCE);
    expect(mocks.checkServiceability).toHaveBeenCalledTimes(1);
    expect(ctx.deliveryByStore['store-a']).toBe('checking');

    mocks.lat = 23.9;
    mocks.lng = 86.5;
    view.rerender(React.createElement(SearchProvider, null, React.createElement(Probe)));
    await tick(0);
    await tick(0);
    expect(mocks.checkServiceability).toHaveBeenCalledTimes(2);
    expect(ctx.deliveryByStore['store-a']).toBe('available');

    await act(async () => {
      oldPin.resolve({ scope: 'store', hits: [{ storeId: 'store-a', serviceable: false }] });
    });
    expect(ctx.deliveryByStore['store-a']).toBe('available');

    // The stale request is discarded rather than leaving a permanent
    // "checking" result in the old pin's cache.
    mocks.lat = 23.7;
    mocks.lng = 86.3;
    view.rerender(React.createElement(SearchProvider, null, React.createElement(Probe)));
    await tick(0);
    await tick(0);
    expect(mocks.checkServiceability).toHaveBeenCalledTimes(3);
    expect(ctx.deliveryByStore['store-a']).toBe('available');
  });
});

describe('stale responses', () => {
  it('does not repopulate results when the query was cleared mid-flight', async () => {
    const inflight = deferred<{ products: any[]; categories: any[] }>();
    mocks.searchGlobal.mockReturnValueOnce(inflight.promise);
    mount();

    await act(async () => { ctx.setQuery('butter'); });
    await tick(DEBOUNCE);
    expect(mocks.searchGlobal).toHaveBeenCalledTimes(1);

    await act(async () => { ctx.clearQuery(); });
    await act(async () => {
      inflight.resolve({ products: [page('p1', 'Amul Butter 100g')], categories: [] });
    });

    expect(ctx.products).toEqual([]);
    expect(ctx.query).toBe('');
  });

  it('does not repopulate results when the box was backspaced to empty mid-flight', async () => {
    const inflight = deferred<{ products: any[]; categories: any[] }>();
    mocks.searchGlobal.mockReturnValueOnce(inflight.promise);
    mount();

    await act(async () => { ctx.setQuery('butter'); });
    await tick(DEBOUNCE);
    await act(async () => { ctx.setQuery(''); });
    await act(async () => {
      inflight.resolve({ products: [page('p1', 'Amul Butter 100g')], categories: [] });
    });

    expect(ctx.products).toEqual([]);
  });

  it('ignores a late failure from a superseded query', async () => {
    const failing = deferred<{ products: any[]; categories: any[] }>();
    const ok = deferred<{ products: any[]; categories: any[] }>();
    mocks.searchGlobal.mockReturnValueOnce(failing.promise).mockReturnValueOnce(ok.promise);
    mount();

    await act(async () => { ctx.setQuery('b'); });
    await tick(DEBOUNCE);
    await act(async () => { ctx.setQuery('milk'); });
    await tick(DEBOUNCE);
    expect(mocks.searchGlobal).toHaveBeenCalledTimes(2);

    await act(async () => { ok.resolve({ products: [page('p2', 'Toned Milk 1L')], categories: [] }); });
    expect(ctx.status).toBe('');

    await act(async () => { failing.reject(new Error('Network request failed')); });

    expect(ctx.status).toBe('');
    expect(ctx.products.map((p) => p.id)).toEqual(['p2']);
  });
});

describe('loading indicator', () => {
  it('stays on while a newer search is still in flight', async () => {
    const slow = deferred<{ products: any[]; categories: any[] }>();
    const fast = deferred<{ products: any[]; categories: any[] }>();
    mocks.searchGlobal.mockReturnValueOnce(slow.promise).mockReturnValueOnce(fast.promise);
    mount();

    await act(async () => { ctx.setQuery('b'); });
    await tick(DEBOUNCE);
    expect(ctx.loading).toBe(true);

    await act(async () => { ctx.setQuery('butter'); });
    await tick(DEBOUNCE);
    expect(mocks.searchGlobal).toHaveBeenCalledTimes(2);

    // Superseded response lands first — it must not switch the indicator off.
    await act(async () => { slow.resolve({ products: [page('p1', 'B')], categories: [] }); });
    expect(ctx.loading).toBe(true);
    expect(ctx.products).toEqual([]);

    await act(async () => { fast.resolve({ products: [page('p2', 'Butter')], categories: [] }); });
    expect(ctx.loading).toBe(false);
    expect(ctx.products.map((p) => p.id)).toEqual(['p2']);
  });

  it('is released when the query is cleared while a search is in flight', async () => {
    const inflight = deferred<{ products: any[]; categories: any[] }>();
    mocks.searchGlobal.mockReturnValueOnce(inflight.promise);
    mount();

    await act(async () => { ctx.setQuery('butter'); });
    await tick(DEBOUNCE);
    expect(ctx.loading).toBe(true);

    await act(async () => { ctx.clearQuery(); });
    expect(ctx.loading).toBe(false);

    await act(async () => { inflight.resolve({ products: [], categories: [] }); });
    expect(ctx.loading).toBe(false);
  });
});

describe('duplicate requests', () => {
  it('refresh() cancels the pending debounce instead of double-fetching the query', async () => {
    mocks.searchGlobal.mockResolvedValue({ products: [], categories: [] });
    mount();

    await act(async () => { ctx.setQuery('milk'); }); // debounce still pending
    await act(async () => { ctx.refresh(); });
    await tick(DEBOUNCE + 100);

    expect(mocks.searchGlobal).toHaveBeenCalledTimes(1);
  });

  it('does not fire a request per keystroke while typing', async () => {
    mocks.searchGlobal.mockResolvedValue({ products: [], categories: [] });
    mount();

    await act(async () => { ctx.setQuery('b'); });
    await act(async () => { ctx.setQuery('bu'); });
    await act(async () => { ctx.setQuery('but'); });
    await act(async () => { ctx.setQuery('butter'); });
    await tick(DEBOUNCE + 100);

    expect(mocks.searchGlobal).toHaveBeenCalledTimes(1);
    expect(mocks.searchGlobal).toHaveBeenCalledWith(
      expect.objectContaining({ q: 'butter', mode: 'grocery' }),
    );
  });
});

describe('error status reset', () => {
  it('clears a previous error when the box is emptied', async () => {
    mocks.searchGlobal.mockImplementationOnce(() => Promise.reject(new Error('Network request failed')));
    mount();

    await act(async () => { ctx.setQuery('milk'); });
    await tick(DEBOUNCE);
    expect(ctx.status).toBe('Network request failed');

    await act(async () => { ctx.setQuery(''); });
    expect(ctx.status).toBe('');
    expect(ctx.products).toEqual([]);
    expect(ctx.loading).toBe(false);
  });

  it('refresh() clears a previous error when the retry succeeds', async () => {
    mocks.searchGlobal
      .mockRejectedValueOnce(new Error('Network request failed'))
      .mockResolvedValueOnce({ products: [page('p1', 'Amul Butter 100g')], categories: [] });
    mount();

    await act(async () => { ctx.setQuery('amul'); });
    await tick(DEBOUNCE);
    expect(ctx.status).toBe('Network request failed');

    await act(async () => { ctx.refresh(); });
    await tick(DEBOUNCE);
    expect(ctx.status).toBe('');
    expect(ctx.products.map((p) => p.id)).toEqual(['p1']);
  });
});

describe('offline paging', () => {
  it('loadMore() does not race a pending/in-flight search, so its error status survives', async () => {
    mocks.searchGlobal.mockRejectedValue(new Error('Network request failed'));
    mount();

    await act(async () => { ctx.setQuery('amul'); });
    // Debounce pending: loadMore must be a no-op (a page fetch here bumps
    // reqId and steals the search's error handling — failed search then
    // renders as "Nothing matched that" with no status).
    await act(async () => { ctx.loadMore(); });
    expect(mocks.searchGlobal).not.toHaveBeenCalled();

    await tick(DEBOUNCE);
    expect(mocks.searchGlobal).toHaveBeenCalledTimes(1);
    expect(ctx.loading).toBe(false);
    expect(ctx.status).toBe('Network request failed');
  });

  it('a failed page fetch surfaces status and stops the onEndReached loop', async () => {
    const fullPage = Array.from({ length: 20 }, (_, i) => page(`p${i}`, `P${i}`));
    mocks.searchGlobal
      .mockResolvedValueOnce({ products: fullPage, categories: [] })
      .mockRejectedValue(new Error('Network request failed'));
    mount();

    await act(async () => { ctx.setQuery('amul'); });
    await tick(DEBOUNCE);
    expect(ctx.hasMore).toBe(true);

    await act(async () => { ctx.loadMore(); });
    expect(ctx.status).toBe('Network request failed');
    expect(ctx.hasMore).toBe(false);

    // Loop is dead: further onEndReached firings must not fetch.
    await act(async () => { ctx.loadMore(); });
    expect(mocks.searchGlobal).toHaveBeenCalledTimes(2);
  });
});

describe('idle Discover', () => {
  it('loadMore() never pages in the catalog while the query is empty', async () => {
    mocks.searchGlobal.mockResolvedValue({ products: [page('p1', 'Amul Butter 100g')], categories: [] });
    mount();
    await tick(DEBOUNCE);
    expect(mocks.searchGlobal).not.toHaveBeenCalled();

    await act(async () => { ctx.loadMore(); });
    expect(mocks.searchGlobal).not.toHaveBeenCalled();
    expect(ctx.products).toEqual([]);
  });

  it('still paginates once a query is set', async () => {
    const fullPage = Array.from({ length: 20 }, (_, i) => page(`p${i}`, `P${i}`));
    mocks.searchGlobal.mockResolvedValue({ products: fullPage, categories: [] });
    mount();

    await act(async () => { ctx.setQuery('amul'); });
    await tick(DEBOUNCE);
    expect(mocks.searchGlobal).toHaveBeenCalledTimes(1);
    expect(ctx.hasMore).toBe(true);

    await act(async () => { ctx.loadMore(); });
    expect(mocks.searchGlobal).toHaveBeenCalledTimes(2);
    expect(mocks.searchGlobal).toHaveBeenLastCalledWith(
      expect.objectContaining({ q: 'amul', offset: 20 }),
    );
  });

  it('clearQuery() also drops the category filter', async () => {
    mocks.searchGlobal.mockResolvedValue({ products: [], categories: [] });
    mount();

    await act(async () => { ctx.setQuery('amul'); });
    await tick(DEBOUNCE);
    await act(async () => { ctx.setCategory('Dairy'); });
    expect(ctx.category).toBe('Dairy');

    await act(async () => { ctx.clearQuery(); });
    expect(ctx.query).toBe('');
    expect(ctx.category).toBe('');
    expect(ctx.products).toEqual([]);

    await act(async () => { ctx.setQuery('milk'); });
    await tick(DEBOUNCE);
    expect(mocks.searchGlobal).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ category: 'Dairy' }),
    );
  });
});

describe('global search params', () => {
  it('applies typo correction and reports `corrected`', async () => {
    mocks.searchGlobal.mockResolvedValue({ products: [], categories: [] });
    mount();

    await act(async () => { ctx.setQuery('briyani'); });
    await tick(DEBOUNCE);

    expect(mocks.searchGlobal).toHaveBeenCalledWith(
      expect.objectContaining({ q: 'biryani', mode: 'grocery' }),
    );
    expect(ctx.corrected).toBe('biryani');
  });

  it('setFilters re-runs the open query with the new params server-side', async () => {
    mocks.searchGlobal.mockResolvedValue({ products: [], categories: [] });
    mount();

    await act(async () => { ctx.setQuery('milk'); });
    await tick(DEBOUNCE);
    expect(mocks.searchGlobal).toHaveBeenCalledTimes(1);

    await act(async () => {
      ctx.setFilters({ sort: 'price_asc', inStockOnly: true, maxPricePaisa: null, brands: ['Amul'] });
    });
    expect(mocks.searchGlobal).toHaveBeenCalledTimes(2);
    expect(mocks.searchGlobal).toHaveBeenLastCalledWith(
      expect.objectContaining({ q: 'milk', sort: 'price_asc', inStock: true, brand: 'Amul' }),
    );
    expect(ctx.filters.sort).toBe('price_asc');
  });
});

describe('pin visits and page ownership', () => {
  it('rejects a first-visit result even when the buyer returns to that same pin before it completes', async () => {
    mocks.lat = 23.7; mocks.lng = 86.3;
    const abandoned = deferred<any>();
    const current = deferred<any>();
    mocks.searchGlobal.mockResolvedValue({
      products: [{ ...page('p-a', 'Milk'), storeId: 'store-a' }],
      stores: [{ id: 'store-a' }], categories: [], total: 1,
    });
    mocks.checkServiceability.mockReturnValueOnce(abandoned.promise)
      .mockResolvedValueOnce({ scope: 'store', hits: [{ storeId: 'store-a', serviceable: true }] })
      .mockReturnValueOnce(current.promise);
    const view = mount();
    await act(async () => { ctx.setQuery('milk'); });
    await tick(DEBOUNCE);
    mocks.lat = 23.9;
    view.rerender(React.createElement(SearchProvider, null, React.createElement(Probe)));
    await tick();
    mocks.lat = 23.7;
    view.rerender(React.createElement(SearchProvider, null, React.createElement(Probe)));
    await tick();
    expect(mocks.checkServiceability).toHaveBeenCalledTimes(3);
    await act(async () => abandoned.resolve({ scope: 'store', hits: [{ storeId: 'store-a', serviceable: false }] }));
    expect(ctx.deliveryByStore['store-a']).toBe('checking');
    await act(async () => current.resolve({ scope: 'store', hits: [{ storeId: 'store-a', serviceable: true }] }));
    expect(ctx.deliveryByStore['store-a']).toBe('available');
  });

  it('deduplicates repeated product rows without changing the raw server offset', async () => {
    mocks.searchGlobal.mockResolvedValueOnce({ products: [page('a', 'A')], categories: [], total: 4 })
      .mockResolvedValueOnce({ products: [page('a', 'A'), page('b', 'B')], categories: [], total: 4 })
      .mockResolvedValueOnce({ products: [page('c', 'C')], categories: [], total: 4 });
    mount();
    await act(async () => { ctx.setQuery('milk'); });
    await tick(DEBOUNCE);
    await act(async () => { ctx.loadMore(); });
    expect(ctx.products.map((p) => p.id)).toEqual(['a', 'b']);
    await act(async () => { ctx.loadMore(); });
    expect(mocks.searchGlobal).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 3 }));
    expect(ctx.products.map((p) => p.id)).toEqual(['a', 'b', 'c']);
  });

  it('lets a replacement query paginate without waiting for an abandoned page', async () => {
    const oldPage = deferred<any>();
    const newPage = deferred<any>();
    mocks.searchGlobal.mockResolvedValueOnce({ products: [page('a', 'A')], categories: [], total: 2 })
      .mockReturnValueOnce(oldPage.promise)
      .mockResolvedValueOnce({ products: [page('b', 'B')], categories: [], total: 2 })
      .mockReturnValueOnce(newPage.promise);
    mount();
    await act(async () => { ctx.setQuery('milk'); });
    await tick(DEBOUNCE);
    await act(async () => { ctx.loadMore(); });
    await act(async () => { ctx.setQuery('bread'); });
    await tick(DEBOUNCE);
    await act(async () => { ctx.loadMore(); });
    expect(mocks.searchGlobal).toHaveBeenCalledTimes(4);
    await act(async () => oldPage.resolve({ products: [page('old', 'Old')], categories: [], total: 2 }));
    expect(ctx.loadingMore).toBe(true);
    await act(async () => newPage.resolve({ products: [page('c', 'C')], categories: [], total: 2 }));
    expect(ctx.loadingMore).toBe(false);
    expect(ctx.products.map((p) => p.id)).toEqual(['b', 'c']);
  });
});

describe('recent search session privacy', () => {
  it('never hydrates device-global history and shares only current session queries', async () => {
    _store.set('faltu_recent_searches', JSON.stringify(['private legacy query']));
    mount();
    await tick();
    expect(ctx.recentSearches).toEqual([]);
    expect(_store.has('faltu_recent_searches')).toBe(false);
    act(() => { ctx.commitRecent('milk'); ctx.commitRecent('bread'); ctx.commitRecent('milk'); });
    expect(ctx.recentSearches).toEqual(['milk', 'bread']);
    expect(_store.has('faltu_recent_searches')).toBe(false);
    act(() => ctx.clearRecents());
    expect(ctx.recentSearches).toEqual([]);
  });

  it('drops query and history on credential change and ignores retired recent callbacks', async () => {
    const old = deferred<any>();
    mocks.searchGlobal.mockReturnValueOnce(old.promise);
    const view = mount();
    act(() => { ctx.setQuery('private'); ctx.commitRecent('private'); });
    await tick(DEBOUNCE);
    const retired = ctx.commitRecent;
    mocks.token = 'buyer-b';
    view.rerender(React.createElement(SearchProvider, null, React.createElement(Probe)));
    expect(ctx.query).toBe('');
    expect(ctx.recentSearches).toEqual([]);
    act(() => { retired('old private'); ctx.commitRecent('rice'); });
    await act(async () => old.resolve({ products: [page('old', 'Old')], categories: [] }));
    expect(ctx.products).toEqual([]);
    expect(ctx.recentSearches).toEqual(['rice']);
  });
});
