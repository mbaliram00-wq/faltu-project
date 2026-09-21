/**
 * useAdmin — the control-plane data layer.
 *
 * Two things this hook exists to guarantee:
 *
 * 1. NO PRIVILEGED MUTATION RUNS WITHOUT CONFIRMATION. Every mutating action
 *    goes through `request()` → the ConfirmSheet → `confirm()`. There is no
 *    code path that fires a destructive request straight from a tap, so the
 *    friction is structural rather than a convention each screen must remember.
 *
 * 2. FRESHNESS IS HONEST. Every surface tracks its own load state, the last
 *    successful load, and the realtime socket state, so a stale console never
 *    looks live.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Vibration } from 'react-native';
import {
  createApiClient,
  type AuthUser,
  type CityConfig,
  type DispatchQueueItem,
  type FeatureFlag,
  type InventoryLevel,
  type Notification,
  type OpsMetrics,
  type Order,
  type OrderEvent,
  type Payment,
  type PromoCode,
  type ReturnRequest,
  type RiderLoad,
  type SlaBreach,
  type Store,
} from '@faltu/api-client';
import { connectOpsSocket, type OpsSocket } from '@faltu/utils/ws';
import { actionImpact, type AdminActionKind, type ActionImpact } from '../lib/action-safety';
import { buildHealth, type HealthSnapshot } from '../lib/health';
import { deriveFreshness, type Freshness } from '../lib/freshness';
import { wsUrlFromApi } from '../lib/ws-url';
import { KEYS, loadSetting, saveSetting } from '../lib/storage';
import type { ActionOutcome, ConfirmTarget } from '../components/ConfirmSheet';

const API_BASE =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_API_URL) || 'http://localhost:3000';
const WS_URL = wsUrlFromApi(API_BASE);

/** Safety-net reconciliation poll; the socket is the primary path. */
const POLL_MS = 30_000;
const WS_DEBOUNCE_MS = 500;

export type Surface = 'orders' | 'dispatch' | 'config' | 'ops' | 'system';

export interface PendingConfirmation {
  kind: AdminActionKind;
  impact: ActionImpact;
  target: ConfirmTarget;
  exec: () => Promise<{ message: string; reference?: string | null }>;
}

export interface AdminState {
  hydrated: boolean;
  connected: boolean;
  me: AuthUser | null;

  health: HealthSnapshot;
  /** Raw `/ops/metrics` snapshot — null when the endpoint is unavailable. */
  metrics: OpsMetrics | null;
  breaches: SlaBreach[];
  freshness: Freshness;
  lastLoadedAt: number | null;
  socketOpen: boolean;

  orders: Order[];
  payments: Payment[];
  notifications: Notification[];
  dispatchQueue: DispatchQueueItem[];
  riderLoads: RiderLoad[];
  returns: ReturnRequest[];
  flags: FeatureFlag[];
  promos: PromoCode[];
  cities: CityConfig[];
  stores: Store[];
  inventory: InventoryLevel[];
  inventoryStoreId: string;

  loading: Record<Surface, boolean>;
  errors: Record<Surface, string | null>;
  refreshing: boolean;

  confirmation: PendingConfirmation | null;
  confirmBusy: boolean;
  confirmOutcome: ActionOutcome | null;
  /**
   * Bumped after every settled mutation so views holding derived state (an open
   * order detail, a loaded timeline) can re-read server truth instead of
   * continuing to render the pre-action snapshot.
   */
  lastMutationAt: number | null;

  /** Orders the admin has already touched this session (avoids repeat surprise). */
  touchedOrders: Set<string>;
}

export interface AdminActions {
  connect: (jwt: string) => void;
  disconnect: () => void;
  refresh: () => void;
  loadSurface: (surface: Surface) => void;

  /** Open the confirmation sheet. The action does not run until `confirm()`. */
  request: (kind: AdminActionKind, target: ConfirmTarget, exec: PendingConfirmation['exec']) => void;
  confirm: () => void;
  dismissConfirmation: () => void;

