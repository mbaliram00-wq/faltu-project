/**
 * useRider — the rider app data layer.
 *
 * Guarantees:
 *
 * 1. NO STATE-CHANGING ACTION RUNS WITHOUT CONFIRMATION. Accept, decline, pick
 *    up, transit, deliver and report-failed all go through `request()` → the
 *    ConfirmSheet → `confirm()`.
 *
 * 2. LOCATION IS REAL OR ABSENT. The ping loop only runs with a usable fix; a
 *    denied permission or a dead GPS reports its state and never sends a made-up
 *    coordinate.
 *
 * 3. ARRIVAL IS LOCAL. `arrivedAtPickup` / `arrivedAtCustomer` are device
 *    waypoints that change the next action; they never write an order status.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Vibration } from 'react-native';
import {
  createApiClient,
  type AuthUser,
  type DispatchOffer,
  type DispatchQueueItem,
  type MyWelfare,
  type Notification,
  type Order,
  type OrderEvent,
  type Store,
  type StoreProduct,
} from '@faltu/api-client';
import { connectOpsSocket, type OpsSocket } from '@faltu/utils/ws';
import { actionImpact, type ActionImpact, type RiderActionKind } from '../lib/action-safety';
import { deriveFreshness, type Freshness } from '../lib/freshness';
import {
  deriveLocationState,
  type LocationState,
  type RiderFix,
} from '../lib/location';
import { defaultLocationProvider, type LocationProvider, type PermissionOutcome } from '../infrastructure/locationProvider';
import { wsUrlFromApi } from '../lib/ws-url';
import { KEYS, loadSetting, saveSetting } from '../lib/storage';
import type { ActionOutcome, ConfirmTarget } from '../components/ConfirmSheet';

const API_BASE =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_API_URL) || 'http://localhost:3000';
const WS_URL = wsUrlFromApi(API_BASE);

/** B1.3 default ping cadence — 15s (server allows 1/5s per rider). */
export const PING_INTERVAL_MS = 15_000;
/** Safety-net reconciliation poll; the socket is the primary path. */
const POLL_MS = 20_000;
const WS_DEBOUNCE_MS = 500;
/** Re-acquire a fix at least this often even while pinging. */
const FIX_REFRESH_MS = 30_000;

export type Surface = 'home' | 'offers' | 'history' | 'alerts' | 'profile';

export interface ArrivalState {
  arrivedAtPickup: boolean;
  arrivedAtCustomer: boolean;
}

export interface PendingConfirmation {
  kind: RiderActionKind;
  impact: ActionImpact;
  target: ConfirmTarget;
  exec: () => Promise<{ message: string; reference?: string | null }>;
}

export interface RiderState {
  hydrated: boolean;
  connected: boolean;
  me: AuthUser | null;

  orders: Order[];
  myJobs: DispatchQueueItem[];
  myOrders: Order[];
  offers: DispatchOffer[];
  notifications: Notification[];
  welfare: MyWelfare | null;
  /** Store behind the active delivery — resolved for the pickup address. */
  store: Store | null;
  /** Catalogue for that store, so the rider sees item names, not product ids. */
  products: Map<string, StoreProduct>;

  loading: Record<Surface, boolean>;
  errors: Record<Surface, string | null>;
  refreshing: boolean;

  freshness: Freshness;
  lastLoadedAt: number | null;
  socketOpen: boolean;
  nothingLoaded: boolean;

  location: {
    state: LocationState;
    fix: RiderFix | null;
    permission: PermissionOutcome;
    acquiring: boolean;
    lastPingAt: number | null;
    lastPingError: string | null;
  };

  /** Local device waypoints — never server state. */
  arrival: ArrivalState;

  availability: 'online' | 'offline';
  vehicle: string;

  pending: Set<string>;
  actionErrors: Record<string, string>;

  confirmation: PendingConfirmation | null;
  confirmBusy: boolean;
  confirmOutcome: ActionOutcome | null;
  lastMutationAt: number | null;
}

export interface MutationResult {
  message: string;
  reference?: string | null;
}

