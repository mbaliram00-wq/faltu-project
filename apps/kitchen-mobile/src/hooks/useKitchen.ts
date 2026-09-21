/**
 * useKitchen — the KDS data layer: auth, board/inventory/alerts, live push,
 * per-order transition guards, and connection freshness.
 *
 * Real-time is WS-first with a slow reconciliation poll as the safety net
 * (same contract as the ops consoles). Transitions are server-authoritative:
 * a failed update never moves the card, it surfaces an inline retry.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Vibration } from 'react-native';
import {
  createApiClient,
  type AuthUser,
  type InventoryLevel,
  type Notification,
  type Order,
  type StoreProduct,
} from '@faltu/api-client';
import { connectOpsSocket, type OpsSocket } from '@faltu/utils/ws';
import type { ProductInfo } from '../components/OrderCard';
import { deriveConnection, wsUrlFromApi, type ConnectionState } from '../lib/connection';
import { KEYS, loadSetting, saveSetting } from '../lib/storage';
import type { Lang } from '../lib/strings';

const API_BASE =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_API_URL) || 'http://localhost:3000';
/** Derived from the API base — one env var for the whole app. */
const WS_URL = wsUrlFromApi(API_BASE);

/** Safety-net reconciliation poll; WS is the primary path. */
const POLL_MS = 20_000;
/** Collapse a burst of WS events into one refetch. */
const WS_DEBOUNCE_MS = 400;

export type Surface = 'board' | 'inventory' | 'alerts';

export interface KitchenState {
  /** Local settings restored — hold the connect gate until this is true. */
  hydrated: boolean;
  connected: boolean;
  me: AuthUser | null;
  storeId: string;
  orders: Order[];
  productMap: Map<string, ProductInfo>;
  products: StoreProduct[];
  inventoryMap: Map<string, InventoryLevel>;
  alerts: Notification[];
  unreadCount: number;
  lowStockCount: number;
  loading: Record<Surface, boolean>;
  refreshing: boolean;
  errors: Record<Surface, string | null>;
  pendingOrders: Set<string>;
  orderErrors: Record<string, string>;
  restocking: Set<string>;
  connection: ConnectionState;
  lastLoadedAt: number | null;
  focusOpen: boolean;
  soundOn: boolean;
  lang: Lang;
  /** Orders that arrived while the board was already open (drives the alert chip). */
  newOrderCount: number;
}

export interface KitchenActions {
  connect: (jwt: string) => void;
  disconnect: () => void;
  refresh: () => void;
  advance: (orderId: string, to: string) => void;
  restock: (productId: string) => void;
  markRead: (id: string) => void;
  markAllRead: () => void;
  setFocusOpen: (v: boolean) => void;
  setSoundOn: (v: boolean) => void;
  setLang: (l: Lang) => void;
  clearNewOrders: () => void;
}