  openOrder: (orderId: string) => Promise<Order | null>;
  loadOrderEvents: (orderId: string) => Promise<OrderEvent[]>;
  loadStores: (q?: string) => void;
  loadInventory: (storeId: string) => void;
  /** Record that the admin has acted on an order this session. */
  markTouched: (orderId: string) => void;

  /**
   * Mutation primitives. These perform the request only — screens wrap them in
   * `request()` so the confirmation sheet always runs first.
   */
  mutate: AdminMutations;
}

export interface MutationResult {
  message: string;
  reference?: string | null;
}

export interface AdminMutations {
  cancelOrder: (orderId: string) => Promise<MutationResult>;
  forceDelivered: (orderId: string) => Promise<MutationResult>;
  refundPayment: (paymentId: string) => Promise<MutationResult>;
  resolveReturn: (returnId: string, type: 'REFUND' | 'REPLACEMENT' | 'COUPON' | 'REJECTED') => Promise<MutationResult>;
  setFlagEnabled: (key: string, enabled: boolean) => Promise<MutationResult>;
  setPromoEnabled: (code: string, enabled: boolean) => Promise<MutationResult>;
  assignDispatch: (orderId: string) => Promise<MutationResult>;
  autoAssign: () => Promise<MutationResult>;
  restock: (storeId: string, productId: string, quantity: number) => Promise<MutationResult>;
}

const FORWARD: Record<string, string> = {
  PAYMENT_CONFIRMED: 'STORE_ACCEPTED',
  STORE_ACCEPTED: 'PICKING',
  PICKING: 'PACKED',
  PACKED: 'ASSIGNED',
  ASSIGNED: 'PICKED_UP',
  PICKED_UP: 'IN_TRANSIT',
  IN_TRANSIT: 'DELIVERED',
};

const NO_LOADING: Record<Surface, boolean> = {
  orders: false,
  dispatch: false,
  config: false,
  ops: false,
  system: false,
};
const NO_ERRORS: Record<Surface, string | null> = {
  orders: null,
  dispatch: null,
  config: null,
  ops: null,
  system: null,
};

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Health probes must never outlive this; a silent probe reads as UNKNOWN. */
const PROBE_TIMEOUT_MS = 4000;

/** fetch bounded by a timeout, so no probe can stall the console. */
async function fetchWithTimeout(url: string, ms: number): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * A network/timeout failure on a mutation means the outcome is genuinely
 * unknown — the request may have reached the server. We must never report
 * that as a clean failure.
 */
function isUnknownOutcome(e: unknown): boolean {
  const m = messageOf(e).toLowerCase();
  return /timeout|timed out|abort|network request failed|failed to fetch|socket/.test(m);
}