export interface RiderMutations {
  acceptOffer: (orderId: string) => Promise<MutationResult>;
  declineOffer: (orderId: string) => Promise<MutationResult>;
  confirmPickup: (orderId: string) => Promise<MutationResult>;
  startTransit: (orderId: string) => Promise<MutationResult>;
  confirmDelivery: (orderId: string) => Promise<MutationResult>;
  reportFailed: (orderId: string) => Promise<MutationResult>;
}

export interface RiderActions {
  connect: (jwt: string) => void;
  disconnect: () => void;
  refresh: () => void;
  loadSurface: (surface: Surface) => void;

  request: (kind: RiderActionKind, target: ConfirmTarget, exec: PendingConfirmation['exec']) => void;
  confirm: () => void;
  dismissConfirmation: () => void;

  setArrival: (next: Partial<ArrivalState>) => void;
  resetArrival: () => void;
  setAvailability: (next: 'online' | 'offline') => void;
  setVehicle: (vehicle: string) => void;

  /** Ask for permission and one fix. */
  enableLocation: () => void;
  /** Take one fix now (recovery for STALE / UNAVAILABLE). */
  refreshFix: () => void;

  loadOrderEvents: (orderId: string) => Promise<OrderEvent[]>;
  mutate: RiderMutations;
}

const NO_LOADING: Record<Surface, boolean> = { home: false, offers: false, history: false, alerts: false, profile: false };
const NO_ERRORS: Record<Surface, string | null> = { home: null, offers: null, history: null, alerts: null, profile: null };

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function isUnknownOutcome(e: unknown): boolean {
  const m = messageOf(e).toLowerCase();
  return /timeout|timed out|abort|network request failed|failed to fetch|socket/.test(m);
}

