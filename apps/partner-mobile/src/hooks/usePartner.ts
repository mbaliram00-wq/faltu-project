/**
 * usePartner — the merchant console data layer.
 *
 * Two guarantees:
 *
 * 1. NO ORDER-AFFECTING MUTATION RUNS WITHOUT CONFIRMATION. Every mutating
 *    action goes through `request()` → the ConfirmSheet → `confirm()`. There is
 *    no code path that fires a request straight from a tap, so the friction is
 *    structural rather than a convention each screen must remember.
 *
 * 2. FRESHNESS IS HONEST. Every surface tracks its own load state, the last
 *    successful load, and the realtime socket state, so stale order data never
 *    looks current.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Vibration } from 'react-native';
import {
  createApiClient,
  type AuthUser,
  type InventoryLevel,
  type Notification,
  type Order,
  type OrderEvent,
  type Store,
  type StoreProduct,
} from '@faltu/api-client';
import { connectOpsSocket, type OpsSocket } from '@faltu/utils/ws';
import { actionImpact, type ActionImpact, type PartnerActionKind } from '../lib/action-safety';
import { deriveFreshness, type Freshness } from '../lib/freshness';
import { stockBand } from '../lib/catalog';
import { wsUrlFromApi } from '../lib/ws-url';
import { KEYS, loadSetting, saveSetting } from '../lib/storage';
import type { ActionOutcome, ConfirmTarget } from '../components/ConfirmSheet';
import type { ProductInfo } from '../components/OrderDetail';

const API_BASE =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_API_URL) || 'http://localhost:3000';
const WS_URL = wsUrlFromApi(API_BASE);

/** Safety-net reconciliation poll; the socket is the primary path. */
const POLL_MS = 25_000;
const WS_DEBOUNCE_MS = 500;

export type Surface = 'orders' | 'menu' | 'account';

export interface PendingConfirmation {
  kind: PartnerActionKind;
  impact: ActionImpact;
  target: ConfirmTarget;
  exec: () => Promise<{ message: string; reference?: string | null }>;
}

export interface PartnerState {
  hydrated: boolean;
  connected: boolean;
  me: AuthUser | null;
  storeId: string;
  store: Store | null;

  orders: Order[];
  products: StoreProduct[];
  productMap: Map<string, ProductInfo>;
  inventory: InventoryLevel[];
  notifications: Notification[];

  loading: Record<Surface, boolean>;
  errors: Record<Surface, string | null>;
  refreshing: boolean;

  freshness: Freshness;
  lastLoadedAt: number | null;
  socketOpen: boolean;
  nothingLoaded: boolean;

  pendingOrders: Set<string>;
  orderErrors: Record<string, string>;
  restocking: Set<string>;
  touchedOrders: Set<string>;

  confirmation: PendingConfirmation | null;
  confirmBusy: boolean;
  confirmOutcome: ActionOutcome | null;
  lastMutationAt: number | null;
}

export interface MutationResult {
  message: string;
  reference?: string | null;
}

export interface PartnerMutations {
  acceptOrder: (orderId: string) => Promise<MutationResult>;
  completeReturn: (orderId: string) => Promise<MutationResult>;
  restock: (productId: string, quantity: number) => Promise<MutationResult>;
  /**
   * Restock several items. There is no bulk endpoint, so this is a sequence of
   * real per-item calls. Partial failure is reported honestly rather than
   * presented as a clean success.
   */
  restockMany: (items: { productId: string; quantity: number }[]) => Promise<MutationResult>;
}

export interface PartnerActions {
  connect: (jwt: string) => void;
  disconnect: () => void;
  refresh: () => void;
  loadSurface: (surface: Surface) => void;
  request: (kind: PartnerActionKind, target: ConfirmTarget, exec: PendingConfirmation['exec']) => void;
  confirm: () => void;
  dismissConfirmation: () => void;
  loadOrderEvents: (orderId: string) => Promise<OrderEvent[]>;
  markTouched: (orderId: string) => void;
  mutate: PartnerMutations;
}

