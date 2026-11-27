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
 * Recent searches: current-session only; legacy device-global storage is discarded.
 */
import React, { createContext, useContext, useState, useCallback, useRef, useEffect, useLayoutEffect, useMemo } from 'react';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { logEvent } from '../observability/logger';
import { clearRecentSearches } from './recentSearches';
import { useSecureAuth } from './SecureAuthProvider';
import { parseSearchIntent } from '@faltu/buyer-app';
import { correctQuery } from '@faltu/utils/search';
import { useService } from './ServiceContext';
import { type Filters, DEFAULT_FILTERS } from '../utils/applyFilters';
import { useLocation } from './LocationContext';
import { resolveSearchOutletAvailability, type SearchOutletAvailability } from '../utils/searchOutletAvailability';

const SEARCH_DEBOUNCE_MS = 250;
const PAGE_SIZE = 20;
const EMPTY_ROWS: any[] = [];
const EMPTY_DELIVERY: Record<string, SearchOutletAvailability> = {};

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
const RecentSearchCtx = createContext<string[] | null>(null);
const EMPTY_RECENTS: string[] = [];

/** Home consumes only recents, not the full live search result context. */
export function useRecentSearchChips(): string[] {
  const recents = useContext(RecentSearchCtx);
  if (!recents) throw new Error('useRecentSearchChips must be used inside SearchProvider');
  return recents;
}