const EMPTY_LOADING: Record<Surface, boolean> = { board: false, inventory: false, alerts: false };
const EMPTY_ERRORS: Record<Surface, string | null> = { board: null, inventory: null, alerts: null };

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function useKitchen(): { state: KitchenState; actions: KitchenActions } {
  const [hydrated, setHydrated] = useState(false);
  const [token, setToken] = useState('');
  const [storeId, setStoreId] = useState('');
  const [me, setMe] = useState<AuthUser | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [inventory, setInventory] = useState<InventoryLevel[]>([]);
  const [alerts, setAlerts] = useState<Notification[]>([]);
  const [loading, setLoading] = useState<Record<Surface, boolean>>(EMPTY_LOADING);
  const [refreshing, setRefreshing] = useState(false);
  const [errors, setErrors] = useState<Record<Surface, string | null>>(EMPTY_ERRORS);
  const [pendingOrders, setPendingOrders] = useState<Set<string>>(() => new Set());
  const [orderErrors, setOrderErrors] = useState<Record<string, string>>({});
  const [restocking, setRestocking] = useState<Set<string>>(() => new Set());
  const [lastLoadedAt, setLastLoadedAt] = useState<number | null>(null);
  const [lastAttemptFailed, setLastAttemptFailed] = useState(false);
  const [socketOpen, setSocketOpen] = useState(false);
  const [focusOpen, setFocusOpen] = useState(true);
  const [soundOn, setSoundOn] = useState(true);
  const [lang, setLang] = useState<Lang>('en');
  const [newOrderCount, setNewOrderCount] = useState(0);

  const api = useMemo(
    () => createApiClient({ baseUrl: API_BASE, getToken: () => token || null }),
    [token],
  );

  // Guards that must not depend on render state.
  const inFlight = useRef<Set<string>>(new Set());
  const knownIds = useRef<Set<string>>(new Set());
  const firstLoadDone = useRef(false);
  const wsDebounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const soundOnRef = useRef(soundOn);
  soundOnRef.current = soundOn;

  /** One full reconciliation: identity + all three surfaces. */
  const refresh = useCallback(
    async (opts: { silent?: boolean } = {}) => {
      if (!token) return;
      if (!opts.silent) setRefreshing(true);
      try {
        const [u, orderList, notes] = await Promise.all([
          api.me(),
          api.listOrders({ limit: 200 }).catch(() => [] as Order[]),
          api.listNotifications({ limit: 50 }).catch(() => [] as Notification[]),
        ]);
        setMe(u);

        // `/auth/me` does not carry a storeId for kitchen accounts, so the
        // working store is taken from the orders actually routed here — real
        // data, never a guess. No orders yet → stock stays unlinked.
        const sid = (u.storeId as string | undefined) || String(orderList[0]?.storeId ?? '');
        setStoreId(sid);

        const [prods, inv] = await Promise.all([
          sid ? api.listStoreProducts(sid).catch(() => [] as StoreProduct[]) : Promise.resolve([] as StoreProduct[]),
          sid ? api.listStoreInventory(sid).catch(() => [] as InventoryLevel[]) : Promise.resolve([] as InventoryLevel[]),
        ]);
        setOrders(orderList);
        setProducts(prods);
        setInventory(inv);
        setAlerts(notes);
        setLastLoadedAt(Date.now());
        setLastAttemptFailed(false);
        setErrors(EMPTY_ERRORS);

        // New-order alert: only once we have a baseline, so opening the board
        // does not buzz for the backlog already on screen.
        const paid = orderList.filter((o) => String(o.status) === 'PAYMENT_CONFIRMED');
        if (firstLoadDone.current) {
          const fresh = paid.filter((o) => !knownIds.current.has(String(o.id)));
          if (fresh.length > 0) {
            setNewOrderCount((n) => n + fresh.length);
            if (soundOnRef.current) Vibration.vibrate([0, 180, 120, 180]);
          }
        }
        knownIds.current = new Set(paid.map((o) => String(o.id)));
        firstLoadDone.current = true;
      } catch (e) {
        const msg = messageOf(e);
        setLastAttemptFailed(true);
        setErrors((prev) => ({ ...prev, board: msg }));
      } finally {
        setRefreshing(false);
      }
    },
    [api, token],
  );

  // Restore the shift's settings before showing anything.
  useEffect(() => {
    void (async () => {
      const [savedToken, savedLang, savedSound] = await Promise.all([
        loadSetting(KEYS.token),
        loadSetting(KEYS.lang),
        loadSetting(KEYS.sound),
      ]);
      if (savedToken) setToken(savedToken);
      if (savedLang === 'en' || savedLang === 'hi') setLang(savedLang);
      if (savedSound === 'off') setSoundOn(false);
      setHydrated(true);
    })();
  }, []);

  const connect = useCallback((jwt: string) => {
    const trimmed = jwt.trim();
    setToken(trimmed);
    void saveSetting(KEYS.token, trimmed);
  }, []);

  const disconnect = useCallback(() => {
    void saveSetting(KEYS.token, null);
    setToken('');
    setMe(null);
    setOrders([]);
    setProducts([]);
    setInventory([]);
    setAlerts([]);
    setLastLoadedAt(null);
    setLastAttemptFailed(false);
    firstLoadDone.current = false;
    knownIds.current = new Set();
  }, []);

  // Initial load on token.
  useEffect(() => {
    if (!token) return;
    void refresh({ silent: true });
  }, [token, refresh]);

  // Live push (primary) — re-subscribes whenever the token changes.
  useEffect(() => {
    if (!token) {
      setSocketOpen(false);
      return;
    }
    let socket: OpsSocket | null = null;
    try {
      socket = connectOpsSocket({
        url: WS_URL,
        getToken: () => token || null,
        onStatus: (s) => setSocketOpen(s === 'open'),
        onEvent: () => {
          if (wsDebounce.current) clearTimeout(wsDebounce.current);
          wsDebounce.current = setTimeout(() => void refresh({ silent: true }), WS_DEBOUNCE_MS);
        },
      });
    } catch {
      setSocketOpen(false); // no socket available — the poll still keeps us honest
    }
    return () => {
      if (wsDebounce.current) clearTimeout(wsDebounce.current);
      socket?.close();
      setSocketOpen(false);
    };
  }, [token, refresh]);

  // Reconciliation poll (safety net).
  useEffect(() => {
    if (!token) return;
    const id = setInterval(() => void refresh({ silent: true }), POLL_MS);
    return () => clearInterval(id);
  }, [token, refresh]);

  const advance = useCallback(
    async (orderId: string, to: string) => {
      if (inFlight.current.has(orderId)) return; // double-tap guard
      inFlight.current.add(orderId);
      setPendingOrders((prev) => new Set(prev).add(orderId));
      setOrderErrors((prev) => {
        const next = { ...prev };
        delete next[orderId];
        return next;
      });
      try {
        await api.transitionOrderStatus(orderId, to);
        await refresh({ silent: true });
      } catch (e) {
        // Server rejected the move — leave the card exactly as the server has it.
        setOrderErrors((prev) => ({ ...prev, [orderId]: messageOf(e) }));
      } finally {
        inFlight.current.delete(orderId);
        setPendingOrders((prev) => {
          const next = new Set(prev);
          next.delete(orderId);
          return next;
        });
      }
    },
    [api, refresh],
  );

  const restock = useCallback(
    async (productId: string) => {
      if (!storeId) return;
      if (restocking.has(productId)) return;
      setRestocking((prev) => new Set(prev).add(productId));
      try {
        await api.restockInventory(storeId, productId, 10);
        setInventory(await api.listStoreInventory(storeId));
        setErrors((p) => ({ ...p, inventory: null }));
      } catch (e) {
        setErrors((p) => ({ ...p, inventory: messageOf(e) }));
      } finally {
        setRestocking((prev) => {
          const next = new Set(prev);
          next.delete(productId);
          return next;
        });
      }
    },
    [api, storeId, restocking],
  );

  const markRead = useCallback(
    async (id: string) => {
      setAlerts((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
      try {
        await api.markNotificationRead(id);
      } catch {
        setAlerts((prev) => prev.map((n) => (n.id === id ? { ...n, read: false } : n)));
      }
    },
    [api],
  );

  const markAllRead = useCallback(async () => {
    const snapshot = alerts;
    setAlerts((prev) => prev.map((n) => ({ ...n, read: true })));
    try {
      await api.markAllNotificationsRead();
    } catch {
      setAlerts(snapshot); // revert — never show read when the server said no
    }
  }, [api, alerts]);

  const productMap = useMemo(() => {
    const m = new Map<string, ProductInfo>();
    for (const p of products) {
      m.set(String(p.id), {
        name: p.name,
        veg: p.veg === true || p.veg === 'true',
      });
    }
    return m;
  }, [products]);

  const inventoryMap = useMemo(() => {
    const m = new Map<string, InventoryLevel>();
    for (const i of inventory) m.set(String(i.productId), i);
    return m;
  }, [inventory]);

  const unreadCount = useMemo(() => alerts.filter((n) => !n.read).length, [alerts]);

  const lowStockCount = useMemo(
    () => products.filter((p) => (inventoryMap.get(String(p.id))?.available ?? 0) <= 5).length,
    [products, inventoryMap],
  );

  const connection = useMemo(
    () =>
      deriveConnection({
        hasToken: !!token,
        socketOpen,
        lastLoadedAt,
        lastAttemptFailed,
        now: Date.now(),
      }),
    // lastLoadedAt changes on every successful refresh, which is exactly when
    // freshness needs re-evaluating.
    [token, socketOpen, lastLoadedAt, lastAttemptFailed],
  );

  const state: KitchenState = {
    hydrated,
    connected: !!token,
    me,
    storeId,
    orders,
    productMap,
    products,
    inventoryMap,
    alerts,
    unreadCount,
    lowStockCount,
    loading,
    refreshing,
    errors,
    pendingOrders,
    orderErrors,
    restocking,
    connection,
    lastLoadedAt,
    focusOpen,
    soundOn,
    lang,
    newOrderCount,
  };

  const actions: KitchenActions = {
    connect,
    disconnect,
    refresh: () => void refresh(),
    advance: (id, to) => void advance(id, to),
    restock: (id) => void restock(id),
    markRead: (id) => void markRead(id),
    markAllRead: () => void markAllRead(),
    setFocusOpen,
    setSoundOn: (v) => {
      setSoundOn(v);
      void saveSetting(KEYS.sound, v ? 'on' : 'off');
    },
    setLang: (l) => {
      setLang(l);
      void saveSetting(KEYS.lang, l);
    },
    clearNewOrders: () => setNewOrderCount(0),
  };

  return { state, actions };
}
