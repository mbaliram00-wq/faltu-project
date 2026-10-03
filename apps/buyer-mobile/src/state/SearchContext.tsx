/**
 * SearchContext — search state + catalog queries.
 * AD-06: extracted from SearchScreen.
 * AD-19: onEndReached pagination via offset/limit.
 *
 * Concurrency:
 * - loadProducts: stale-response guard via reqIdRef
 * - loadMore: in-flight guard via loadMoreRef
 * - setCategory: cancels pending debounce to prevent stale category+query race
 * - debounceRef: cleared on unmount
 *
 * Recent searches: in-memory only (see recentSearches.ts).
 */
import React, { createContext, useContext, useState, useCallback, useRef, useEffect } from 'react';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { logEvent } from '../observability/logger';
import { getRecentSearches, loadRecentSearches, addRecentSearch, clearRecentSearches } from './recentSearches';
import { parseSearchIntent } from '../search-intent';
import { useService } from './ServiceContext';
import { useSecureAuth } from './SecureAuthProvider';

const SEARCH_DEBOUNCE_MS = 250;
const PAGE_SIZE = 20;

export interface SearchContextValue {
  query: string;
  setQuery: (q: string) => void;
  category: string;
  setCategory: (c: string) => void;
  storeId: string;
  products: any[];
  categories: any[];
  stores: any[];
  loading: boolean;
  refreshing: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  status: string;
  recentSearches: string[];
  loadProducts: (sid: string, q: string, cat: string) => Promise<void>;
  loadStores: () => Promise<string | void>;
  refresh: () => void;
  clear: () => void;
  clearQuery: () => void;
  commitRecent: () => void;
  loadMore: () => void;
}

const SearchCtx = createContext<SearchContextValue | null>(null);

