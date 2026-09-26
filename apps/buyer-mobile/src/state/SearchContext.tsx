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

  // PG-03: stale-response guard — concurrent calls resolved via reqId
  // PG-28: skip if storeId empty — avoid wasted API call
  const loadProducts = useCallback(
    async (sid: string, q: string, cat: string, append = false) => {
      if (!sid) return;
      const reqId = ++reqIdRef.current;
      const result = await api.searchCatalog(sid, {
        ...(q.trim() ? { q: q.trim() } : {}),
        ...(cat ? { category: cat } : {}),
        limit: PAGE_SIZE,
        offset: append ? offsetRef.current : 0,
      });
      if (reqId !== reqIdRef.current) return; // stale — ignore
      setProducts((prev) => (append ? [...prev, ...result.products] : result.products));
      setCategories(result.categories ?? []);
      const received = result.products.length;
      if (append) offsetRef.current += received;
      setHasMore(received === PAGE_SIZE);
    },
    [api],
  );

  const loadStores = useCallback(async () => {
    const s = await api.listStores();
    setStores(s);
    if (s[0] && !storeId) {
      setStoreId(String(s[0].id));
      return String(s[0].id);
    }
    return storeId;
  }, [api, storeId]);

  // PG-14: cancel pending debounce when category changes
  const setCategory = useCallback(
    (c: string) => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      setCategoryState(c);
      resetPagination();
      if (storeId) void loadProducts(storeId, query, c);
    },
    [storeId, query, loadProducts, resetPagination],
  );

  const refresh = useCallback(() => {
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
      if (!text.trim()) { setProducts([]); setCategories([]); resetPagination(); return; }
      const reqId = ++reqIdRef.current;
      debounceRef.current = setTimeout(async () => {
        if (!storeId) return;
        resetPagination();
        setLoading(true);
        try {
          const q = parseSearchIntent(text).text.trim() || text.trim();
          const result = await api.searchCatalog(storeId, {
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
          logEvent('search.query', { q: text.trim() || null, category: category ?? null, resultCount: result.products.length });
          if (result.products.length === 0) logEvent('search.no_results', { q: text.trim() || null, category: category ?? null });
        } catch (e: any) {
          setStatus(errorMessage(e));
          logEvent('search.error', { q: text.trim() || null, error: e?.message ?? String(e) });
        } finally {
          setLoading(false);
        }
      }, SEARCH_DEBOUNCE_MS);
    },
    [storeId, category, api, resetPagination],
  );

  // PG-11: loadMore in-flight guard
  const loadMore = useCallback(() => {
    if (loadMoreRef.current || !hasMore || !storeId) return;
    loadMoreRef.current = true;
    setLoadingMore(true);
    void loadProducts(storeId, query, category, true).finally(() => {
      loadMoreRef.current = false;
      setLoadingMore(false);
    });
  }, [hasMore, storeId, query, category, loadProducts]);

  const clearQuery = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    setQueryState('');
    setProducts([]);
    setCategories([]);
    setStatus('');
    resetPagination();
  }, [resetPagination]);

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
    };
  }, []);

  useEffect(() => {
    void loadStores();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!storeId || !query.trim()) return;
    resetPagination();
    void loadProducts(storeId, query, category);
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
