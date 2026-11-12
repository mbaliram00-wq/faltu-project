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
import React, { createContext, useContext, useState, useCallback, useRef, useEffect } from 'react';
import type { Order } from '@faltu/api-client';
import { getApiClient } from '../infrastructure/apiClient';
import { logEvent } from '../observability/logger';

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
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  const offsetRef = useRef(0);
  const loadReqIdRef = useRef(0);
  const loadMoreRef = useRef(false);

  // PG-02: stale-response guard — rapid refresh calls resolved via reqId
  const load = useCallback(async () => {
    const reqId = ++loadReqIdRef.current;
    const api = getApiClient();
    setLoading(true);
    try {
      const items = await api.listOrders({ limit: PAGE_SIZE, offset: 0 });
      if (reqId !== loadReqIdRef.current) return; // stale
      setOrders(items);
      offsetRef.current = items.length;
      setHasMore(items.length === PAGE_SIZE);
      setError('');
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      logEvent('orders.load_error', { error: msg });
      if (reqId === loadReqIdRef.current) {
        // Preserve the last server-confirmed page. A failed refresh is not an
        // empty order history; consumers can show stale data with a warning.
        setError(msg);
      }
    } finally {
      if (reqId === loadReqIdRef.current) setLoading(false);
    }
  }, []);

  const refresh = useCallback(() => {
    setRefreshing(true);
    offsetRef.current = 0;
    void load().finally(() => setRefreshing(false));
  }, [load]);

  // PG-11: loadMore in-flight guard
  const loadMore = useCallback(() => {
    if (loadMoreRef.current || !hasMore) return;
    const api = getApiClient();
    loadMoreRef.current = true;
    setLoadingMore(true);
    const currentOffset = offsetRef.current;
    void (async () => {
      try {
        const items = await api.listOrders({ limit: PAGE_SIZE, offset: currentOffset });
        if (!loadMoreRef.current) return; // guard check
        // onEndReached can fire before the initial load resolves (empty list),
        // so this page may overlap `orders` — dedupe or FlatList gets twin keys
        setOrders((prev) => {
          const seen = new Set(prev.map((o) => o.id));
          return [...prev, ...items.filter((i) => !seen.has(i.id))];
        });
        offsetRef.current = currentOffset + items.length;
        setHasMore(items.length === PAGE_SIZE);
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        logEvent('orders.loadMore_error', { error: msg, offset: currentOffset });
      } finally {
        loadMoreRef.current = false;
        setLoadingMore(false);
      }
    })();
  }, [hasMore]);

  // P3-10: background refresh for active orders
  useEffect(() => {
    const hasActive = orders.some((o) =>
      !['DELIVERED', 'CANCELLED', 'REFUNDED', 'RETURNED', 'SETTLED', 'REJECTED'].includes(o.status),
    );
    if (!hasActive) return;
    const timer = setInterval(() => {
      void load();
    }, BACKGROUND_REFRESH_MS);
    return () => clearInterval(timer);
  }, [orders, load]);

  return (
    <OrdersCtx.Provider value={{ orders, loading, refreshing, hasMore, loadingMore, error, load, refresh, loadMore }}>
      {children}
    </OrdersCtx.Provider>
  );
}

export function useOrders(): OrdersContextValue {
  const ctx = useContext(OrdersCtx);
  if (!ctx) throw new Error('useOrders must be used inside OrdersProvider');
  return ctx;
}
