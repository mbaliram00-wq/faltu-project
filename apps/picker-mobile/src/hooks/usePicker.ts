/**
 * usePicker — the picker console data layer.
 *
 * Two guarantees:
 *
 * 1. HIGH-IMPACT ORDER ACTIONS REQUIRE CONFIRMATION. Start/pack/substitution
 *    actions go through `request()` → ConfirmSheet → `confirm()`. Frequent line
 *    quantity edits are absolute, order-locked server writes with no optimistic UI.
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
import { createIdempotencyKeyStore, runIdempotentMutation } from '@faltu/utils/idempotency';
import { actionImpact, substitutionRefreshMessage, type ActionImpact, type PickerActionKind } from '../lib/action-safety';
import { deriveFreshness, type Freshness } from '../lib/freshness';
import { pickLineMutationKey, progressFromPicklist, stageOf, type ProgressMap } from '../lib/picking';
import { shapeCandidates, type RawCandidate, type SubstituteCandidate } from '../lib/substitution';
import { wsUrlFromApi } from '../lib/ws-url';
import { KEYS, loadSetting, saveSetting } from '../lib/storage';
import { isLatestRequest, runLatestRead, runInboxMutation } from '../lib/latest-request';
import type { ActionOutcome, ConfirmTarget } from '../components/ConfirmSheet';

const API_BASE =
  (typeof process !== 'undefined' && process.env.EXPO_PUBLIC_API_URL) || 'http://localhost:3000';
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
  /** True only after this session has successfully read the inventory endpoint. */
  inventoryLoaded: boolean;
  /** Latest inventory-read failure; cached levels remain visible but writes are blocked. */
  stockLevelsError: string | null;
  notifications: Notification[];

  loading: Record<Surface, boolean>;
  errors: Record<Surface, string | null>;
  refreshing: boolean;

  freshness: Freshness;
  lastLoadedAt: number | null;
  socketOpen: boolean;
  nothingLoaded: boolean;

  /** Order IDs with a line write in flight; all line controls and pack actions are locked. */
  pendingOrders: Set<string>;
  orderErrors: Record<string, string>;
  /** Per-line failures keyed by pickLineMutationKey(orderId, productId). */
  lineErrors: Record<string, string>;
  restocking: Set<string>;

  /** Candidates currently loaded for a (order, product) pair. */
  candidates: { orderId: string; productId: string; items: SubstituteCandidate[]; loading: boolean; error: string | null } | null;

  /**
   * Per-order pick progress, sourced from GET /orders/:id/picklist and the
   * updated response from PATCH /orders/:id/picklist/item. The server owns it;
   * this is a cache of what the server last said, keyed by the same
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
  markAlertsRead: (id?: string) => Promise<void>;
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
  const [inventoryLoaded, setInventoryLoaded] = useState(false);
  const [stockLevelsError, setStockLevelsError] = useState<string | null>(null);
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
  const [lineErrors, setLineErrors] = useState<Record<string, string>>({});
  const [restocking, setRestocking] = useState<Set<string>>(() => new Set());
  const stockMutationAttempts = useRef(createIdempotencyKeyStore());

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
  const refreshRequestId = useRef(0);
  const inboxReadId = useRef(0);
  const inboxPending = useRef(0);
  const sessionGeneration = useRef(0);
  const picklistReadIds = useRef(new Map<string, number>());
  const candidateRequestId = useRef(0);
  const pendingOrderLocks = useRef(new Map<string, number>());
  const pendingActionId = useRef(0);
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
    async (orderId: string, orderOverride?: Order) => {
      // A line write owns this order until its PATCH response supplies the new
      // authoritative picklist. Do not let a background GET race and overwrite it.
      if (pendingOrderLocks.current.has(orderId)) return;
      const order = orderOverride ?? ordersRef.current.find((o) => String(o.id) === orderId);
      if (!order) return;
      const requestId = (picklistReadIds.current.get(orderId) ?? 0) + 1;
      const generation = sessionGeneration.current;
      picklistReadIds.current.set(orderId, requestId);
      let map: ProgressMap;
      try {
        map = await readPicklist(order);
      } catch (e) {
        // A superseded GET must not publish an error after a newer PATCH succeeds.
        if (
          generation !== sessionGeneration.current ||
          picklistReadIds.current.get(orderId) !== requestId ||
          pendingOrderLocks.current.has(orderId)
        ) return;
        throw e;
      }
      if (
        generation !== sessionGeneration.current ||
        picklistReadIds.current.get(orderId) !== requestId ||
        pendingOrderLocks.current.has(orderId)
      ) return;
      setPickProgress((prev) => ({ ...prev, [orderId]: map }));
      setOrderErrors((prev) => {
        if (!(orderId in prev)) return prev;
        const next = { ...prev };
        delete next[orderId];
        return next;
      });
    },
    [readPicklist],
  );

  const storeId = (me?.storeId as string | undefined) ?? '';

  const markSurface = useCallback((surface: Surface, busy: boolean, error: string | null) => {
    setLoading((p) => ({ ...p, [surface]: busy }));
    setErrors((p) => ({ ...p, [surface]: error }));
  }, []);

  /** Clear all cached operational data after auth is revoked or the user signs out. */
  const disconnect = useCallback(() => {
    sessionGeneration.current += 1;
    inFlight.current = false;
    setConfirmation(null);
    setConfirmOutcome(null);
    setConfirmBusy(false);
    inboxPending.current = 0;
    inboxReadId.current += 1;
    refreshRequestId.current += 1;
    pendingOrderLocks.current.clear();
    picklistReadIds.current.clear();
    candidateRequestId.current += 1;
    stockMutationAttempts.current.clear();
    void saveSetting(KEYS.token, null);
    setToken('');
    setMe(null);
    setStore(null);
    setOrders([]);
    setProducts([]);
    setInventory([]);
    setInventoryLoaded(false);
    setStockLevelsError(null);
    setNotifications([]);
    setPendingOrders(new Set());
    setRestocking(new Set());
    setOrderErrors({});
    setLineErrors({});
    setPickProgress({});
    setLastLoadedAt(null);
    setRefreshing(false);
    setLoading(NO_LOADING);
    setErrors(NO_ERRORS);
    setNothingLoaded(true);
    setLastAttemptFailed(false);
    firstLoadDone.current = false;
    knownStartable.current = new Set();
    setCandidates(null);
  }, []);

  const refresh = useCallback(
    async (opts: { silent?: boolean } = {}) => {
      if (!token) return;
      const requestId = ++refreshRequestId.current;
      const generation = sessionGeneration.current;
      const isCurrent = () =>
        requestId === refreshRequestId.current && generation === sessionGeneration.current;
      if (!opts.silent) setRefreshing(true);
      try {
        const u = await api.me();
        if (!isCurrent()) return;
        if (!isFloorRole(u.role)) {
          setMe(null);
          setOrders([]);
          setProducts([]);
          setInventory([]);
          setInventoryLoaded(false);
          setStockLevelsError(null);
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
          setOrders([]);
          setProducts([]);
          setInventory([]);
          setInventoryLoaded(false);
          setStockLevelsError(null);
          setErrors({ ...NO_ERRORS, queue: 'This token has no store claim. Mint a store-scoped picker token.' });
          setNothingLoaded(false);
          setLastAttemptFailed(true);
          return;
        }

        // Keep last-known-good orders when the critical queue read fails.
        let ordersLoaded = false;
        let anyReadFailed = false;
        let o: Order[] = [];
        try {
          o = await api.listOrders({ limit: 200 });
          if (!isCurrent()) return;
          setOrders(o);
          setErrors((prev) => ({ ...prev, queue: null }));
          ordersLoaded = true;
        } catch (e) {
          if (!isCurrent()) return;
          if (isUnauthorized(e)) {
            disconnect();
            return;
          }
          anyReadFailed = true;
          setErrors((prev) => ({ ...prev, queue: messageOf(e) }));
        }

        // Optional reads are isolated. A failure does not overwrite cached
        // products, stock, alerts or store profile with empty placeholders.
        const runOptional = async <T>(
          surface: 'stock' | 'alerts' | 'profile',
          fn: () => Promise<T>,
          apply: (value: T) => void,
        ) => {
          try {
            const value = await fn();
            if (!isCurrent()) return;
            apply(value);
            setErrors((prev) => ({ ...prev, [surface]: null }));
          } catch (e) {
            if (!isCurrent()) return;
            if (isUnauthorized(e)) {
              disconnect();
              throw e;
            }
            anyReadFailed = true;
            setErrors((prev) => ({ ...prev, [surface]: messageOf(e) }));
          }
        };

        // Product catalogue and stock levels are separate reads. Do not let a
        // successful product response clear an inventory-read error (or vice
        // versa): stock numbers remain unknown until that endpoint succeeds.
        const loadInventory = async () => {
          try {
            const levels = await api.listStoreInventory(sid);
            if (!isCurrent()) return;
            setInventory(levels);
            setInventoryLoaded(true);
            setStockLevelsError(null);
          } catch (e) {
            if (!isCurrent()) return;
            if (isUnauthorized(e)) {
              disconnect();
              throw e;
            }
            anyReadFailed = true;
            setStockLevelsError(messageOf(e));
          }
        };

        await Promise.all([
          runOptional('stock', () => api.listStoreProducts(sid), setProducts),
          loadInventory(),
          runLatestRead(inboxReadId, () => isCurrent() && inboxPending.current === 0, () => api.listNotifications({ limit: 30 }),
            (notes) => {
              setNotifications(notes);
              setErrors((prev) => ({ ...prev, alerts: null }));
            },
            (error) => {
              if (isUnauthorized(error)) {
                disconnect();
                throw error;
              }
              anyReadFailed = true;
              setErrors((prev) => ({ ...prev, alerts: messageOf(error) }));
            }),
          runOptional('profile', () => api.getStore(sid), setStore),
        ]).catch(() => {
          // Unauthorized errors already triggered disconnect().
        });
        if (!isCurrent()) return;

        if (ordersLoaded) setLastLoadedAt(Date.now());
        setLastAttemptFailed(anyReadFailed);
        setNothingLoaded(false);

        // Only reconcile pick progress against a successfully refreshed queue.
        // Each order read has its own request identity; in-flight line writes
        // temporarily own that order and are applied from their PATCH response.
        if (ordersLoaded) {
          void Promise.all(
            o
              .filter((x) => stageOf(String(x.status)) === 'PICKING' || stageOf(String(x.status)) === 'TO_START')
              .map(async (x) => {
                try {
                  await loadPicklistFor(String(x.id), x);
                } catch (e) {
                  setOrderErrors((prev) => ({ ...prev, [String(x.id)]: messageOf(e) }));
                }
              }),
          );
        }

        const startable = o.filter((x) => stageOf(String(x.status)) === 'TO_START');
        if (ordersLoaded && firstLoadDone.current) {
          const fresh = startable.filter((x) => !knownStartable.current.has(String(x.id)));
          if (fresh.length > 0) Vibration.vibrate([0, 180, 120, 180]);
        }
        if (ordersLoaded) {
          knownStartable.current = new Set(startable.map((x) => String(x.id)));
          firstLoadDone.current = true;
        }
      } catch (e) {
        if (!isCurrent()) return;
        if (isUnauthorized(e)) {
          disconnect();
          return;
        }
        setLastAttemptFailed(true);
        setErrors((p) => ({ ...p, queue: messageOf(e) }));
      } finally {
        // Older polling/socket responses must not mark a newer refresh complete.
        if (isCurrent()) setRefreshing(false);
      }
    },
    [api, token, disconnect, loadPicklistFor],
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
    sessionGeneration.current += 1;
    inFlight.current = false;
    setConfirmation(null);
    setConfirmOutcome(null);
    setConfirmBusy(false);
    inboxPending.current = 0;
    inboxReadId.current += 1;
    refreshRequestId.current += 1;
    pendingOrderLocks.current.clear();
    picklistReadIds.current.clear();
    candidateRequestId.current += 1;
    stockMutationAttempts.current.clear();
    setCandidates(null);
    setMe(null);
    setStore(null);
    setOrders([]);
    setProducts([]);
    setInventory([]);
    setInventoryLoaded(false);
    setStockLevelsError(null);
    setNotifications([]);
    setPendingOrders(new Set());
    setRestocking(new Set());
    setOrderErrors({});
    setLineErrors({});
    setPickProgress({});
    setLastLoadedAt(null);
    setLastAttemptFailed(false);
    setNothingLoaded(true);
    setErrors(NO_ERRORS);
    setLoading(NO_LOADING);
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

  const liveGeneration = sessionGeneration.current;
  useEffect(() => {
    if (!token) return;
    void refresh({ silent: true });
  }, [token, refresh, liveGeneration]);

  // Keep the 500ms socket debounce and 20s reconciliation poll, but share
  // a background read slot. A burst during a read queues one follow-up.
  useEffect(() => {
    if (!token) {
      setSocketOpen(false);
      return;
    }
    const generation = liveGeneration;
    let stopped = false;
    let inFlight = false;
    let queued = false;
    let debounce: ReturnType<typeof setTimeout> | null = null;
    const isCurrent = () => !stopped && generation === sessionGeneration.current;
    const refreshLive = async () => {
      if (!isCurrent()) return;
      if (inFlight) { queued = true; return; }
      inFlight = true;
      try {
        await refresh({ silent: true });
      } finally {
        inFlight = false;
        if (queued && isCurrent()) {
          queued = false;
          void refreshLive();
        }
      }
    };
    let socket: OpsSocket | null = null;
    try {
      socket = connectOpsSocket({
        url: WS_URL,
        getToken: () => isCurrent() ? token : null,
        onStatus: (s) => { if (isCurrent()) setSocketOpen(s === 'open'); },
        onEvent: () => {
          if (!isCurrent()) return;
          if (debounce) clearTimeout(debounce);
          debounce = setTimeout(() => {
            debounce = null;
            void refreshLive();
          }, WS_DEBOUNCE_MS);
        },
      });
    } catch {
      setSocketOpen(false);
    }
    const poll = setInterval(() => void refreshLive(), POLL_MS);
    return () => {
      stopped = true;
      queued = false;
      if (debounce) clearTimeout(debounce);
      clearInterval(poll);
      socket?.close();
      setSocketOpen(false);
    };
  }, [token, refresh, liveGeneration]);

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
        // Retire candidate reads even when the write fails or its acknowledgement is lost.
        candidateRequestId.current += 1;
        setCandidates(null);
        await api.substituteOrderItem(orderId, { productId, substituteProductId });
        return {
          message: `Substituted with ${substituteName}. Customer order total unchanged.`,
          reference: `order ${orderId.slice(0, 6).toUpperCase()}`,
        };
      },
      restock: async (productId, quantity) => {
        const sid = storeId;
        const generation = sessionGeneration.current;
        if (!sid) throw new Error('No store on this token');
        if (!inventoryLoaded || stockLevelsError) {
          throw new Error('Stock levels are not confirmed. Refresh stock before replenishing.');
        }
        setRestocking((prev) => new Set(prev).add(productId));
        try {
          const scope = JSON.stringify(['restock', sid, productId, quantity]);
          const result = await runIdempotentMutation(stockMutationAttempts.current, scope, (idempotencyKey) =>
            api.restockInventory(sid, productId, quantity, { idempotencyKey }),
          );
          if (!result) throw new Error('This restock is already being submitted');
          if (generation !== sessionGeneration.current || sid !== storeId) {
            return { message: 'Restock saved for the previous store. Refresh the current store before continuing.', reference: `item ${productId.slice(0, 8)}` };
          }
          try {
            const levels = await api.listStoreInventory(sid);
            if (generation !== sessionGeneration.current || sid !== storeId) {
              return { message: 'Restock saved for the previous store. Refresh the current store before continuing.', reference: `item ${productId.slice(0, 8)}` };
            }
            setInventory(levels);
            setInventoryLoaded(true);
            setStockLevelsError(null);
            return { message: `Restocked +${quantity}.`, reference: `item ${productId.slice(0, 8)}` };
          } catch (e) {
            if (generation !== sessionGeneration.current) {
              return { message: 'Restock saved for the previous store. Refresh the current store before continuing.', reference: `item ${productId.slice(0, 8)}` };
            }
            if (isUnauthorized(e)) {
              disconnect();
              throw e;
            }
            // The write succeeded. Keep the last confirmed snapshot; a failed
            // read must never turn every SKU into zero stock.
            setStockLevelsError(messageOf(e));
            return {
              message: `Restocked +${quantity}. Stock refresh failed; refresh to confirm the latest balance.`,
              reference: `item ${productId.slice(0, 8)}`,
            };
          }
        } catch (e) {
          if (generation === sessionGeneration.current && isUnauthorized(e)) disconnect();
          throw e;
        } finally {
          if (generation === sessionGeneration.current) {
            setRestocking((prev) => {
              const next = new Set(prev);
              next.delete(productId);
              return next;
            });
          }
        }
      },
      setPickedQty: async (orderId, productId, pickedQty, reason) => {
        // Lock one order at a time. This prevents two line writes or a pack
        // transition from racing while the server returns a whole picklist.
        if (pendingOrderLocks.current.has(orderId)) return false;
        const lockId = ++pendingActionId.current;
        const generation = sessionGeneration.current;
        pendingOrderLocks.current.set(orderId, lockId);
        // Invalidate any earlier GET; the PATCH response below is the freshest
        // complete picklist and removes the need for a second network request.
        const picklistRequestId = (picklistReadIds.current.get(orderId) ?? 0) + 1;
        picklistReadIds.current.set(orderId, picklistRequestId);
        const lineKey = pickLineMutationKey(orderId, productId);
        setPendingOrders((prev) => new Set(prev).add(orderId));
        try {
          const picklist = await api.setPickItemPickedQty(orderId, productId, pickedQty, reason);
          if (
            generation !== sessionGeneration.current ||
            pendingOrderLocks.current.get(orderId) !== lockId ||
            picklistReadIds.current.get(orderId) !== picklistRequestId
          ) return false;
          const order = ordersRef.current.find((o) => String(o.id) === orderId);
          if (!order) return false;
          const map = progressFromPicklist(order.items ?? [], picklist.items ?? []);
          setPickProgress((prev) => ({ ...prev, [orderId]: map }));
          setOrderErrors((prev) => {
            if (!(orderId in prev)) return prev;
            const next = { ...prev };
            delete next[orderId];
            return next;
          });
          setLineErrors((prev) => {
            if (!(lineKey in prev)) return prev;
            const next = { ...prev };
            delete next[lineKey];
            return next;
          });
          return true;
        } catch (e) {
          if (generation === sessionGeneration.current) {
            if (isUnauthorized(e)) disconnect();
            else setLineErrors((prev) => ({ ...prev, [lineKey]: messageOf(e) }));
          }
          return false;
        } finally {
          // An old request must never release a newer session's same-order lock.
          if (pendingOrderLocks.current.get(orderId) === lockId) {
            pendingOrderLocks.current.delete(orderId);
            setPendingOrders((prev) => {
              const next = new Set(prev);
              next.delete(orderId);
              return next;
            });
          }
        }
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [api, storeId, disconnect, inventoryLoaded, stockLevelsError],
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
    const generation = sessionGeneration.current;
    const current = () => generation === sessionGeneration.current;
    inFlight.current = true;
    setConfirmBusy(true);
    setConfirmOutcome(null);
    try {
      const result = await confirmation.exec();
      if (!current()) return;
      setConfirmOutcome({ kind: 'success', message: result.message, reference: result.reference ?? null });
    } catch (e) {
      if (!current()) return;
      const recovery = confirmation.kind === 'APPLY_SUBSTITUTE' ? substitutionRefreshMessage(e) : null;
      if (recovery) {
        setConfirmOutcome({ kind: 'unknown', message: recovery, reference: null });
      } else if (isUnknownOutcome(e)) {
        setConfirmOutcome({
          kind: 'unknown',
          message: 'Request timed out. Current state is being verified.',
          reference: null,
        });
      } else {
        setConfirmOutcome({ kind: 'error', message: messageOf(e), reference: null });
      }
    } finally {
      if (current()) {
        inFlight.current = false;
        setConfirmBusy(false);
        setLastMutationAt(Date.now());
        // Re-read after every outcome — show server truth, never an assumption.
        void refresh({ silent: true });
      }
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
      const requestId = ++candidateRequestId.current;
      const generation = sessionGeneration.current;
      const isCurrent = () =>
        isLatestRequest(requestId, candidateRequestId.current) && generation === sessionGeneration.current;
      setCandidates({ orderId, productId, items: [], loading: true, error: null });
      void (async () => {
        try {
          const original = productMap.get(String(productId));
          const raw = (await api.suggestSubstituteCandidates(orderId, productId)) as RawCandidate[];
          if (!isCurrent()) return;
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
          if (!isCurrent()) return;
          setCandidates({ orderId, productId, items: shaped, loading: false, error: null });
        } catch (e) {
          if (!isCurrent()) return;
          setCandidates({ orderId, productId, items: [], loading: false, error: messageOf(e) });
        }
      })();
    },
    [api, productMap, availableOf],
  );

  const clearCandidates = useCallback(() => {
    candidateRequestId.current += 1;
    setCandidates(null);
  }, []);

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
    inventoryLoaded,
    stockLevelsError,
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
    lineErrors,
    restocking,
    candidates,
    pickProgress,
    confirmation,
    confirmBusy,
    confirmOutcome,
    lastMutationAt,
  };

  const markAlertsRead = async (id?: string): Promise<void> => {
    const isCurrent = () => !!token && liveGeneration === sessionGeneration.current;
    if (!isCurrent()) return;
    await runInboxMutation(inboxPending, inboxReadId, isCurrent,
      () => id ? api.markNotificationRead(id) : api.markAllNotificationsRead(),
      () => runLatestRead(inboxReadId, () => isCurrent() && inboxPending.current === 0,
        () => api.listNotifications({ limit: 30 }),
        (notes) => {
          setNotifications(notes);
          setErrors((prev) => ({ ...prev, alerts: null }));
        },
        (error) => { throw error; }),
    );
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
    markAlertsRead,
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
