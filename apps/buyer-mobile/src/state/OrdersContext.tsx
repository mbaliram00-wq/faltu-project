/**
 * OrdersContext — orders list state + pagination.
 * Extracted from OrdersScreen.
 *
 * Concurrency:
 * - load: stale-response guard via loadReqIdRef
 * - loadMore: in-flight guard via loadMoreRef
 *
 * **Status:** Implemented (P0)
 */
import React, { createContext, useContext, useState, useCallback, useRef, useEffect, useLayoutEffect, useMemo } from 'react';
import type { Order } from '@faltu/api-client';
import { getApiClient } from '../infrastructure/apiClient';
import { logEvent } from '../observability/logger';
import { useSecureAuth } from './SecureAuthProvider';

const PAGE_SIZE = 20;
// P3-10: background refresh interval for active orders (30s)
const BACKGROUND_REFRESH_MS = 30_000;

export interface OrdersContextValue {
  orders: Order[];
  loading: boolean;
  refreshing: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  /** Set when the last load failed — lets screens show error, not "no orders". */
  error: string;
  load: () => Promise<void>;
  refresh: () => void;
  loadMore: () => void;
}

const OrdersCtx = createContext<OrdersContextValue | null>(null);

export function OrdersProvider({ children }: { children: React.ReactNode }) {
  const { token, loading: authLoading } = useSecureAuth();
  // Opaque credentials are not buyer IDs. Treat rotation as a new read
  // generation, without putting credentials in React keys or telemetry.
  const scope = useMemo(() => ({}), [token, authLoading]);
  const [stateScope, setStateScope] = useState(scope);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  const offsetRef = useRef(0);
  const loadReqIdRef = useRef(0);
  const pageReqIdRef = useRef(0);
  const firstPageInFlight = useRef(false);
  const loadMoreRef = useRef(false);
  const activeScope = useRef<object | null>(null);
  const canRead = Boolean(token && !authLoading);

  useLayoutEffect(() => {
    activeScope.current = scope;
    setStateScope(scope);
    setOrders([]);
    setLoading(false);
    setRefreshing(false);
    setHasMore(canRead);
    setLoadingMore(false);
    setError('');
    offsetRef.current = 0;
    firstPageInFlight.current = false;
    loadMoreRef.current = false;
    return () => {
      activeScope.current = null;
      loadReqIdRef.current += 1;
      pageReqIdRef.current += 1;
    };
  }, [scope, canRead]);

  const load = useCallback(async () => {
    if (!canRead || activeScope.current !== scope) return;
    const reqId = ++loadReqIdRef.current;
    const current = () => activeScope.current === scope && reqId === loadReqIdRef.current;
    // A first-page refresh owns the pagination cursor and invalidates any
    // older page request, including its finally/feedback state.
    pageReqIdRef.current += 1;
    loadMoreRef.current = false;
    setLoadingMore(false);
    firstPageInFlight.current = true;
    setLoading(true);
    try {
      const items = await getApiClient().listOrders({ limit: PAGE_SIZE, offset: 0 });
      if (!current()) return;
      setOrders(items);
      offsetRef.current = items.length;
      setHasMore(items.length === PAGE_SIZE);
      setError('');
    } catch (e: unknown) {
      if (!current()) return;
      logEvent('orders.load_error');
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (current()) {
        firstPageInFlight.current = false;
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [canRead, scope]);

  const refresh = useCallback(() => {
    if (!canRead || activeScope.current !== scope) return;
    setRefreshing(true);
    void load();
  }, [canRead, scope, load]);

  // Background refresh updates the first page in place without resetting the
  // pagination cursor or discarding already-loaded pages.
  const backgroundRefresh = useCallback(() => {
    if (!canRead || activeScope.current !== scope || firstPageInFlight.current || loadMoreRef.current) return;
    const loadReq = loadReqIdRef.current;
    const pageReq = pageReqIdRef.current;
    const current = () => activeScope.current === scope &&
      loadReq === loadReqIdRef.current && pageReq === pageReqIdRef.current;
    void (async () => {
      try {
        const items = await getApiClient().listOrders({ limit: PAGE_SIZE, offset: 0 });
        if (!current()) return;
        setOrders((prev) => {
          if (prev.length === 0) return items;
          const fresh = new Map(items.map((o) => [String(o.id), o]));
          const seen = new Set(prev.map((o) => String(o.id)));
          const updated = prev.map((o) => fresh.get(String(o.id)) ?? o);
          const added = items.filter((o) => !seen.has(String(o.id)));
          // Keep the pagination cursor aligned with the number of rows now
          // present, including newly surfaced orders, so "load more" cannot
          // re-fetch an already visible tail.
          if (added.length > 0) offsetRef.current += added.length;
          return [...added, ...updated];
        });
        setError('');
      } catch {
        if (current()) logEvent('orders.background_refresh_error');
      }
    })();
  }, [canRead, scope]);

  const loadMore = useCallback(() => {
    if (!canRead || activeScope.current !== scope || firstPageInFlight.current ||
        loadMoreRef.current || !hasMore || offsetRef.current === 0) return;
    const pageId = ++pageReqIdRef.current;
    const current = () => activeScope.current === scope && pageId === pageReqIdRef.current;
    const currentOffset = offsetRef.current;
    loadMoreRef.current = true;
    setLoadingMore(true);
    void (async () => {
      try {
        const items = await getApiClient().listOrders({ limit: PAGE_SIZE, offset: currentOffset });
        if (!current()) return;
        setOrders((prev) => {
          const seen = new Set(prev.map((o) => o.id));
          return [...prev, ...items.filter((item) => {
            if (seen.has(item.id)) return false;
            seen.add(item.id);
            return true;
          })];
        });
        offsetRef.current = currentOffset + items.length;
        setHasMore(items.length === PAGE_SIZE);
      } catch {
        if (current()) logEvent('orders.loadMore_error');
      } finally {
        if (current()) {
          loadMoreRef.current = false;
          setLoadingMore(false);
        }
      }
    })();
  }, [canRead, scope, hasMore]);

  // Never publish a prior credential generation, even before layout cleanup.
  const readCurrent = canRead && stateScope === scope;
  useEffect(() => {
    if (!readCurrent || !orders.some((o) =>
      !['DELIVERED', 'CANCELLED', 'REFUNDED', 'RETURNED', 'SETTLED', 'REJECTED'].includes(o.status),
    )) return;
    const timer = setInterval(() => {
      backgroundRefresh();
    }, BACKGROUND_REFRESH_MS);
    return () => clearInterval(timer);
  }, [orders, backgroundRefresh, readCurrent]);

  return (
    <OrdersCtx.Provider value={{
      orders: readCurrent ? orders : [],
      loading: readCurrent && loading,
      refreshing: readCurrent && refreshing,
      hasMore: readCurrent && hasMore,
      loadingMore: readCurrent && loadingMore,
      error: readCurrent ? error : '',
      load, refresh, loadMore,
    }}>
      {children}
    </OrdersCtx.Provider>
  );
}

export function useOrders(): OrdersContextValue {
  const ctx = useContext(OrdersCtx);
  if (!ctx) throw new Error('useOrders must be used inside OrdersProvider');
  return ctx;
}