export function SearchProvider({ children }: { children: React.ReactNode }) {
  const api = useBuyerApi();
  const { token, loading: authLoading } = useSecureAuth();
  const session = useMemo(() => ({}), [token, authLoading]);
  const activeSession = useRef<object | null>(null);
  const previousSession = useRef(session);
  const { mode } = useService();
  const { lat, lng } = useLocation();
  const hasDeliveryPin = lat != null && lng != null;
  const locationKey = hasDeliveryPin ? String(lat) + ':' + String(lng) : 'no-pin';

  const [query, setQueryState] = useState('');
  const [category, setCategoryState] = useState('');
  const [filters, setFiltersState] = useState<Filters>(DEFAULT_FILTERS);
  const visit = useMemo(() => ({
    states: {} as Record<string, SearchOutletAvailability>,
    inFlight: new Set<string>(),
    attempts: new Map<string, number>(),
  }), [locationKey, mode, session]);
  const activeVisit = useRef<typeof visit | null>(null);
  const [resultVisit, setResultVisit] = useState<typeof visit | null>(null);
  const [products, setProducts] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [stores, setStores] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [status, setStatus] = useState('');
  const [corrected, setCorrected] = useState<string | null>(null);
  const [recentSnapshot, setRecentSnapshot] = useState<{ session: object; terms: string[] } | null>(null);
  const recentSearches = !authLoading && recentSnapshot?.session === session ? recentSnapshot.terms : EMPTY_RECENTS;
  const [deliverySnapshot, setDeliverySnapshot] = useState<{ visit: typeof visit; states: Record<string, SearchOutletAvailability> } | null>(null);
  const [deliveryRetry, setDeliveryRetry] = useState(0);
  const visibleProducts = resultVisit === visit ? products : EMPTY_ROWS;
  const visibleStores = resultVisit === visit ? stores : EMPTY_ROWS;
  const deliveryByStore = deliverySnapshot?.visit === visit ? deliverySnapshot.states : EMPTY_DELIVERY;

  useLayoutEffect(() => {
    activeVisit.current = visit;
    return () => { activeVisit.current = null; };
  }, [visit]);

  // A pin visit owns its cache. Returning to the same coordinates starts a
  // new visit; an old response can neither publish nor release its locks.
  useEffect(() => {
    if (activeVisit.current !== visit) return;
    const storeIds = [...new Set([
      ...visibleStores.map((store: any) => String(store.id ?? '')).filter(Boolean),
      ...visibleProducts.map((product: any) => String(product.storeId ?? '')).filter(Boolean),
    ])];
    if (!storeIds.length) return;
    const publish = () => {
      if (activeVisit.current === visit) setDeliverySnapshot({ visit, states: { ...visit.states } });
    };
    if (!hasDeliveryPin) {
      let changed = false;
      for (const storeId of storeIds) {
        if (visit.states[storeId] !== 'unknown') { visit.states[storeId] = 'unknown'; changed = true; }
      }
      if (changed) publish();
      return;
    }

    const pending = storeIds.filter((storeId) => {
      const current = visit.states[storeId];
      const retryUnknown = current === 'unknown' && deliveryRetry > (visit.attempts.get(storeId) ?? 0);
      return (!current || retryUnknown) && !visit.inFlight.has(storeId);
    });
    if (!pending.length) return;
    for (const storeId of pending) {
      visit.inFlight.add(storeId);
      visit.attempts.set(storeId, deliveryRetry);
      visit.states[storeId] = 'checking';
    }
    publish();

    let cursor = 0;
    const worker = async () => {
      while (activeVisit.current === visit && cursor < pending.length) {
        const storeId = pending[cursor++];
        try {
          const result = await api.raw.checkServiceability({ lat: Number(lat), lng: Number(lng), storeId });
          if (activeVisit.current === visit) {
            visit.states[storeId] = resolveSearchOutletAvailability(result, storeId);
            publish();
          }
        } catch {
          if (activeVisit.current === visit) {
            visit.states[storeId] = 'unknown';
            publish();
          }
        } finally {
          visit.inFlight.delete(storeId);
        }
      }
    };
    void Promise.all(Array.from({ length: Math.min(4, pending.length) }, () => worker()));
  }, [api, visibleStores, visibleProducts, hasDeliveryPin, lat, lng, visit, deliveryRetry]);

  // Never hydrate ambiguous device-global history into a buyer session.
  useEffect(() => { void clearRecentSearches(); }, []);
  useLayoutEffect(() => {
    activeSession.current = session;
    setRecentSnapshot(null);
    return () => { activeSession.current = null; };
  }, [session]);

  const offsetRef = useRef(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reqIdRef = useRef(0);
  const loadMoreRef = useRef<object | null>(null);

  const resetPagination = useCallback(() => {
    offsetRef.current = 0;
    loadMoreRef.current = null;
    setLoadingMore(false);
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
      if (activeVisit.current !== visit) return;
      const reqId = ++reqIdRef.current;
      const current = () => activeVisit.current === visit && reqId === reqIdRef.current;
      if (!append) {
        loadMoreRef.current = null;
        setLoadingMore(false);
        setLoading(true);
      }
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
        if (!current()) return;
        const received = result.products?.length ?? 0;
        setResultVisit(visit);
        setProducts((prev) => {
          const seen = new Set<string>();
          return [...(append ? prev : []), ...(result.products ?? [])].filter((p) => {
            const id = String(p.id);
            if (seen.has(id)) return false;
            seen.add(id);
            return true;
          });
        });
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
        if (!current()) return;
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
        if (current()) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [api, mode, visit],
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
      // Replacement invalidates the old page owner as well as its rows.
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
    if (activeVisit.current !== visit) return;
    const owner = {};
    loadMoreRef.current = owner;
    setLoadingMore(true);
    void runSearch(query, category, filters, true).finally(() => {
      if (loadMoreRef.current === owner) {
        loadMoreRef.current = null;
        setLoadingMore(false);
      }
    });
  }, [hasMore, query, category, filters, loading, refreshing, status, runSearch, visit]);

  const clearQuery = useCallback(() => {
    setQueryState('');
    invalidateResults();
  }, [invalidateResults]);

  const commitRecent = useCallback(
    (term?: string) => {
      // Optional term: voice commits a transcript that isn't in `query`
      // state yet (setState is async; the closure would be stale).
      const q = (term ?? query).trim();
      if (!q || authLoading || activeSession.current !== session) return;
      setRecentSnapshot((prev) => ({
        session,
        terms: [q, ...(prev?.session === session ? prev.terms : EMPTY_RECENTS).filter((term) => term !== q)].slice(0, 10),
      }));
    },
    [query, authLoading, session],
  );

  const clearRecents = useCallback(() => {
    if (activeSession.current === session) setRecentSnapshot(null);
  }, [session]);

  const clear = useCallback(() => {
    if (activeSession.current !== session) return;
    clearQuery();
    setCategoryState('');
    clearRecents();
  }, [clearQuery, clearRecents, session]);

  // PG-01/PG-15: cancel pending debounce on unmount
  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = null;
      reqIdRef.current += 1;
    };
  }, []);

  useLayoutEffect(() => {
    if (previousSession.current !== session) {
      previousSession.current = session;
      setQueryState('');
      setFiltersState(DEFAULT_FILTERS);
      invalidateResults();
      return;
    }
    // A mode flip changes the store pool (food = cuisine stores, grocery =
    // the rest) — re-run the open query against the new pool.
    if (!query.trim()) return;
    prepareReplacementSearch();
    void runSearch(query, category, filters, false);
    // ponytail: re-run catalog when Food/Grocery flips; recents stay
    // (query/category/filters intentionally omitted from deps)
  }, [mode, locationKey, session, invalidateResults, prepareReplacementSearch]);

  return (
    <SearchCtx.Provider
      value={{
        query,
        setQuery,
        category,
        setCategory,
        filters,
        setFilters,
        products: visibleProducts,
        categories: resultVisit === visit ? categories : EMPTY_ROWS,
        stores: visibleStores,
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
      <RecentSearchCtx.Provider value={recentSearches}>{children}</RecentSearchCtx.Provider>
    </SearchCtx.Provider>
  );
}

export function useSearch(): SearchContextValue {
  const ctx = useContext(SearchCtx);
  if (!ctx) throw new Error('useSearch must be used inside SearchProvider');
  return ctx;
}
