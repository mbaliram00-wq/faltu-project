/**
 * SearchContext — cross-store search state (Buyer global search).
 * AD-06: extracted from SearchScreen.
 * AD-19: onEndReached pagination via offset/limit.
 *
 * Global search: one query spans every store in the mode's pool
 * (GET /catalog/search/global), so there is no store resolution anymore —
 * each result carries its own storeId for cart/favorites. Filters
 * (sort/inStock/maxPrice/brand) are sent server-side for exact ordering
 * and counts; `filters` lives here so the screen and sheet share it.
 *
 * Concurrency:
 * - runSearch: stale-response guard via reqIdRef
 * - loadMore: in-flight guard via loadMoreRef
 * - setCategory/setFilters: cancel pending debounce to prevent stale races
 * - debounceRef: cleared on unmount
 *
 * Recent searches: in-memory only (see recentSearches.ts).
 */
import React, { createContext, useContext, useState, useCallback, useRef, useEffect } from 'react';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { logEvent } from '../observability/logger';
import { getRecentSearches, loadRecentSearches, addRecentSearch, clearRecentSearches } from './recentSearches';
import { parseSearchIntent } from '@faltu/buyer-app';
import { correctQuery } from '@faltu/utils/search';
import { useService } from './ServiceContext';
import { type Filters, DEFAULT_FILTERS } from '../utils/applyFilters';
import { useLocation } from './LocationContext';
import { resolveSearchOutletAvailability, type SearchOutletAvailability } from '../utils/searchOutletAvailability';

const SEARCH_DEBOUNCE_MS = 250;
const PAGE_SIZE = 20;

export interface SearchContextValue {
  query: string;
  setQuery: (q: string) => void;
  category: string;
  setCategory: (c: string) => void;
  filters: Filters;
  setFilters: (f: Filters) => void;
  products: any[];
  categories: any[];
  stores: any[];
  /** Per-outlet delivery status for the currently selected pin. */
  deliveryByStore: Record<string, SearchOutletAvailability>;
  /** Retry exact-pin checks that ended unknown without re-running catalog search. */
  retryOutletAvailability: () => void;
  loading: boolean;
  refreshing: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  status: string;
  /** Autocorrected query actually searched, when different from input. */
  corrected: string | null;
  recentSearches: string[];
  loadProducts: (q: string, cat?: string, append?: boolean) => Promise<void>;
  refresh: () => void;
  clear: () => void;
  clearQuery: () => void;
  commitRecent: (term?: string) => void;
  /** Drop saved recent queries without touching the open query/filters. */
  clearRecents: () => void;
  loadMore: () => void;
}

const SearchCtx = createContext<SearchContextValue | null>(null);