export function useRider(
  provider: LocationProvider = defaultLocationProvider(),
): { state: RiderState; actions: RiderActions } {
  const [hydrated, setHydrated] = useState(false);
  const [token, setToken] = useState('');
  const [me, setMe] = useState<AuthUser | null>(null);

  const [orders, setOrders] = useState<Order[]>([]);
  const [myJobs, setMyJobs] = useState<DispatchQueueItem[]>([]);
  const [offers, setOffers] = useState<DispatchOffer[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [welfare, setWelfare] = useState<MyWelfare | null>(null);
  const [store, setStore] = useState<Store | null>(null);
  const [products, setProducts] = useState<StoreProduct[]>([]);

  const [loading, setLoading] = useState<Record<Surface, boolean>>(NO_LOADING);
  const [errors, setErrors] = useState<Record<Surface, string | null>>(NO_ERRORS);
  const [refreshing, setRefreshing] = useState(false);
  const [lastLoadedAt, setLastLoadedAt] = useState<number | null>(null);
  const [lastAttemptFailed, setLastAttemptFailed] = useState(false);
  const [socketOpen, setSocketOpen] = useState(false);
  const [nothingLoaded, setNothingLoaded] = useState(true);

  const [permission, setPermission] = useState<PermissionOutcome>('undetermined');
  const [servicesEnabled, setServicesEnabled] = useState(false);
  const [fix, setFix] = useState<RiderFix | null>(null);
  const [acquiring, setAcquiring] = useState(false);
  const [lastPingAt, setLastPingAt] = useState<number | null>(null);
  const [lastPingError, setLastPingError] = useState<string | null>(null);

  const [arrival, setArrivalState] = useState<ArrivalState>({ arrivedAtPickup: false, arrivedAtCustomer: false });
  const [availability, setAvailabilityState] = useState<'online' | 'offline'>('offline');
  const [vehicle, setVehicleState] = useState('');

  const [pending, setPending] = useState<Set<string>>(() => new Set());
  const [actionErrors, setActionErrors] = useState<Record<string, string>>({});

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
  const knownOfferIds = useRef<Set<string>>(new Set());
  const firstLoadDone = useRef(false);
  const fixRef = useRef<RiderFix | null>(null);
  fixRef.current = fix;

  const markSurface = useCallback((surface: Surface, busy: boolean, error: string | null) => {
    setLoading((p) => ({ ...p, [surface]: busy }));
    setErrors((p) => ({ ...p, [surface]: error }));
  }, []);

  const reloadLists = useCallback(async (): Promise<{ o: Order[]; mine: DispatchQueueItem[]; offs: DispatchOffer[] }> => {
    const [o, mine, offs, n] = await Promise.all([
      api.listOrders({ limit: 100 }).catch(() => [] as Order[]),
      api.listMyDispatchAssignments().catch(() => [] as DispatchQueueItem[]),
      api.listMyDispatchOffers().catch(() => [] as DispatchOffer[]),
      api.listNotifications({ limit: 30 }).catch(() => [] as Notification[]),
    ]);
    setOrders(o);
    setMyJobs(mine);
    setOffers(offs);
    setNotifications(n);
    return { o, mine, offs };
  }, [api]);

  const refresh = useCallback(
    async (opts: { silent?: boolean } = {}) => {
      if (!token) return;
      if (!opts.silent) setRefreshing(true);
      try {
        const u = await api.me();
        setMe(u);
        const { o: allOrders, mine, offs } = await reloadLists();
        try {
          setWelfare(await api.getMyWelfare());
        } catch {
          setWelfare(null);
        }

        // Resolve the store behind the active delivery so the pickup step can
        // show a real name and address. Absent when there is no active work.
        const activeJob = mine.find((j) => ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'].includes(String(j.status)));
        const activeOrder = allOrders.find((x) => String(x.id) === String(activeJob?.id ?? ''));
        const sid = activeOrder ? String(activeOrder.storeId) : '';
        if (sid) {
          const [s, prods] = await Promise.all([
            api.getStore(sid).catch(() => null),
            api.listStoreProducts(sid).catch(() => [] as StoreProduct[]),
          ]);
          setStore(s);
          setProducts(prods);
        } else {
          setStore(null);
          setProducts([]);
        }

        setLastLoadedAt(Date.now());
        setLastAttemptFailed(false);
        setNothingLoaded(false);
        setErrors(NO_ERRORS);

        // A new offer is time-critical; the visual card always accompanies it.
        const open = offs.filter((o) => String(o.status) === 'OFFERED');
        if (firstLoadDone.current) {
          const fresh = open.filter((o) => !knownOfferIds.current.has(String(o.id)));
          if (fresh.length > 0) Vibration.vibrate([0, 200, 120, 200]);
        }
        knownOfferIds.current = new Set(open.map((o) => String(o.id)));
        firstLoadDone.current = true;
      } catch (e) {
        setLastAttemptFailed(true);
        setErrors((p) => ({ ...p, home: messageOf(e) }));
      } finally {
        setRefreshing(false);
      }
    },
    [api, reloadLists, token],
  );

  const loadSurface = useCallback(
    async (surface: Surface) => {
      if (surface === 'offers') {
        markSurface('offers', true, null);
        try {
          setOffers(await api.listMyDispatchOffers());
        } catch (e) {
          markSurface('offers', false, messageOf(e));
          return;
        }
        markSurface('offers', false, null);
        return;
      }
      await refresh({ silent: true });
    },
    [api, markSurface, refresh],
  );

  const connect = useCallback((jwt: string) => {
    const trimmed = jwt.trim();
    setToken(trimmed);
    void saveSetting(KEYS.token, trimmed);
  }, []);

  const disconnect = useCallback(() => {
    void saveSetting(KEYS.token, null);
    void saveSetting(KEYS.availability, null);
    setToken('');
    setMe(null);
    setOrders([]);
    setMyJobs([]);
    setOffers([]);
    setNotifications([]);
    setWelfare(null);
    setStore(null);
    setProducts([]);
    setLastLoadedAt(null);
    setNothingLoaded(true);
    setLastAttemptFailed(false);
    setAvailabilityState('offline');
    setArrivalState({ arrivedAtPickup: false, arrivedAtCustomer: false });
    firstLoadDone.current = false;
    knownOfferIds.current = new Set();
  }, []);

  // Restore the device's token + availability before showing anything.
  useEffect(() => {
    void (async () => {
      const [savedToken, savedAvailability, savedVehicle] = await Promise.all([
        loadSetting(KEYS.token),
        loadSetting(KEYS.availability),
        loadSetting(KEYS.vehicle),
      ]);
      if (savedToken) setToken(savedToken);
      if (savedAvailability === 'online') setAvailabilityState('online');
      if (savedVehicle) setVehicleState(savedVehicle);
      setHydrated(true);
    })();
  }, []);

  useEffect(() => {
    if (!token) return;
    void refresh({ silent: true });
  }, [token, refresh]);

  // Realtime: refresh on gateway events, debounced.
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

  // ── Location ──────────────────────────────────────────────────────────────

  const takeFix = useCallback(async () => {
    setAcquiring(true);
    try {
      const next = await provider.getFix();
      setFix(next);
      setLastPingError(null);
    } catch (e) {
      setLastPingError(messageOf(e));
    } finally {
      setAcquiring(false);
    }
  }, [provider]);

  const enableLocation = useCallback(() => {
    void (async () => {
      const outcome = await provider.requestPermission();
      setPermission(outcome);
      const enabled = await provider.servicesEnabled();
      setServicesEnabled(enabled);
      if (outcome === 'granted' && enabled) await takeFix();
    })();
  }, [provider, takeFix]);

  const refreshFix = useCallback(() => {
    void (async () => {
      const enabled = await provider.servicesEnabled();
      setServicesEnabled(enabled);
      if (enabled) await takeFix();
    })();
  }, [provider, takeFix]);

  // Probe permission/services on mount so the state is honest from the start.
  useEffect(() => {
    void (async () => {
      const enabled = await provider.servicesEnabled();
      setServicesEnabled(enabled);
    })();
  }, [provider]);

  const locationState = useMemo(
    () =>
      deriveLocationState({
        permission,
        servicesEnabled,
        fix,
        acquiring,
        now: Date.now(),
      }),
    [permission, servicesEnabled, fix, acquiring],
  );

  /**
   * Location ping loop: only while online and holding a usable fix. A stale or
   * missing fix is never sent — the last thing dispatch needs is a made-up
   * position.
   */
  useEffect(() => {
    if (!token || availability !== 'online') return;
    let stopped = false;

    const ping = async () => {
      if (stopped) return;
      const current = fixRef.current;
      if (!current) return;
      if (Date.now() - current.at > PING_INTERVAL_MS * 2) return; // stale — do not send
      try {
        await api.updateDispatchLocation(current.lat, current.lng, vehicle || undefined);
        if (!stopped) {
          setLastPingAt(Date.now());
          setLastPingError(null);
        }
      } catch (e) {
        if (!stopped) setLastPingError(messageOf(e));
      }
    };

    void ping();
    const pingTimer = setInterval(() => void ping(), PING_INTERVAL_MS);
    const fixTimer = setInterval(() => void takeFix(), FIX_REFRESH_MS);
    return () => {
      stopped = true;
      clearInterval(pingTimer);
      clearInterval(fixTimer);
    };
  }, [token, availability, vehicle, api, takeFix]);

  // ── Mutations ─────────────────────────────────────────────────────────────

  const mutate = useMemo<RiderMutations>(
    () => ({
      acceptOffer: async (orderId) => {
        await api.acceptDispatchOffer(orderId);
        return {
          message: 'Delivery accepted. Navigate to the store when you are ready.',
          reference: `order ${orderId.slice(0, 6).toUpperCase()}`,
        };
      },
      declineOffer: async (orderId) => {
        await api.declineDispatchOffer(orderId);
        return { message: 'Offer declined and returned to dispatch.', reference: `order ${orderId.slice(0, 6).toUpperCase()}` };
      },
      confirmPickup: async (orderId) => {
        await api.transitionOrderStatus(orderId, 'PICKED_UP');
        return { message: 'Pickup confirmed. Start the delivery when you set off.', reference: `order ${orderId.slice(0, 6).toUpperCase()}` };
      },
      startTransit: async (orderId) => {
        await api.transitionOrderStatus(orderId, 'IN_TRANSIT');
        return { message: 'In transit. The customer has been told you are on the way.', reference: `order ${orderId.slice(0, 6).toUpperCase()}` };
      },
      confirmDelivery: async (orderId) => {
        await api.transitionOrderStatus(orderId, 'DELIVERED');
        return { message: 'Delivery complete.', reference: `order ${orderId.slice(0, 6).toUpperCase()}` };
      },
      reportFailed: async (orderId) => {
        await api.transitionOrderStatus(orderId, 'FAILED_DELIVERY');
        return {
          message: 'Reported as failed. The order is routed back to the store for re-attempt or return.',
          reference: `order ${orderId.slice(0, 6).toUpperCase()}`,
        };
      },
    }),
    [api],
  );

  const request = useCallback(
    (kind: RiderActionKind, target: ConfirmTarget, exec: PendingConfirmation['exec']) => {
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
    const key = confirmation.target.value;
    setPending((prev) => new Set(prev).add(key));
    try {
      const result = await confirmation.exec();
      setConfirmOutcome({ kind: 'success', message: result.message, reference: result.reference ?? null });
      setActionErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    } catch (e) {
      if (isUnknownOutcome(e)) {
        setConfirmOutcome({ kind: 'unknown', message: 'Request timed out. Current state is being verified.', reference: null });
      } else {
        setConfirmOutcome({ kind: 'error', message: messageOf(e), reference: null });
      }
      setActionErrors((prev) => ({ ...prev, [key]: messageOf(e) }));
    } finally {
      inFlight.current = false;
      setConfirmBusy(false);
      setLastMutationAt(Date.now());
      setPending((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
      // Re-read after every outcome — show server truth, never an assumption.
      void refresh({ silent: true });
    }
  }, [confirmation, refresh]);

  const loadOrderEvents = useCallback((orderId: string) => api.getOrderEvents(orderId), [api]);

  const setArrival = useCallback((next: Partial<ArrivalState>) => {
    setArrivalState((prev) => ({ ...prev, ...next }));
  }, []);

  const resetArrival = useCallback(() => {
    setArrivalState({ arrivedAtPickup: false, arrivedAtCustomer: false });
  }, []);

  const setAvailability = useCallback((next: 'online' | 'offline') => {
    setAvailabilityState(next);
    void saveSetting(KEYS.availability, next);
  }, []);

  const setVehicle = useCallback((next: string) => {
    setVehicleState(next);
    void saveSetting(KEYS.vehicle, next);
  }, []);

  const productMap = useMemo(() => {
    const m = new Map<string, StoreProduct>();
    for (const p of products) m.set(String(p.id), p);
    return m;
  }, [products]);

  const myOrderIds = useMemo(() => new Set(myJobs.map((j) => String(j.id))), [myJobs]);
  const myOrders = useMemo(() => orders.filter((o) => myOrderIds.has(String(o.id))), [orders, myOrderIds]);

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

  const state: RiderState = {
    hydrated,
    connected: !!token,
    me,
    orders,
    myJobs,
    myOrders,
    offers,
    notifications,
    welfare,
    store,
    products: productMap,
    loading,
    errors,
    refreshing,
    freshness,
    lastLoadedAt,
    socketOpen,
    nothingLoaded,
    location: { state: locationState, fix, permission, acquiring, lastPingAt, lastPingError },
    arrival,
    availability,
    vehicle,
    pending,
    actionErrors,
    confirmation,
    confirmBusy,
    confirmOutcome,
    lastMutationAt,
  };

  const actions: RiderActions = {
    connect,
    disconnect,
    refresh: () => void refresh(),
    loadSurface: (s) => void loadSurface(s),
    request,
    confirm: () => void confirm(),
    dismissConfirmation,
    setArrival,
    resetArrival,
    setAvailability,
    setVehicle,
    enableLocation,
    refreshFix,
    loadOrderEvents,
    mutate,
  };

  return { state, actions };
}