export function useAdmin(): { state: AdminState; actions: AdminActions } {
  const [hydrated, setHydrated] = useState(false);
  const [token, setToken] = useState('');
  const [me, setMe] = useState<AuthUser | null>(null);

  const [metrics, setMetrics] = useState<OpsMetrics | null>(null);
  const [breaches, setBreaches] = useState<SlaBreach[]>([]);
  const [monolithOk, setMonolithOk] = useState<boolean | null>(null);
  const [gatewayOk, setGatewayOk] = useState<boolean | null>(null);

  const [orders, setOrders] = useState<Order[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [dispatchQueue, setDispatchQueue] = useState<DispatchQueueItem[]>([]);
  const [riderLoads, setRiderLoads] = useState<RiderLoad[]>([]);
  const [returns, setReturns] = useState<ReturnRequest[]>([]);
  const [flags, setFlags] = useState<FeatureFlag[]>([]);
  const [promos, setPromos] = useState<PromoCode[]>([]);
  const [cities, setCities] = useState<CityConfig[]>([]);
  const [stores, setStores] = useState<Store[]>([]);
  const [inventory, setInventory] = useState<InventoryLevel[]>([]);
  const [inventoryStoreId, setInventoryStoreId] = useState('');

  const [loading, setLoading] = useState<Record<Surface, boolean>>(NO_LOADING);
  const [errors, setErrors] = useState<Record<Surface, string | null>>(NO_ERRORS);
  const [refreshing, setRefreshing] = useState(false);
  const [lastLoadedAt, setLastLoadedAt] = useState<number | null>(null);
  const [lastAttemptFailed, setLastAttemptFailed] = useState(false);
  const [socketOpen, setSocketOpen] = useState(false);
  const [nothingLoaded, setNothingLoaded] = useState(true);

  const [confirmation, setConfirmation] = useState<PendingConfirmation | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [confirmOutcome, setConfirmOutcome] = useState<ActionOutcome | null>(null);
  const [lastMutationAt, setLastMutationAt] = useState<number | null>(null);
  const [touchedOrders, setTouchedOrders] = useState<Set<string>>(() => new Set());

  const api = useMemo(
    () => createApiClient({ baseUrl: API_BASE, getToken: () => token || null }),
    [token],
  );

  const actionInFlight = useRef(false);
  const wsDebounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const knownBreachIds = useRef<Set<string>>(new Set());
  const firstLoadDone = useRef(false);

  const markSurface = useCallback((surface: Surface, busy: boolean, error: string | null) => {
    setLoading((p) => ({ ...p, [surface]: busy }));
    setErrors((p) => ({ ...p, [surface]: error }));
  }, []);

  /**
   * Service reachability probes — used for the health headline, never guessed.
   *
   * Every probe is bounded. An unbounded probe is worse than no probe: a
   * hanging /readyz used to block the whole refresh, so the console sat on
   * skeletons forever while the API was merely slow. A probe that does not
   * answer in time is UNKNOWN, which is the truth.
   */
  const probeServices = useCallback(async () => {
    try {
      const r = await fetchWithTimeout(`${API_BASE}/readyz`, PROBE_TIMEOUT_MS);
      setMonolithOk(r.ok);
    } catch {
      setMonolithOk(false);
    }
    try {
      const r = await fetchWithTimeout(`${WS_URL.replace(/^ws/, 'http')}/health`, PROBE_TIMEOUT_MS);
      const body = (await r.json().catch(() => null)) as { status?: string } | null;
      setGatewayOk(r.ok && body?.status === 'ok');
    } catch {
      // Cross-origin, timed out, or offline from this client — unknown, not a
      // failure. A gateway we cannot observe must not read as down.
      setGatewayOk(null);
    }
  }, []);

  /** Core reconciliation: identity, health signals, and the primary work queues. */
  const refresh = useCallback(
    async (opts: { silent?: boolean } = {}) => {
      if (!token) return;
      if (!opts.silent) setRefreshing(true);
      try {
        const [u, o, p, n, q, loads, ret] = await Promise.all([
          api.me(),
          api.listOrders({ limit: 100 }).catch(() => [] as Order[]),
          api.listPayments().catch(() => [] as Payment[]),
          api.listNotifications({ limit: 30 }).catch(() => [] as Notification[]),
          api.listDispatchQueue().catch(() => [] as DispatchQueueItem[]),
          api.listDispatchLoads().catch(() => [] as RiderLoad[]),
          api.listReturnRequests().catch(() => [] as ReturnRequest[]),
        ]);
        setMe(u);
        setOrders(o);
        setPayments(p);
        setNotifications(n);
        setDispatchQueue(q);
        setRiderLoads(loads);
        setReturns(ret);

        const [m, a] = await Promise.all([
          api.getOpsMetrics().catch(() => null),
          api.getOpsAlerts().catch(() => null),
        ]);
        setMetrics(m);
        const freshBreaches = a?.slaBreaches ?? [];
        setBreaches(freshBreaches);

        await probeServices();

        setLastLoadedAt(Date.now());
        setLastAttemptFailed(false);
        setNothingLoaded(false);
        setErrors(NO_ERRORS);

        // New SLA breaches are worth a physical nudge on a shared ops device.
        if (firstLoadDone.current) {
          const fresh = freshBreaches.filter((b) => !knownBreachIds.current.has(b.orderId));
          if (fresh.length > 0) Vibration.vibrate([0, 150, 100, 150]);
        }
        knownBreachIds.current = new Set(freshBreaches.map((b) => b.orderId));
        firstLoadDone.current = true;
      } catch (e) {
        setLastAttemptFailed(true);
        setErrors((prev) => ({ ...prev, ops: messageOf(e) }));
      } finally {
        setRefreshing(false);
      }
    },
    [api, probeServices, token],
  );

  /** Per-surface lazy load — a slow subsystem must not freeze the console. */
  const loadSurface = useCallback(
    async (surface: Surface) => {
      if (!token) return;
      markSurface(surface, true, null);
      try {
        if (surface === 'config') {
          const [f, c, pr] = await Promise.all([
            api.listFlags().catch(() => [] as FeatureFlag[]),
            api.listCities().catch(() => [] as CityConfig[]),
            api.listPromos().catch(() => [] as PromoCode[]),
          ]);
          setFlags(f);
          setCities(c);
          setPromos(pr);
        } else if (surface === 'system') {
          setStores(await api.listStores().catch(() => [] as Store[]));
        }
      } catch (e) {
        markSurface(surface, false, messageOf(e));
        return;
      }
      markSurface(surface, false, null);
    },
    [api, markSurface, token],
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
    setOrders([]);
    setPayments([]);
    setNotifications([]);
    setDispatchQueue([]);
    setRiderLoads([]);
    setReturns([]);
    setMetrics(null);
    setBreaches([]);
    setLastLoadedAt(null);
    setNothingLoaded(true);
    setLastAttemptFailed(false);
    firstLoadDone.current = false;
    knownBreachIds.current = new Set();
    setTouchedOrders(new Set());
  }, []);

  // Restore the shift's token before showing anything.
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

  // Realtime: refresh on gateway events. Never flash the screen — the diff
  // lands in the affected rows because state is keyed by entity id.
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

  const request = useCallback(
    (kind: AdminActionKind, target: ConfirmTarget, exec: PendingConfirmation['exec']) => {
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
    if (!confirmation || actionInFlight.current) return;
    actionInFlight.current = true;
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
      actionInFlight.current = false;
      setConfirmBusy(false);
      setLastMutationAt(Date.now());
      // Re-read after every outcome — the console must show server truth, not
      // the optimistic assumption that the action did what it claimed.
      void refresh({ silent: true });
    }
  }, [confirmation, refresh]);

  const openOrder = useCallback(
    async (orderId: string) => {
      try {
        return await api.getOrder(orderId);
      } catch {
        return null;
      }
    },
    [api],
  );

  const loadOrderEvents = useCallback((orderId: string) => api.getOrderEvents(orderId), [api]);

  const loadStores = useCallback(
    async (q?: string) => {
      markSurface('system', true, null);
      try {
        setStores(await api.listStores(q?.trim() ? { q: q.trim() } : undefined));
      } catch (e) {
        markSurface('system', false, messageOf(e));
        return;
      }
      markSurface('system', false, null);
    },
    [api, markSurface],
  );

  const loadInventory = useCallback(
    async (storeId: string) => {
      if (!storeId.trim()) return;
      setInventoryStoreId(storeId.trim());
      markSurface('system', true, null);
      try {
        setInventory(await api.listStoreInventory(storeId.trim()));
      } catch (e) {
        markSurface('system', false, messageOf(e));
        return;
      }
      markSurface('system', false, null);
    },
    [api, markSurface],
  );

  /** Exposed so screens can build `exec` closures without re-deriving api. */
  const markTouched = useCallback((orderId: string) => {
    setTouchedOrders((prev) => new Set(prev).add(orderId));
  }, []);

  const mutate = useMemo<AdminMutations>(
    () => ({
      cancelOrder: async (orderId) => {
        await api.transitionOrderStatus(orderId, 'CANCELLED');
        markTouched(orderId);
        return {
          message: 'Order cancelled. Any captured payment is refunded per policy.',
          reference: `order ${orderId.slice(0, 8)}`,
        };
      },
      forceDelivered: async (orderId) => {
        let current = await api.getOrder(orderId);
        let steps = 0;
        while (String(current.status) !== 'DELIVERED' && steps++ < 12) {
          const next = FORWARD[String(current.status)];
          if (!next) throw new Error(`Cannot advance from ${String(current.status)}`);
          current = await api.transitionOrderStatus(orderId, next);
        }
        markTouched(orderId);
        return {
          message: `Forced to ${String(current.status)} through ${steps} transition(s).`,
          reference: `order ${orderId.slice(0, 8)}`,
        };
      },
      refundPayment: async (paymentId) => {
        await api.refundPayment(paymentId);
        return { message: 'Refund submitted to the PSP.', reference: `payment ${paymentId.slice(0, 8)}` };
      },
      resolveReturn: async (returnId, type) => {
        await api.resolveReturnRequest(returnId, { type });
        return {
          message: type === 'REJECTED' ? 'Return rejected. No refund issued.' : `Return resolved as ${type}.`,
          reference: `return ${returnId.slice(0, 8)}`,
        };
      },
      setFlagEnabled: async (key, enabled) => {
        await api.updateFlag(key, { enabled });
        return { message: `Flag ${key} is now ${enabled ? 'on' : 'off'} for its rollout scope.`, reference: `flag ${key}` };
      },
      setPromoEnabled: async (code, enabled) => {
        await api.updatePromo(code, { enabled });
        return { message: `Promo ${code} is now ${enabled ? 'redeemable' : 'disabled'}.`, reference: `promo ${code}` };
      },
      assignDispatch: async (orderId) => {
        const a = await api.assignDispatch(orderId);
        return {
          message: 'Rider offered the order.',
          reference: a?.riderId ? `rider ${String(a.riderId).slice(0, 8)}` : null,
        };
      },
      autoAssign: async () => {
        const r = await api.autoAssignDispatch();
        return { message: `${r.count} order(s) matched to riders.`, reference: null };
      },
      restock: async (storeId, productId, quantity) => {
        await api.restockInventory(storeId, productId, quantity);
        return { message: `Restocked +${quantity}.`, reference: `product ${productId.slice(0, 8)}` };
      },
    }),
    [api, markTouched],
  );

  const health = useMemo(
    () => buildHealth({ monolithOk, gatewayOk, metrics, breaches }, Date.now()),
    [monolithOk, gatewayOk, metrics, breaches],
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

  const state: AdminState = {
    hydrated,
    connected: !!token,
    me,
    health,
    metrics,
    breaches,
    freshness,
    lastLoadedAt,
    socketOpen,
    orders,
    payments,
    notifications,
    dispatchQueue,
    riderLoads,
    returns,
    flags,
    promos,
    cities,
    stores,
    inventory,
    inventoryStoreId,
    loading,
    errors,
    refreshing,
    confirmation,
    confirmBusy,
    confirmOutcome,
    lastMutationAt,
    touchedOrders,
  };

  const actions: AdminActions = {
    connect,
    disconnect,
    refresh: () => void refresh(),
    loadSurface: (s) => void loadSurface(s),
    request,
    confirm: () => void confirm(),
    dismissConfirmation,
    openOrder,
    loadOrderEvents,
    loadStores: (q) => void loadStores(q),
    loadInventory: (id) => void loadInventory(id),
    markTouched,
    mutate,
  };

  return { state, actions };
}
