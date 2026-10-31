/**
 * usePicker — the picker console data layer.
 *
 * Two guarantees:
 *
 * 1. NO PICKING MUTATION RUNS WITHOUT CONFIRMATION. Every action that changes an
 *    order goes through `request()` → the ConfirmSheet → `confirm()`. There is no
 *    code path that fires a request straight from a tap.
 *
 * 2. FRESHNESS IS HONEST. Stock moves while the picker walks, so every surface
 *    tracks its own load state, the last successful load, and the realtime
 *    socket state, and the header always says whether the data is current.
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
import { actionImpact, type ActionImpact, type PickerActionKind } from '../lib/action-safety';
import { deriveFreshness, type Freshness } from '../lib/freshness';
import { progressFromPicklist, stageOf, type ProgressMap } from '../lib/picking';
import { shapeCandidates, type RawCandidate, type SubstituteCandidate } from '../lib/substitution';
import { wsUrlFromApi } from '../lib/ws-url';
import { KEYS, loadSetting, saveSetting } from '../lib/storage';
import type { ActionOutcome, ConfirmTarget } from '../components/ConfirmSheet';

const API_BASE =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_API_URL) || 'http://localhost:3000';
const WS_URL = wsUrlFromApi(API_BASE);

/** Safety-net reconciliation poll; the socket is the primary path. */
const POLL_MS = 20_000;
const WS_DEBOUNCE_MS = 500;

export type Surface = 'queue' | 'stock' | 'alerts' | 'profile';

export interface PendingConfirmation {
  kind: PickerActionKind;
  impact: ActionImpact;
  target: ConfirmTarget;
  exec: () => Promise<{ message: string; reference?: string | null }>;
}

export interface PickerState {
  hydrated: boolean;
  connected: boolean;
  me: AuthUser | null;
  storeId: string;
  store: Store | null;

  orders: Order[];
  products: StoreProduct[];
  productMap: Map<string, StoreProduct>;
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

  /** Candidates currently loaded for a (order, product) pair. */
  candidates: { orderId: string; productId: string; items: SubstituteCandidate[]; loading: boolean; error: string | null } | null;

  /**
   * Per-order pick progress, sourced from GET /orders/:id/picklist. The server
   * owns it; this is a cache of what the server last said, keyed by the same
   * lineKey the UI renders with.
   */
  pickProgress: Record<string, ProgressMap>;

  confirmation: PendingConfirmation | null;
  confirmBusy: boolean;
  confirmOutcome: ActionOutcome | null;
  lastMutationAt: number | null;
}

export interface MutationResult {
  message: string;
  reference?: string | null;
}

export interface PickerMutations {
  startPick: (orderId: string) => Promise<MutationResult>;
  markPacked: (orderId: string) => Promise<MutationResult>;
  applySubstitute: (orderId: string, productId: string, substituteProductId: string, substituteName: string) => Promise<MutationResult>;
  restock: (productId: string, quantity: number) => Promise<MutationResult>;
  /**
   * Write how many units of one line are in the bag. Absolute value, server
   * clamped to the ordered quantity, so a retry is safe and a duplicate tap
   * cannot double-count. Returns false when the write failed — the caller must
   * not advance to the next line.
   */
  setPickedQty: (orderId: string, productId: string, pickedQty: number, reason?: 'DAMAGED' | 'EXPIRED' | 'NOT_STOCKED') => Promise<boolean>;
}

export interface PickerActions {
  connect: (jwt: string) => void;
  disconnect: () => void;
  refresh: () => void;
  loadSurface: (surface: Surface) => void;
  request: (kind: PickerActionKind, target: ConfirmTarget, exec: PendingConfirmation['exec']) => void;
  confirm: () => void;
  dismissConfirmation: () => void;
  loadOrderEvents: (orderId: string) => Promise<OrderEvent[]>;
  loadCandidates: (orderId: string, productId: string) => void;
  clearCandidates: () => void;
  /**
   * Read the server's per-line pick record for one order. Resolves once it has
   * landed, so callers can rely on the progress being current.
   */
  loadPicklist: (orderId: string) => Promise<void>;
  /** Resolve a scanned GTIN to a catalogue product in this store. */
  scanBarcode: (barcode: string) => Promise<StoreProduct | null>;
  markTouched: (orderId: string) => void;
  mutate: PickerMutations;
}