export function SearchProvider({ children }: { children: React.ReactNode }) {
  const api = useBuyerApi();
  const { mode } = useService();
  const { lat, lng } = useLocation();
  const hasDeliveryPin = lat != null && lng != null;
  const locationKey = hasDeliveryPin ? String(lat) + ':' + String(lng) : 'no-pin';

  const [query, setQueryState] = useState('');
  const [category, setCategoryState] = useState('');
  const [filters, setFiltersState] = useState<Filters>(DEFAULT_FILTERS);
  const [products, setProducts] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [stores, setStores] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [status, setStatus] = useState('');
  const [corrected, setCorrected] = useState<string | null>(null);
  const [recentSearches, setRecentSearches] = useState<string[]>(getRecentSearches());
  const [deliveryByKey, setDeliveryByKey] = useState<Record<string, SearchOutletAvailability>>({});
  const deliveryByKeyRef = useRef<Record<string, SearchOutletAvailability>>({});
  const inFlightDeliveryRef = useRef(new Set<string>());
  const lastDeliveryAttemptRef = useRef(new Map<string, number>());
  const activeLocationKeyRef = useRef(locationKey);
  activeLocationKeyRef.current = locationKey;
  const [deliveryRetry, setDeliveryRetry] = useState(0);
  const deliveryByStore = React.useMemo(() => {
    const prefix = locationKey + '|';
    const result: Record<string, SearchOutletAvailability> = {};
    for (const [key, state] of Object.entries(deliveryByKey)) {
      if (key.startsWith(prefix)) result[key.slice(prefix.length)] = state;
    }
    return result;
  }, [deliveryByKey, locationKey]);

  // Resolve global search results against the exact selected pin and outlet.
  // Quote/checkout remains the authoritative server-side gate.
  useEffect(() => {
    const storeIds = [...new Set([
      ...stores.map((store: any) => String(store.id ?? '')).filter(Boolean),
      ...products.map((product: any) => String(product.storeId ?? '')).filter(Boolean),
    ])];
    if (!storeIds.length) return;

    if (!hasDeliveryPin) {
      const updates: Record<string, SearchOutletAvailability> = {};
      for (const storeId of storeIds) {
        const requestKey = 'no-pin|' + storeId;
        if (deliveryByKeyRef.current[requestKey] !== 'unknown') {
          updates[requestKey] = 'unknown';
        }
      }
      // A changed API reference can re-run this effect. Do not publish a new
      // state object when the no-pin outlet statuses are already unchanged.
      if (Object.keys(updates).length === 0) return;
      deliveryByKeyRef.current = { ...deliveryByKeyRef.current, ...updates };
      setDeliveryByKey(deliveryByKeyRef.current);
      return;
    }

    const key = locationKey;
    const pending = storeIds.filter((storeId) => {
      const requestKey = key + '|' + storeId;
      const current = deliveryByKeyRef.current[requestKey];
      const retryUnknown = current === 'unknown' && deliveryRetry > (lastDeliveryAttemptRef.current.get(requestKey) ?? 0);
      return (!current || retryUnknown) && !inFlightDeliveryRef.current.has(requestKey);
    });
    if (!pending.length) return;

    const updates: Record<string, SearchOutletAvailability> = {};
    for (const storeId of pending) {
      const requestKey = key + '|' + storeId;
      inFlightDeliveryRef.current.add(requestKey);
      lastDeliveryAttemptRef.current.set(requestKey, deliveryRetry);
      updates[requestKey] = 'checking';
    }
    deliveryByKeyRef.current = { ...deliveryByKeyRef.current, ...updates };
    setDeliveryByKey(deliveryByKeyRef.current);

    let cursor = 0;
    const worker = async () => {
      while (cursor < pending.length) {
        const storeId = pending[cursor++];
        const requestKey = key + '|' + storeId;
        try {
          const result = await api.raw.checkServiceability({
            lat: Number(lat),
            lng: Number(lng),
            storeId,
          });
          if (activeLocationKeyRef.current === key) {
            const state = resolveSearchOutletAvailability(result, storeId);
            deliveryByKeyRef.current = { ...deliveryByKeyRef.current, [requestKey]: state };
            setDeliveryByKey(deliveryByKeyRef.current);
          }
        } catch {
          // A timeout/5xx/missing outlet is unknown, never a confirmed rejection.
          if (activeLocationKeyRef.current === key) {
            deliveryByKeyRef.current = { ...deliveryByKeyRef.current, [requestKey]: 'unknown' };
            setDeliveryByKey(deliveryByKeyRef.current);
          }
        } finally {
          inFlightDeliveryRef.current.delete(requestKey);
          // A request that completed after the buyer left this pin is not
          // allowed to publish a result. Remove its orphaned "checking" cache
          // entry so returning to that pin starts a fresh exact-pin check.
          if (activeLocationKeyRef.current !== key && deliveryByKeyRef.current[requestKey] === 'checking') {
            const next = { ...deliveryByKeyRef.current };
            delete next[requestKey];
            deliveryByKeyRef.current = next;
            setDeliveryByKey(next);
          }
        }
      }
    };
    void Promise.all(Array.from({ length: Math.min(4, pending.length) }, () => worker()));
  }, [api, stores, products, hasDeliveryPin, lat, lng, locationKey, deliveryRetry]);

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
    setStores([]);
    setCorrected(null);
    // The chip row is torn down with the results, so leaving `category` set
    // would keep an invisible filter on the next search.
    setCategoryState('');
    setStatus('');
    setLoading(false);
    setRefreshing(false);
    setLoadingMore(false);
    resetPagination();
  }, [resetPagination]);

  // A replacement query, category, filter or service mode must not leave
  // results from the prior search actionable while the new request is pending.
  const prepareReplacementSearch = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = null;
    reqIdRef.current += 1;
    setProducts([]);
    setCategories([]);
    setStores([]);
    setCorrected(null);
    setStatus('');
    setLoading(true);
    setRefreshing(false);
    setLoadingMore(false);
    resetPagination();
  }, [resetPagination]);

  // PG-03: stale-response guard — concurrent calls resolved via reqId.
  // One search spans the mode's whole store pool (no per-store resolution).
  const runSearch = useCallback(
    async (text: string, cat: string, filt: Filters, append = false) => {
      const reqId = ++reqIdRef.current;
      if (!append) setLoading(true);
      try {
        const intent = parseSearchIntent(text);
        const raw = intent.text.trim() || text.trim();
        const q = correctQuery(raw);
        // Typed budget (e.g. "under 300") and an explicit price filter both
        // apply — take the stricter of the two.
        const caps = [intent.budgetPaisa, filt.maxPricePaisa].filter(
          (n): n is number => typeof n === 'number',
        );
        const maxPricePaisa = caps.length ? Math.min(...caps) : undefined;
        const result = await api.searchGlobal({
          ...(q ? { q } : {}),
          mode: mode === 'food' ? 'food' : 'grocery',
          ...(cat ? { category: cat } : {}),
          ...(filt.brands[0] ? { brand: filt.brands[0] } : {}),
          ...(filt.inStockOnly ? { inStock: true } : {}),
          sort: filt.sort,
          ...(maxPricePaisa != null ? { maxPricePaisa } : {}),
          limit: PAGE_SIZE,
          offset: append ? offsetRef.current : 0,
        });
        if (reqId !== reqIdRef.current) return; // stale — ignore
        const received = result.products?.length ?? 0;
        setProducts((prev) => (append ? [...prev, ...result.products] : result.products ?? []));
        setCategories(result.categories ?? []);
        setStores(result.stores ?? []);
        setCorrected(raw && q !== raw ? q : null);
        setStatus(''); // a successful fetch supersedes any prior error line
        if (append) offsetRef.current += received;
        else offsetRef.current = received;
        // `total` is exact after filters; mocks/legacy fallback = page heuristic.
        const total = typeof result.total === 'number' ? result.total : null;
        // An empty page cannot advance the offset, even if the total is stale.
        setHasMore(received > 0 && (total != null ? offsetRef.current < total : received === PAGE_SIZE));
        if (!append) {
          logEvent('search.query', {
            q: text.trim() || null,
            category: cat || null,
            resultCount: received,
          });
          if (received === 0) {
            logEvent('search.no_results', { q: text.trim() || null, category: cat || null });
          }
        }
      } catch (e: any) {
        if (reqId !== reqIdRef.current) return;
        setStatus(errorMessage(e));
        // A failed page fetch means "no more right now": without this,
        // onEndReached re-fires in a tight loop (the footer spinner mounting
        // re-triggers it), hammering the endpoint and stealing reqId from the
        // in-flight setQuery — whose error status then gets swallowed and a
        // failed search renders as "Nothing matched that".
        if (append) setHasMore(false);
        logEvent('search.error', { q: text.trim() || null, error: e?.message ?? String(e) });
      } finally {
        // runSearch supersedes any in-flight search (it bumps reqId), so it
        // must also release the loading flag the superseded one was holding.
        if (reqId === reqIdRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [api, mode],
  );

  const loadProducts = useCallback(
    (q: string, cat: string = category, append = false) => runSearch(q, cat, filters, append),
    [runSearch, category, filters],
  );

  // PG-14: cancel pending debounce when category changes
  const setCategory = useCallback(
    (c: string) => {
      setCategoryState(c);
      if (query.trim()) {
        prepareReplacementSearch();
        void runSearch(query, c, filters, false);
      } else {
        resetPagination();
      }
    },
    [query, filters, runSearch, resetPagination, prepareReplacementSearch],
  );

  // Filters are applied immediately (sheet Apply closes on confirm) so counts
  // and ordering come back from the server with the new parameters.
  const setFilters = useCallback(
    (f: Filters) => {
      setFiltersState(f);
      if (query.trim()) {
        prepareReplacementSearch();
        void runSearch(query, category, f, false);
      } else {
        resetPagination();
      }
    },
    [query, category, runSearch, resetPagination, prepareReplacementSearch],
  );

  const refresh = useCallback(() => {
    // Cancel a pending debounce: refresh already re-runs the same query, so the
    // debounced fire would be a duplicate request for identical parameters.
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = null;
    setRefreshing(true);
    setDeliveryRetry((current) => current + 1);
    // Retain the last confirmed page offset until a replacement succeeds.
    // A failed refresh must not append page zero to retained results.
    if (query.trim()) {
      void runSearch(query, category, filters, false);
    } else {
      setRefreshing(false);
    }
  }, [query, category, filters, runSearch]);

  // A failed exact-pin lookup can be retried independently from catalog search.
  // The delivery effect rechecks only unknown outlets for the current pin.
  const retryOutletAvailability = useCallback(() => {
    if (!hasDeliveryPin) return;
    setDeliveryRetry((current) => current + 1);
  }, [hasDeliveryPin]);

  const setQuery = useCallback(
    (text: string) => {
      setQueryState(text);
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = null;
      if (!text.trim()) {
        invalidateResults();
        return;
      }
      // Invalidate old requests and results immediately, before the debounce.
      // Keep an active page-append lock until that request settles in finally.
      prepareReplacementSearch();
      debounceRef.current = setTimeout(() => {
        debounceRef.current = null; // fired — loadMore may resume once loading settles
        void runSearch(text, category, filters, false);
      }, SEARCH_DEBOUNCE_MS);
    },
    [category, filters, invalidateResults, prepareReplacementSearch, runSearch],
  );

  // PG-11: loadMore in-flight guard
  const loadMore = useCallback(() => {
    if (loadMoreRef.current || !hasMore) return;
    // Never race the primary search: runSearch bumps reqId, so a concurrent
    // page fetch steals setQuery's error/success handling (failed search then
    // renders as "Nothing matched that" with no status and no loading).
    if (loading || refreshing || status || debounceRef.current) return;
    // Idle Discover has no query. VirtualizedList fires onEndReached once when
    // the content is shorter than the viewport, which used to page in the whole
    // catalog before the user typed anything.
    if (!query.trim()) return;
    loadMoreRef.current = true;
    setLoadingMore(true);
    void runSearch(query, category, filters, true).finally(() => {
      loadMoreRef.current = false;
      setLoadingMore(false);
    });
  }, [hasMore, query, category, filters, loading, refreshing, status, runSearch]);

  const clearQuery = useCallback(() => {
    setQueryState('');
    invalidateResults();
  }, [invalidateResults]);

  const commitRecent = useCallback(
    (term?: string) => {
      // Optional term: voice commits a transcript that isn't in `query`
      // state yet (setState is async; the closure would be stale).
      const q = (term ?? query).trim();
      if (!q) return;
      void addRecentSearch(q).then(setRecentSearches);
    },
    [query],
  );

  const clear = useCallback(() => {
    clearQuery();
    setCategoryState('');
    void clearRecentSearches();
    setRecentSearches([]);
  }, [clearQuery]);

  const clearRecents = useCallback(() => {
    void clearRecentSearches();
    setRecentSearches([]);
  }, []);

  // PG-01/PG-15: cancel pending debounce on unmount
  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = null;
      reqIdRef.current += 1;
    };
  }, []);

  useEffect(() => {
    // A mode flip changes the store pool (food = cuisine stores, grocery =
    // the rest) — re-run the open query against the new pool.
    if (!query.trim()) return;
    prepareReplacementSearch();
    void runSearch(query, category, filters, false);
    // ponytail: re-run catalog when Food/Grocery flips; recents stay
    // (query/category/filters intentionally omitted from deps)
  }, [mode, locationKey, prepareReplacementSearch]);

  return (
    <SearchCtx.Provider
      value={{
        query,
        setQuery,
        category,
        setCategory,
        filters,
        setFilters,
        products,
        categories,
        stores,
        deliveryByStore,
        loading,
        refreshing,
        hasMore,
        loadingMore,
        status,
        corrected,
        recentSearches,
        loadProducts,
        refresh,
        retryOutletAvailability,
        clear,
        clearQuery,
        commitRecent,
        clearRecents,
        loadMore,
      }}
    >
      {children}
    </SearchCtx.Provider>
  );
}

export function useSearch(): SearchContextValue {
  const ctx = useContext(SearchCtx);
  if (!ctx) throw new Error('useSearch must be used inside SearchProvider');
  return ctx;
}
