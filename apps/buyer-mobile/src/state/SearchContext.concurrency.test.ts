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
  listStores: vi.fn(),
  searchCatalog: vi.fn(),
  token: 'tok' as string,
}));
vi.mock('../hooks/useBuyerApi', () => ({
  useBuyerApi: () => ({ listStores: mocks.listStores, searchCatalog: mocks.searchCatalog }),
  errorMessage: (e: unknown) => (e as Error)?.message ?? String(e),
}));
vi.mock('./ServiceContext', () => ({ useService: () => ({ mode: 'grocery' }) }));
vi.mock('./SecureAuthProvider', () => ({
  useSecureAuth: () => ({ token: mocks.token, setToken: vi.fn(), clearToken: vi.fn(), loading: false }),
}));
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
  mocks.listStores.mockReset().mockResolvedValue([{ id: 's1', name: 'Demo Store' }]);
  mocks.searchCatalog.mockReset();
  mocks.token = 'tok';
});

describe('stale responses', () => {
  it('does not repopulate results when the query was cleared mid-flight', async () => {
    const inflight = deferred<{ products: any[]; categories: any[] }>();
    mocks.searchCatalog.mockReturnValueOnce(inflight.promise);
    mount();

    await act(async () => { ctx.setQuery('butter'); });
    await tick(DEBOUNCE);
    expect(mocks.searchCatalog).toHaveBeenCalledTimes(1);

    await act(async () => { ctx.clearQuery(); });
    await act(async () => {
      inflight.resolve({ products: [page('p1', 'Amul Butter 100g')], categories: [] });
    });

    expect(ctx.products).toEqual([]);
    expect(ctx.query).toBe('');
  });

  it('does not repopulate results when the box was backspaced to empty mid-flight', async () => {
    const inflight = deferred<{ products: any[]; categories: any[] }>();
    mocks.searchCatalog.mockReturnValueOnce(inflight.promise);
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
    mocks.searchCatalog.mockReturnValueOnce(failing.promise).mockReturnValueOnce(ok.promise);
    mount();

    await act(async () => { ctx.setQuery('b'); });
    await tick(DEBOUNCE);
    await act(async () => { ctx.setQuery('milk'); });
    await tick(DEBOUNCE);
    expect(mocks.searchCatalog).toHaveBeenCalledTimes(2);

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
    mocks.searchCatalog.mockReturnValueOnce(slow.promise).mockReturnValueOnce(fast.promise);
    mount();

    await act(async () => { ctx.setQuery('b'); });
    await tick(DEBOUNCE);
    expect(ctx.loading).toBe(true);

    await act(async () => { ctx.setQuery('butter'); });
    await tick(DEBOUNCE);
    expect(mocks.searchCatalog).toHaveBeenCalledTimes(2);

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
    mocks.searchCatalog.mockReturnValueOnce(inflight.promise);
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
    mocks.searchCatalog.mockResolvedValue({ products: [], categories: [] });
    mount();

    await act(async () => { ctx.setQuery('milk'); }); // debounce still pending
    await act(async () => { ctx.refresh(); });
    await tick(DEBOUNCE + 100);

    expect(mocks.searchCatalog).toHaveBeenCalledTimes(1);
  });

  it('does not fire a request per keystroke while typing', async () => {
    mocks.searchCatalog.mockResolvedValue({ products: [], categories: [] });
    mount();

    await act(async () => { ctx.setQuery('b'); });
    await act(async () => { ctx.setQuery('bu'); });
    await act(async () => { ctx.setQuery('but'); });
    await act(async () => { ctx.setQuery('butter'); });
    await tick(DEBOUNCE + 100);

    expect(mocks.searchCatalog).toHaveBeenCalledTimes(1);
    expect(mocks.searchCatalog).toHaveBeenCalledWith(
      's1',
      expect.objectContaining({ q: 'butter' }),
    );
  });
});

describe('error status reset', () => {
  it('clears a previous error when the box is emptied', async () => {
    mocks.searchCatalog.mockImplementationOnce(() => Promise.reject(new Error('Network request failed')));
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
    mocks.searchCatalog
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
    mocks.searchCatalog.mockRejectedValue(new Error('Network request failed'));
    mount();
    await tick(DEBOUNCE); // mount-time loadStores resolves storeId

    await act(async () => { ctx.setQuery('amul'); });
    // Debounce pending: loadMore must be a no-op (a page fetch here bumps
    // reqId and steals the search's error handling — failed search then
    // renders as "Nothing matched that" with no status).
    await act(async () => { ctx.loadMore(); });
    expect(mocks.searchCatalog).not.toHaveBeenCalled();

    await tick(DEBOUNCE);
    expect(mocks.searchCatalog).toHaveBeenCalledTimes(1);
    expect(ctx.loading).toBe(false);
    expect(ctx.status).toBe('Network request failed');
  });

  it('a failed page fetch surfaces status and stops the onEndReached loop', async () => {
    const fullPage = Array.from({ length: 20 }, (_, i) => page(`p${i}`, `P${i}`));
    mocks.searchCatalog
      .mockResolvedValueOnce({ products: fullPage, categories: [] })
      .mockRejectedValue(new Error('Network request failed'));
    mount();
    await tick(DEBOUNCE);

    await act(async () => { ctx.setQuery('amul'); });
    await tick(DEBOUNCE);
    expect(ctx.hasMore).toBe(true);

    await act(async () => { ctx.loadMore(); });
    expect(ctx.status).toBe('Network request failed');
    expect(ctx.hasMore).toBe(false);

    // Loop is dead: further onEndReached firings must not fetch.
    await act(async () => { ctx.loadMore(); });
    expect(mocks.searchCatalog).toHaveBeenCalledTimes(2);
  });
});

describe('idle Discover', () => {
  it('loadMore() never pages in the catalog while the query is empty', async () => {
    mocks.searchCatalog.mockResolvedValue({ products: [page('p1', 'Amul Butter 100g')], categories: [] });
    mount();
    await tick(DEBOUNCE);
    // storeId resolved via the mount-time loadStores()
    expect(mocks.searchCatalog).not.toHaveBeenCalled();

    await act(async () => { ctx.loadMore(); });
    expect(mocks.searchCatalog).not.toHaveBeenCalled();
    expect(ctx.products).toEqual([]);
  });

  it('still paginates once a query is set', async () => {
    const fullPage = Array.from({ length: 20 }, (_, i) => page(`p${i}`, `P${i}`));
    mocks.searchCatalog.mockResolvedValue({ products: fullPage, categories: [] });
    mount();

    await act(async () => { ctx.setQuery('amul'); });
    await tick(DEBOUNCE);
    expect(mocks.searchCatalog).toHaveBeenCalledTimes(1);
    expect(ctx.hasMore).toBe(true);

    await act(async () => { ctx.loadMore(); });
    expect(mocks.searchCatalog).toHaveBeenCalledTimes(2);
    expect(mocks.searchCatalog).toHaveBeenLastCalledWith(
      's1',
      expect.objectContaining({ q: 'amul', offset: 20 }),
    );
  });

  it('clearQuery() also drops the category filter', async () => {
    mocks.searchCatalog.mockResolvedValue({ products: [], categories: [] });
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
    expect(mocks.searchCatalog).toHaveBeenLastCalledWith(
      's1',
      expect.not.objectContaining({ category: 'Dairy' }),
    );
  });
});