export function SearchProvider({ children }: { children: React.ReactNode }) {
  const api = useBuyerApi();
  const { mode } = useService();
  const { token } = useSecureAuth();

  const [query, setQueryState] = useState('');
  const [category, setCategoryState] = useState('');
  const [storeId, setStoreId] = useState('');
  const [products, setProducts] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [stores, setStores] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [status, setStatus] = useState('');
  const [recentSearches, setRecentSearches] = useState<string[]>(getRecentSearches());

  // Hydrate recent searches from AsyncStorage on mount
  useEffect(() => {
    void loadRecentSearches().then(setRecentSearches);
  }, []);

  const offsetRef = useRef(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reqIdRef = useRef(0);
  const loadMoreRef = useRef(false);

  const resetPagination = useCallback(() => {
    offsetRef.current = 0;
    setHasMore(true);
  }, []);

  // Query torn down (clear button / backspace to empty / unmount-ish resets).
  // The reqId bump is load-bearing: without it a response that was already on
  // the wire repopulates the list after the box was cleared (stale results).
  const invalidateResults = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = null;
    reqIdRef.current += 1;
    setProducts([]);
    setCategories([]);
    // The chip row is torn down with the results, so leaving `category` set
    // would keep an invisible filter on the next search.
    setCategoryState('');
    setStatus('');
    setLoading(false);
    resetPagination();
  }, [resetPagination]);

  // PG-03: stale-response guard — concurrent calls resolved via reqId
  // PG-28: skip if storeId empty — avoid wasted API call
  const loadProducts = useCallback(
    async (sid: string, q: string, cat: string, append = false) => {
      if (!sid) return;
      const reqId = ++reqIdRef.current;
      try {
        const result = await api.searchCatalog(sid, {
          ...(q.trim() ? { q: q.trim() } : {}),
          ...(cat ? { category: cat } : {}),
          limit: PAGE_SIZE,
          offset: append ? offsetRef.current : 0,
        });
        if (reqId !== reqIdRef.current) return; // stale — ignore
        setProducts((prev) => (append ? [...prev, ...result.products] : result.products));
        setCategories(result.categories ?? []);
        setStatus(''); // a successful fetch supersedes any prior error line
        const received = result.products.length;
        if (append) offsetRef.current += received;
        setHasMore(received === PAGE_SIZE);
      } catch (e: any) {
        if (reqId !== reqIdRef.current) return;
        setStatus(errorMessage(e));
        // A failed page fetch means "no more right now": without this,
        // onEndReached re-fires in a tight loop (the footer spinner mounting
        // re-triggers it), hammering the endpoint and stealing reqId from the
        // in-flight setQuery — whose error status then gets swallowed and a
        // failed search renders as "Nothing matched that".
        if (append) setHasMore(false);
        logEvent('search.error', { q: q.trim() || null, error: e?.message ?? String(e) });
      } finally {
        // loadProducts supersedes any in-flight setQuery search (it bumps reqId),
        // so it must also release the loading flag that search was holding.
        if (reqId === reqIdRef.current) setLoading(false);
      }
    },
    [api],
  );

  const loadStores = useCallback(async () => {
    try {
      const s = await api.listStores();
      setStores(s);
      // Mode-scoped pick: food stores carry a `cuisine`, grocery stores do not
      // (docs/API.md §GET /stores). Taking s[0] alone searched a restaurant in
      // Grocery mode, so every grocery query came back "Nothing matched that".
      const pool = mode === 'food' ? s.filter((x: any) => x.cuisine) : s.filter((x: any) => !x.cuisine);
      const next = String((pool[0] ?? s[0])?.id ?? '');
      if (next && next !== storeId) setStoreId(next);
      return next || storeId;
    } catch {
      // unauthenticated / network — stay empty; next query/refresh retries
      return storeId;
    }
  }, [api, mode, storeId]);

  // PG-14: cancel pending debounce when category changes
  const setCategory = useCallback(
    (c: string) => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = null;
      setCategoryState(c);
      resetPagination();
      if (storeId) void loadProducts(storeId, query, c);
    },
    [storeId, query, loadProducts, resetPagination],
  );

  const refresh = useCallback(() => {
    // Cancel a pending debounce: refresh already re-runs the same query, so the
    // debounced fire would be a duplicate request for identical parameters.
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = null;
    setRefreshing(true);
    resetPagination();
    void loadStores().then((sid) => {
      if (sid) void loadProducts(sid, query, category);
    }).finally(() => setRefreshing(false));
  }, [loadStores, loadProducts, query, category, resetPagination]);

  const setQuery = useCallback(
    (text: string) => {
      setQueryState(text);
      if (debounceRef.current) clearTimeout(debounceRef.current);
      if (!text.trim()) {
        invalidateResults();
        return;
      }
      const reqId = ++reqIdRef.current;
      debounceRef.current = setTimeout(async () => {
        debounceRef.current = null; // fired — loadMore may resume once loading settles
        resetPagination();
        setLoading(true);
        try {
          // Resolve store lazily: mount-time loadStores raced login (401),
          // and a silent return here left "Nothing matched" with zero fetches.
          const sid = storeId || (await loadStores());
          if (!sid) {
            setStatus('Could not load stores');
            return;
          }
          const q = parseSearchIntent(text).text.trim() || text.trim();
          const result = await api.searchCatalog(sid, {
            ...(q ? { q } : {}),
            ...(category ? { category } : {}),
            limit: PAGE_SIZE,
            offset: 0,
          });
          if (reqId !== reqIdRef.current) return;
          setProducts(result.products);
          setCategories(result.categories ?? []);
          offsetRef.current = result.products.length;
          setHasMore(result.products.length === PAGE_SIZE);
          setStatus('');
          logEvent('search.query', { q: text.trim() || null, category: category ?? null, resultCount: result.products.length });
          if (result.products.length === 0) logEvent('search.no_results', { q: text.trim() || null, category: category ?? null });
        } catch (e: any) {
          // Stale errors must not surface either — a late failure from an old
          // query would paint an error over the newer query's results.
          if (reqId !== reqIdRef.current) return;
          setStatus(errorMessage(e));
          logEvent('search.error', { q: text.trim() || null, error: e?.message ?? String(e) });
        } finally {
          // Only the request that still owns reqIdRef may clear the flag —
          // otherwise a slow, superseded response turns the indicator off while
          // the newer search is still in flight.
          if (reqId === reqIdRef.current) setLoading(false);
        }
      }, SEARCH_DEBOUNCE_MS);
    },
    [storeId, category, api, resetPagination, loadStores, invalidateResults],
  );

  // PG-11: loadMore in-flight guard
  const loadMore = useCallback(() => {
    if (loadMoreRef.current || !hasMore || !storeId) return;
    // Never race the primary search: loadProducts bumps reqId, so a concurrent
    // page fetch steals setQuery's error/success handling (failed search then
    // renders as "Nothing matched that" with no status and no loading).
    if (loading || refreshing || debounceRef.current) return;
    // Idle Discover has no query. VirtualizedList fires onEndReached once when
    // the content is shorter than the viewport, which used to page in the whole
    // catalog before the user typed anything.
    if (!query.trim()) return;
    loadMoreRef.current = true;
    setLoadingMore(true);
    void loadProducts(storeId, query, category, true).finally(() => {
      loadMoreRef.current = false;
      setLoadingMore(false);
    });
  }, [hasMore, storeId, query, category, loading, refreshing, loadProducts]);

  const clearQuery = useCallback(() => {
    setQueryState('');
    invalidateResults();
  }, [invalidateResults]);

  const commitRecent = useCallback(() => {
    const q = query.trim();
    if (!q) return;
    void addRecentSearch(q).then(setRecentSearches);
  }, [query]);

  const clear = useCallback(() => {
    clearQuery();
    setCategoryState('');
    void clearRecentSearches();
    setRecentSearches([]);
  }, [clearQuery]);

  // PG-01/PG-15: cancel pending debounce on unmount
  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = null;
    };
  }, []);

  useEffect(() => {
    // Rehydrate once authed: pre-login /stores 401s, so gate on token.
    if (token) void loadStores();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    // A mode flip changes which store serves the query — re-pick it, then
    // re-run the open query against the new store. Gated on token so a
    // pre-login mount never fires /stores (see store-resolution test).
    if (!token) return;
    void loadStores().then((sid) => {
      if (!sid || !query.trim()) return;
      resetPagination();
      void loadProducts(sid, query, category);
    });
    // ponytail: re-run catalog when Food/Grocery flips; recents stay
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  return (
    <SearchCtx.Provider value={{ query, setQuery, category, setCategory, storeId, products, categories, stores, loading, refreshing, hasMore, loadingMore, status, recentSearches, loadProducts, loadStores, refresh, clear, clearQuery, commitRecent, loadMore }}>
      {children}
    </SearchCtx.Provider>
  );
}

export function useSearch(): SearchContextValue {
  const ctx = useContext(SearchCtx);
  if (!ctx) throw new Error('useSearch must be used inside SearchProvider');
  return ctx;
}