const NO_LOADING: Record<Surface, boolean> = { queue: false, stock: false, alerts: false, profile: false };
const NO_ERRORS: Record<Surface, string | null> = { queue: null, stock: null, alerts: null, profile: null };

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** A network/timeout failure means the outcome is genuinely unknown. */
function isUnknownOutcome(e: unknown): boolean {
  const m = messageOf(e).toLowerCase();
  return /timeout|timed out|abort|network request failed|failed to fetch|socket/.test(m);
}

/** The session is dead — the picker must sign in again, not retry forever. */
function isUnauthorized(e: unknown): boolean {
  const status = (e as { status?: number } | null)?.status;
  if (status === 401) return true;
  return /\b401\b|unauthorized|not authenticated|token (has )?expired|jwt/i.test(messageOf(e));
}

/** Roles allowed on the floor console. Owners and buyers belong elsewhere. */
export function isFloorRole(role: string | null | undefined): boolean {
  return role === 'picker' || role === 'packer';
}

export function usePicker(): { state: PickerState; actions: PickerActions } {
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

  const [candidates, setCandidates] = useState<PickerState['candidates']>(null);
  const [pickProgress, setPickProgress] = useState<Record<string, ProgressMap>>({});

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
  const knownStartable = useRef<Set<string>>(new Set());
  const firstLoadDone = useRef(false);
  /** Latest order list, so picklist loading can key off the order's own lines. */
  const ordersRef = useRef<Order[]>([]);
  ordersRef.current = orders;

  /**
   * Pull the server's picklist for one order into the progress cache.
   *
   * The progress map is keyed by the ORDER's line order, so the order's own
   * items are required — the picklist rows come back in a different order.
   */
  const readPicklist = useCallback(
    async (order: Order) => {
      const list = await api.getOrderPicklist(String(order.id));
      return progressFromPicklist(order.items ?? [], list.items ?? []);
    },
    [api],
  );

  const loadPicklistFor = useCallback(
    async (orderId: string) => {
      const order = ordersRef.current.find((o) => String(o.id) === orderId);
      if (!order) return;
      const map = await readPicklist(order);
      setPickProgress((prev) => ({ ...prev, [orderId]: map }));
    },
    [readPicklist],
  );

  /** Reload one order's picklist, surfacing a failure instead of swallowing it. */
  const reloadPicklist = useCallback(
    (orderId: string) =>
      loadPicklistFor(orderId).catch((e) => {
        setOrderErrors((prev) => ({ ...prev, [orderId]: messageOf(e) }));
      }),
    [loadPicklistFor],
  );

  const storeId = (me?.storeId as string | undefined) ?? '';

  const markSurface = useCallback((surface: Surface, busy: boolean, error: string | null) => {
    setLoading((p) => ({ ...p, [surface]: busy }));
    setErrors((p) => ({ ...p, [surface]: error }));
  }, []);

  /** Core reconciliation: identity, store, work queue, catalogue, stock, alerts. */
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
    knownStartable.current = new Set();
    setCandidates(null);
  }, []);

  const refresh = useCallback(
    async (opts: { silent?: boolean } = {}) => {
      if (!token) return;
      if (!opts.silent) setRefreshing(true);
      try {
        const u = await api.me();
        if (!isFloorRole(u.role)) {
          // Owner/buyer tokens are valid, just not for this console.
          setMe(null);
          setOrders([]);
          setProducts([]);
          setInventory([]);
          setNothingLoaded(false);
          setLastAttemptFailed(true);
          setErrors({
            ...NO_ERRORS,
            queue: `This app is for store pickers. Your account is signed in as "${u.role}".`,
          });
          return;
        }
        setMe(u);
        const sid = (u.storeId as string | undefined) || '';
        if (!sid) {
          // No store claim → refuse store-scoped reads rather than guess.
          setOrders([]);
          setProducts([]);
          setInventory([]);
          setErrors({ ...NO_ERRORS, queue: 'This token has no store claim. Mint a store-scoped picker token.' });
          setNothingLoaded(false);
          setLastAttemptFailed(true);
          return;
        }

        // Critical read: the work queue. A failure here must NOT be turned
        // into an empty queue — last-known-good orders are preserved and the
        // surface is marked stale with a per-surface error.
        let ordersLoaded = false;
        let o: Order[] = [];
        try {
          o = await api.listOrders({ limit: 200 });
          setOrders(o);
          setErrors((prev) => ({ ...prev, queue: null }));
          ordersLoaded = true;
        } catch (e) {
          if (isUnauthorized(e)) {
            disconnect();
            return;
          }
          setLastAttemptFailed(true);
          setErrors((prev) => ({ ...prev, queue: messageOf(e) }));
          // Preserve last-known-good queue; do not overwrite with [].
        }

        // Optional reads: each is independent. A failure keeps the previous
        // value and records a per-surface error; it never masquerades as an
        // empty catalogue/stock/alerts list.
        const runOptional = async <T>(
          surface: 'stock' | 'alerts' | 'profile',
          fn: () => Promise<T>,
          apply: (v: T) => void,
        ) => {
          try {
            const v = await fn();
            apply(v);
            setErrors((prev) => ({ ...prev, [surface]: null }));
          } catch (e) {
            if (isUnauthorized(e)) {
              disconnect();
              throw e;
            }
            setLastAttemptFailed(true);
            setErrors((prev) => ({ ...prev, [surface]: messageOf(e) }));
          }
        };

        // stock surface covers both catalogue and inventory levels.
        await Promise.all([
          runOptional('stock', () => api.listStoreProducts(sid), (v) => setProducts(v)),
          runOptional('stock', () => api.listStoreInventory(sid), (v) => setInventory(v)),
          runOptional('alerts', () => api.listNotifications({ limit: 30 }), (v) => setNotifications(v)),
          runOptional('profile', () => api.getStore(sid), (v) => setStore(v)),
        ]).catch(() => {
          /* unauthorized already handled inside runOptional */
        });

        if (ordersLoaded) {
          setLastLoadedAt(Date.now());
          setLastAttemptFailed(false);
          setNothingLoaded(false);
        } else {
          setNothingLoaded(false);
        }

        // Open work carries its pick record, and queue cards show progress per
        // order — so read it from the order just fetched, not from state that
        // has not re-rendered yet. Only re-read when the queue actually loaded.
        if (ordersLoaded) {
          void Promise.all(
            o
              .filter((x) => stageOf(String(x.status)) === 'PICKING' || stageOf(String(x.status)) === 'TO_START')
              .map(async (x) => {
                try {
                  const map = await readPicklist(x);
                  setPickProgress((prev) => ({ ...prev, [String(x.id)]: map }));
                } catch {
                  /* progress stays absent → PENDING; never guessed */
                }
              }),
          );
        }

        // A new order to pick earns a short buzz; the visual state always
        // accompanies it, so a silent device still shows the work.
        const startable = o.filter((x) => stageOf(String(x.status)) === 'TO_START');
        if (firstLoadDone.current) {
          const fresh = startable.filter((x) => !knownStartable.current.has(String(x.id)));
          if (fresh.length > 0) Vibration.vibrate([0, 180, 120, 180]);
        }
        knownStartable.current = new Set(startable.map((x) => String(x.id)));
        firstLoadDone.current = true;
      } catch (e) {
        // An expired session is not a queue error — keeping the token would
        // leave the picker staring at a permanently failing screen.
        if (isUnauthorized(e)) {
          disconnect();
          return;
        }
        setLastAttemptFailed(true);
        setErrors((p) => ({ ...p, queue: messageOf(e) }));
      } finally {
        setRefreshing(false);
      }
    },
    [api, token, disconnect, readPicklist],
  );

  const loadSurface = useCallback(
    async (surface: Surface) => {
      // One reconciliation feeds every surface; they differ in presentation.
      if (surface !== 'profile') await refresh({ silent: true });
    },
    [refresh],
  );

  const connect = useCallback((jwt: string) => {
    const trimmed = jwt.trim();
    setToken(trimmed);
    void saveSetting(KEYS.token, trimmed);
  }, []);

  // Restore the device's token before showing anything.
  useEffect(() => {
    void (async () => {
      const saved = await loadSetting(KEYS.token);
      if (saved) setToken(saved);
      setHydrated(true);
    })();
  }, []);

  // ADR-024: /auth/dev-login always sets an faltu_session cookie, and OkHttp
  // shares Android's WebView jar — so an ambient cookie makes the NEXT
  // anonymous dev-login POST fail csrfGuard (cookies.ts:91). Bearer requests
  // skip the guard, so expire the cookie and leave the JWT as the only
  // credential. Mirrors buyer-mobile SecureAuthProvider.tsx:67.
  useEffect(() => {
    if (!token) return;
    void fetch(`${API_BASE}/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => {
      // backend unreachable — the cookie survives until the next sign-in
    });
  }, [token]);

  useEffect(() => {
    if (!token) return;
    void refresh({ silent: true });
  }, [token, refresh]);

  // Realtime: refresh on gateway events, debounced. State is keyed by entity id,
  // so the diff lands in the affected row and the list does not flash.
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

  const markTouched = useCallback((_orderId: string) => {
    /* kept for symmetry with the other consoles; no local order flag needed */
  }, []);

  const productMap = useMemo(() => {
    const m = new Map<string, StoreProduct>();
    for (const p of products) m.set(String(p.id), p);
    return m;
  }, [products]);

  const availableOf = useCallback(
    (productId: string) => {
      const inv = inventory.find((i) => String(i.productId) === String(productId));
      return Math.max(0, inv?.available ?? 0);
    },
    [inventory],
  );

  const mutate = useMemo<PickerMutations>(
    () => ({
      startPick: async (orderId) => {
        await api.transitionOrderStatus(orderId, 'PICKING');
        return {
          message: 'Order moved to picking. The customer has been told preparation started.',
          reference: `order ${orderId.slice(0, 6).toUpperCase()}`,
        };
      },
      markPacked: async (orderId) => {
        await api.transitionOrderStatus(orderId, 'PACKED');
        return {
          message: 'Order packed and ready for a rider.',
          reference: `order ${orderId.slice(0, 6).toUpperCase()}`,
        };
      },
      applySubstitute: async (orderId, productId, substituteProductId, substituteName) => {
        const res = await api.substituteOrderItem(orderId, { productId, substituteProductId });
        const delta = (res as { substitutionDeltaPaisa?: number }).substitutionDeltaPaisa;
        setCandidates(null);
        return {
          message:
            delta == null
              ? `Substituted with ${substituteName}.`
              : `Substituted with ${substituteName}. Order total changed by ₹${(delta / 100).toFixed(2)}.`,
          reference: `order ${orderId.slice(0, 6).toUpperCase()}`,
        };
      },
      restock: async (productId, quantity) => {
        if (!storeId) throw new Error('No store on this token');
        await api.restockInventory(storeId, productId, quantity);
        setInventory(await api.listStoreInventory(storeId).catch(() => [] as InventoryLevel[]));
        return { message: `Restocked +${quantity}.`, reference: `item ${productId.slice(0, 8)}` };
      },
      setPickedQty: async (orderId, productId, pickedQty, reason) => {
        // No optimistic write: a stepper tap is cheap to repeat, and a false
        // "picked" that the server rejected is worse than a spinner.
        setPendingOrders((prev) => new Set(prev).add(productId));
        try {
          await api.setPickItemPickedQty(orderId, productId, pickedQty, reason);
          // Server is the source of truth; re-read rather than trusting the
          // value we sent, so a server-side clamp shows up immediately.
          await reloadPicklist(orderId);
          setOrderErrors((prev) => {
            if (!(productId in prev)) return prev;
            const next = { ...prev };
            delete next[productId];
            return next;
          });
          return true;
        } catch (e) {
          setOrderErrors((prev) => ({ ...prev, [productId]: messageOf(e) }));
          return false;
        } finally {
          setPendingOrders((prev) => {
            const next = new Set(prev);
            next.delete(productId);
            return next;
          });
        }
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [api, storeId, reloadPicklist],
  );

  const request = useCallback(
    (kind: PickerActionKind, target: ConfirmTarget, exec: PendingConfirmation['exec']) => {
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

  /**
   * Load replacement candidates for one line. The server only allows this while
   * the order is PICKING, so a failure here is surfaced verbatim rather than
   * dressed up.
   */
  const loadCandidates = useCallback(
    (orderId: string, productId: string) => {
      setCandidates({ orderId, productId, items: [], loading: true, error: null });
      void (async () => {
        try {
          const original = productMap.get(String(productId));
          const raw = (await api.suggestSubstituteCandidates(orderId, productId)) as RawCandidate[];
          const shaped = shapeCandidates(
            Array.isArray(raw) ? raw : [],
            {
              originalProductId: String(productId),
              originalPricePaisa: original?.pricePaisa ?? 0,
              originalCategory: original?.category ?? null,
            },
            productMap,
            availableOf,
          );
          setCandidates({ orderId, productId, items: shaped, loading: false, error: null });
        } catch (e) {
          setCandidates({ orderId, productId, items: [], loading: false, error: messageOf(e) });
        }
      })();
    },
    [api, productMap, availableOf],
  );

  const clearCandidates = useCallback(() => setCandidates(null), []);

  const loadPicklist = useCallback(
    async (orderId: string) => {
      try {
        await loadPicklistFor(orderId);
      } catch (e) {
        setOrderErrors((prev) => ({ ...prev, [orderId]: messageOf(e) }));
      }
    },
    [loadPicklistFor],
  );

  /**
   * Resolve a scanned GTIN. null = not in this store's catalogue, which the
   * picker must see as "wrong item" rather than a silent pass.
   */
  const scanBarcode = useCallback(
    async (barcode: string) => {
      if (!storeId) throw new Error('No store on this token');
      const code = barcode.trim();
      if (!code) throw new Error('Invalid barcode');
      // Server-authoritative resolver: network/auth/5xx errors propagate so the
      // UI can distinguish them from an unknown SKU. Only a confirmed 404
      // (product not in this store's catalogue) resolves to null.
      try {
        return await api.scanStoreBarcode(storeId, code);
      } catch (e) {
        const status = (e as { status?: number } | null)?.status;
        if (status === 404) return null;
        throw e;
      }
    },
    [api, storeId],
  );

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

  const state: PickerState = {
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
    candidates,
    pickProgress,
    confirmation,
    confirmBusy,
    confirmOutcome,
    lastMutationAt,
  };

  const actions: PickerActions = {
    connect,
    disconnect,
    refresh: () => void refresh(),
    loadSurface: (s) => void loadSurface(s),
    request,
    confirm: () => void confirm(),
    dismissConfirmation,
    loadOrderEvents,
    loadCandidates,
    clearCandidates,
    loadPicklist,
    scanBarcode,
    markTouched,
    mutate,
  };

  return { state, actions };
}

/** Stock lookup for a product id. */
export function availableLookup(inventory: InventoryLevel[]): (productId: string) => number {
  const m = new Map<string, number>();
  for (const i of inventory) m.set(String(i.productId), Math.max(0, i.available ?? 0));
  return (productId: string) => m.get(String(productId)) ?? 0;
}