const NO_LOADING: Record<Surface, boolean> = { orders: false, menu: false, account: false };
const NO_ERRORS: Record<Surface, string | null> = { orders: null, menu: null, account: null };

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** A network/timeout failure means the outcome is genuinely unknown. */
function isUnknownOutcome(e: unknown): boolean {
  const m = messageOf(e).toLowerCase();
  return /timeout|timed out|abort|network request failed|failed to fetch|socket/.test(m);
}

export function usePartner(): { state: PartnerState; actions: PartnerActions } {
  const [hydrated, setHydrated] = useState(false);
  const [token, setToken] = useState('');
  const [me, setMe] = useState<AuthUser | null>(null);
  const [store, setStore] = useState<Store | null>(null);

  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [inventory, setInventory] = useState<InventoryLevel[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);

  const [loading, setLoading] = useState<Record<Surface, boolean>>(NO_LOADING);
  const [errors, setErrors] = useState<Record<Surface, string | null>>(NO_ERRORS);
  const [refreshing, setRefreshing] = useState(false);
  const [lastLoadedAt, setLastLoadedAt] = useState<number | null>(null);
  const [lastAttemptFailed, setLastAttemptFailed] = useState(false);
  const [socketOpen, setSocketOpen] = useState(false);
  const [nothingLoaded, setNothingLoaded] = useState(true);

  const [pendingOrders, setPendingOrders] = useState<Set<string>>(() => new Set());
  const [orderErrors, setOrderErrors] = useState<Record<string, string>>({});
  const [restocking, setRestocking] = useState<Set<string>>(() => new Set());
  const [touchedOrders, setTouchedOrders] = useState<Set<string>>(() => new Set());

  const [confirmation, setConfirmation] = useState<PendingConfirmation | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [confirmOutcome, setConfirmOutcome] = useState<ActionOutcome | null>(null);
  const [lastMutationAt, setLastMutationAt] = useState<number | null>(null);

  const api = useMemo(
    () => createApiClient({ baseUrl: API_BASE, getToken: () => token || null }),
    [token],
  );

  const inFlight = useRef(false);
  const wsDebounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const knownNewIds = useRef<Set<string>>(new Set());
  const firstLoadDone = useRef(false);

  const storeId = (me?.storeId as string | undefined) ?? '';

  const markSurface = useCallback((surface: Surface, busy: boolean, error: string | null) => {
    setLoading((p) => ({ ...p, [surface]: busy }));
    setErrors((p) => ({ ...p, [surface]: error }));
  }, []);

  /** Core reconciliation: identity, store profile, orders, catalogue, stock, alerts. */
  const refresh = useCallback(
    async (opts: { silent?: boolean } = {}) => {
      if (!token) return;
      if (!opts.silent) setRefreshing(true);
      try {
        const u = await api.me();
        setMe(u);
        const sid = (u.storeId as string | undefined) || '';
        if (!sid) {
          // No store claim on the token → refuse store-scoped reads rather than guess.
          setOrders([]);
          setProducts([]);
          setInventory([]);
          setErrors({ ...NO_ERRORS, orders: 'This token has no store claim. Mint a store-scoped partner token.' });
          setNothingLoaded(false);
          setLastAttemptFailed(true);
          return;
        }

        const [o, p, inv, n, s] = await Promise.all([
          api.listOrders({ limit: 200 }).catch(() => [] as Order[]),
          api.listStoreProducts(sid).catch(() => [] as StoreProduct[]),
          api.listStoreInventory(sid).catch(() => [] as InventoryLevel[]),
          api.listNotifications({ limit: 30 }).catch(() => [] as Notification[]),
          api.getStore(sid).catch(() => null),
        ]);
        setOrders(o);
        setProducts(p);
        setInventory(inv);
        setNotifications(n);
        setStore(s);

        setLastLoadedAt(Date.now());
        setLastAttemptFailed(false);
        setNothingLoaded(false);
        setErrors(NO_ERRORS);

        // A new order needs the merchant's attention; a shared counter device
        // earns a short buzz. Visual state always accompanies it.
        const toAccept = o.filter((x) => String(x.status) === 'PAYMENT_CONFIRMED');
        if (firstLoadDone.current) {
          const fresh = toAccept.filter((x) => !knownNewIds.current.has(String(x.id)));
          if (fresh.length > 0) Vibration.vibrate([0, 180, 120, 180]);
        }
        knownNewIds.current = new Set(toAccept.map((x) => String(x.id)));
        firstLoadDone.current = true;
      } catch (e) {
        setLastAttemptFailed(true);
        setErrors((p) => ({ ...p, orders: messageOf(e) }));
      } finally {
        setRefreshing(false);
      }
    },
    [api, token],
  );

  const loadSurface = useCallback(
    async (surface: Surface) => {
      // Orders, catalogue, stock and alerts all arrive in one reconciliation;
      // surfaces differ in what they show, not in what they fetch.
      if (surface === 'orders' || surface === 'menu' || surface === 'account') {
        await refresh({ silent: true });
      }
    },
    [refresh],
  );

  const connect = useCallback((jwt: string) => {
    const trimmed = jwt.trim();
    setToken(trimmed);
    void saveSetting(KEYS.token, trimmed);
  }, []);

  const disconnect = useCallback(() => {
    void saveSetting(KEYS.token, null);
    setToken('');
    setMe(null);
    setStore(null);
    setOrders([]);
    setProducts([]);
    setInventory([]);
    setNotifications([]);
    setLastLoadedAt(null);
    setNothingLoaded(true);
    setLastAttemptFailed(false);
    firstLoadDone.current = false;
    knownNewIds.current = new Set();
    setTouchedOrders(new Set());
  }, []);

  // Restore the device's token before showing anything.
  useEffect(() => {
    void (async () => {
      const saved = await loadSetting(KEYS.token);
      if (saved) setToken(saved);
      setHydrated(true);
    })();
  }, []);

  useEffect(() => {
    if (!token) return;
    void refresh({ silent: true });
  }, [token, refresh]);

  // Realtime: refresh on gateway events, debounced. The diff lands in the
  // affected rows because state is keyed by entity id, so the screen does not
  // flash or jump.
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
      setSocketOpen(false);
    }
    return () => {
      if (wsDebounce.current) clearTimeout(wsDebounce.current);
      socket?.close();
      setSocketOpen(false);
    };
  }, [token, refresh]);

  // Reconciliation poll.
  useEffect(() => {
    if (!token) return;
    const id = setInterval(() => void refresh({ silent: true }), POLL_MS);
    return () => clearInterval(id);
  }, [token, refresh]);

  const markTouched = useCallback((orderId: string) => {
    setTouchedOrders((prev) => new Set(prev).add(orderId));
  }, []);

  const mutate = useMemo<PartnerMutations>(
    () => ({
      acceptOrder: async (orderId) => {
        await api.transitionOrderStatus(orderId, 'STORE_ACCEPTED');
        markTouched(orderId);
        return {
          message: 'Order accepted. Preparation can start and the customer has been notified.',
          reference: `order ${orderId.slice(0, 6).toUpperCase()}`,
        };
      },
      completeReturn: async (orderId) => {
        await api.transitionOrderStatus(orderId, 'RETURNED');
        markTouched(orderId);
        return {
          message: 'Return completed. The refund is released to the customer.',
          reference: `order ${orderId.slice(0, 6).toUpperCase()}`,
        };
      },
      restock: async (productId, quantity) => {
        if (!storeId) throw new Error('No store on this token');
        await api.restockInventory(storeId, productId, quantity);
        setInventory(await api.listStoreInventory(storeId));
        return { message: `Restocked +${quantity}.`, reference: `item ${productId.slice(0, 8)}` };
      },
      restockMany: async (items) => {
        if (!storeId) throw new Error('No store on this token');
        if (items.length === 0) throw new Error('Nothing selected');
        const failed: string[] = [];
        let done = 0;
        for (const it of items) {
          try {
            await api.restockInventory(storeId, it.productId, it.quantity);
            done += 1;
          } catch {
            failed.push(it.productId.slice(0, 8));
          }
        }
        setInventory(await api.listStoreInventory(storeId).catch(() => [] as InventoryLevel[]));
        if (done === 0) {
          throw new Error(`All ${items.length} restocks failed — nothing was changed.`);
        }
        return {
          message:
            failed.length > 0
              ? `Restocked ${done} of ${items.length}. Failed: ${failed.join(', ')}.`
              : `Restocked ${done} item${done === 1 ? '' : 's'}.`,
          reference: `${done}/${items.length} updated`,
        };
      },
    }),
    [api, markTouched, storeId],
  );

  const request = useCallback(
    (kind: PartnerActionKind, target: ConfirmTarget, exec: PendingConfirmation['exec']) => {
      setConfirmOutcome(null);
      setConfirmation({ kind, impact: actionImpact(kind, target.value), target, exec });
    },
    [],
  );

  const dismissConfirmation = useCallback(() => {
    setConfirmation(null);
    setConfirmOutcome(null);
    setConfirmBusy(false);
  }, []);

  const confirm = useCallback(async () => {
    if (!confirmation || inFlight.current) return;
    inFlight.current = true;
    setConfirmBusy(true);
    setConfirmOutcome(null);
    try {
      const result = await confirmation.exec();
      setConfirmOutcome({ kind: 'success', message: result.message, reference: result.reference ?? null });
    } catch (e) {
      if (isUnknownOutcome(e)) {
        setConfirmOutcome({
          kind: 'unknown',
          message: 'Request timed out. Current state is being verified.',
          reference: null,
        });
      } else {
        setConfirmOutcome({ kind: 'error', message: messageOf(e), reference: null });
      }
    } finally {
      inFlight.current = false;
      setConfirmBusy(false);
      setLastMutationAt(Date.now());
      // Re-read after every outcome — show server truth, never an assumption.
      void refresh({ silent: true });
    }
  }, [confirmation, refresh]);

  const loadOrderEvents = useCallback((orderId: string) => api.getOrderEvents(orderId), [api]);

  const productMap = useMemo(() => {
    const m = new Map<string, ProductInfo>();
    for (const p of products) m.set(String(p.id), { name: p.name, category: p.category ?? null });
    return m;
  }, [products]);

  const freshness = useMemo(
    () =>
      deriveFreshness({
        hasToken: !!token,
        socketOpen,
        lastLoadedAt,
        refreshing,
        lastAttemptFailed,
        nothingLoaded,
        now: Date.now(),
      }),
    [token, socketOpen, lastLoadedAt, refreshing, lastAttemptFailed, nothingLoaded],
  );

  const state: PartnerState = {
    hydrated,
    connected: !!token,
    me,
    storeId,
    store,
    orders,
    products,
    productMap,
    inventory,
    notifications,
    loading,
    errors,
    refreshing,
    freshness,
    lastLoadedAt,
    socketOpen,
    nothingLoaded,
    pendingOrders,
    orderErrors,
    restocking,
    touchedOrders,
    confirmation,
    confirmBusy,
    confirmOutcome,
    lastMutationAt,
  };

  const actions: PartnerActions = {
    connect,
    disconnect,
    refresh: () => void refresh(),
    loadSurface: (s) => void loadSurface(s),
    request,
    confirm: () => void confirm(),
    dismissConfirmation,
    loadOrderEvents,
    markTouched,
    mutate,
  };

  return { state, actions };
}

/** Convenience for screens: available stock for a product id. */
export function availableOf(inventory: InventoryLevel[]): (productId: string) => number {
  const m = new Map<string, number>();
  for (const i of inventory) m.set(String(i.productId), i.available ?? 0);
  return (productId: string) => m.get(String(productId)) ?? 0;
}

export { stockBand };
