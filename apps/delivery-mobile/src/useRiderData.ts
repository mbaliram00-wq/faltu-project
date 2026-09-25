/**
 * Rider data + actions. Server is the source of truth: every mutation is
 * optimistic only where the UI must feel instant, and always reconciled (or
 * reverted) against the server answer.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CodView,
  DispatchHistoryItem,
  DispatchOffer,
  DispatchQueueItem,
  Notification,
  Order,
  PayoutSummary,
} from '@faltu/api-client';
import {
  IDLE_SYNC,
  PING_INTERVAL_MS,
  shouldPingLocation,
  COD_MIN_PAISA,
  confirmAvailability,
  createOfflineQueue,
  detectLocale,
  errorCopy,
  isActiveDelivery,
  isLocale,
  isWithinArrivalRadius,
  rejectAvailability,
  routeNotification,
  setAvailability,
  t as translate,
  type AvailabilityState,
  type DeliveryPosition,
  type ErrorCopy,
  type Locale,
  type NotificationRoute,
} from '@faltu/delivery-app';
import { AppState } from 'react-native';
import {
  canUseDeviceLocation,
  clearToken,
  createClient,
  devLogin,
  errorCode,
  errorMessage,
  getDevicePosition,
  loadLocalePref,
  loadToken,
  saveLocalePref,
  saveToken,
  WS_BASE,
} from './api';
import { orderIdFromLastNotification, registerForPush, subscribeNotificationTaps } from './push';
import { createRiderSocket, type SocketStatus } from './ws';

export type LocationPermission = 'granted' | 'denied' | 'undetermined';

export interface RiderStatus {
  copy: ErrorCopy | null;
  /** Backend/transport code behind `copy` — drives retry affordances. */
  code?: string;
}

export interface RiderData {
  token: string;
  authed: boolean;
  booting: boolean;
  riderId: string;
  refreshing: boolean;
  status: RiderStatus;
  availability: AvailabilityState;
  orders: Order[];
  myJobs: DispatchQueueItem[];
  offers: DispatchOffer[];
  notifications: Notification[];
  payout: PayoutSummary | null;
  cod: CodView | null;
  history: DispatchHistoryItem[];
  selectedOrderId: string | null;
  activeOrder: Order | null;
  position: DeliveryPosition;
  location: { lastPingAt: number | null; pinging: boolean; permission: LocationPermission; deviceSupported: boolean };
  pendingAction: string | null;
  unreadCount: number;
  /** Queued offline transitions awaiting replay (0 = all synced). */
  pendingSync: number;
  /** Realtime socket state — 'closed' means polling fallback only. */
  socketStatus: SocketStatus;
  locale: Locale;
  setLocale(locale: Locale): void;
  t(key: string, vars?: Record<string, string | number>): string;
  signIn(token: string): Promise<void>;
  devSignIn(): Promise<void>;
  signOut(): void;
  refresh(): Promise<void>;
  toggleAvailability(online: boolean): Promise<void>;
  acceptOffer(orderId: string): Promise<void>;
  declineOffer(orderId: string): Promise<void>;
  transition(orderId: string, to: string): Promise<boolean>;
  reportIssue(orderId: string, reasonCode: string): Promise<boolean>;
  requestOtp(orderId: string): Promise<string | null>;
  submitProof(orderId: string, otp: string): Promise<boolean>;
  collectCod(orderId: string, amountPaisa?: number): Promise<boolean>;
  failCod(orderId: string): Promise<boolean>;
  pingLocation(requestIfDenied?: boolean): Promise<void>;
  markArrived(kind: 'pickup' | 'customer'): void;
  selectOrder(id: string | null): void;
  markRead(id: string): Promise<void>;
  routeForNotification(n: Notification): NotificationRoute;
}

export function useRiderData(): RiderData {
  const tokenRef = useRef<string>('');
  const client = useMemo(() => createClient(() => tokenRef.current || null), []);
  /** Last value the server confirmed for availability — the only safe rollback target. */
  const confirmedOnlineRef = useRef<boolean | null>(null);

  /**
   * Offline transition queue: a tap in a dead zone is recorded and replayed in
   * order. The server's status CAS makes a replay after a timeout idempotent.
   */
  const queue = useMemo(
    () =>
      createOfflineQueue<{ orderId: string; to: string }>({
        send: async (a) => {
          await client.transitionOrderStatus(a.orderId, a.to);
        },
        // Transport failures retry; a 4xx (invalid transition) is dropped.
        isRetryable: (err) => {
          const code = errorCode(err);
          return code === undefined || code === 'NETWORK';
        },
        onChange: setPendingSync,
      }),
    [client],
  );

  const [token, setToken] = useState<string>(tokenRef.current);
  const [authed, setAuthed] = useState(false);
  const [booting, setBooting] = useState(false);
  const [riderId, setRiderId] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [status, setStatus] = useState<RiderStatus>({ copy: null });
  const [availability, setAvailabilityState] = useState<AvailabilityState>({
    online: false,
    status: IDLE_SYNC,
  });
  const [orders, setOrders] = useState<Order[]>([]);
  const [myJobs, setMyJobs] = useState<DispatchQueueItem[]>([]);
  const [offers, setOffers] = useState<DispatchOffer[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [payout, setPayout] = useState<PayoutSummary | null>(null);
  const [cod, setCod] = useState<CodView | null>(null);
  const [history, setHistory] = useState<DispatchHistoryItem[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [arrivedPickup, setArrivedPickup] = useState(false);
  const [arrivedCustomer, setArrivedCustomer] = useState(false);
  const [lastPingAt, setLastPingAt] = useState<number | null>(null);
  const [pinging, setPinging] = useState(false);
  const [permission, setPermission] = useState<LocationPermission>('undetermined');
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [pendingSync, setPendingSync] = useState(0);
  const [socketStatus, setSocketStatus] = useState<SocketStatus>('closed');
  const [locale, setLocaleState] = useState<Locale>('en');
  /** Last accepted GPS fix — drives the pickup arrival fence. */
  const [lastFix, setLastFix] = useState<{ lat: number; lng: number } | null>(null);
  /** Offline transitions that already advanced the UI but not yet the server. */
  const [optimisticStatus, setOptimisticStatus] = useState<Record<string, string>>({});

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    void saveLocalePref(next);
  }, []);

  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => translate(locale, key, vars),
    [locale],
  );

  /** Mirrors the ping state for the cadence loop (state alone would be stale inside the interval). */
  const pingRef = useRef<{ pinging: boolean; lastPingAt: number | null; permission: LocationPermission }>(
    { pinging: false, lastPingAt: null, permission: 'undetermined' },
  );

  /** Every failure goes through here so the banner keeps its retry code. */
  const fail = useCallback((e: unknown) => {
    const code = typeof e === 'object' && e !== null && 'code' in e ? String((e as { code: unknown }).code) : errorCode(e);
    const message = typeof e === 'object' && e !== null && 'message' in e ? String((e as { message: unknown }).message) : errorMessage(e);
    setStatus({ copy: errorCopy(code, message), code });
  }, []);

  const reload = useCallback(async () => {
    const [me, list, mine, offs, notifs] = await Promise.all([
      client.me(),
      client.listOrders(),
      client.listMyDispatchAssignments().catch(() => [] as DispatchQueueItem[]),
      client.listMyDispatchOffers().catch(() => [] as DispatchOffer[]),
      client.listNotifications({ limit: 30 }).catch(() => [] as Notification[]),
    ]);
    setRiderId(me.sub);
    setOrders(list);
    setMyJobs(mine);
    setOffers(offs);
    setNotifications(notifs);
    try {
      setPayout(await client.getMyEarnings());
    } catch {
      setPayout(null);
    }
    try {
      setHistory(await client.listMyDispatchHistory({ limit: 20 }));
    } catch {
      setHistory([]);
    }
    try {
      const a = await client.getRiderAvailability();
      confirmedOnlineRef.current = a.online;
      setAvailabilityState(confirmAvailability(a.online));
    } catch {
      // Availability store may be unwired in some environments — leave idle.
    }
  }, [client]);

  // Boot: restore the persisted session (keychain on native, localStorage on web),
  // then validate it against the server before showing an authenticated screen.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [stored, savedLocale] = await Promise.all([loadToken(), loadLocalePref()]);
      if (cancelled) return;
      if (isLocale(savedLocale)) setLocaleState(savedLocale);
      else
        setLocaleState(
          detectLocale((globalThis as { navigator?: { language?: string } }).navigator?.language),
        );
      if (!stored) return;
      tokenRef.current = stored;
      setToken(stored);
      setBooting(true);
      try {
        const me = await client.me();
        if (cancelled) return;
        setRiderId(me.sub);
        setAuthed(true);
        await reload();
      } catch (e) {
        if (!cancelled) fail(e);
      } finally {
        if (!cancelled) setBooting(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [client, reload]);

  // Resume: the app may have been backgrounded for hours. Refetch rather than
  // trusting whatever the last poll left in memory.
  useEffect(() => {
    if (!authed) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void reload().catch(() => undefined);
    });
    return () => sub.remove();
  }, [authed, reload]);

  const signIn = useCallback(
    async (raw: string) => {
      const next = raw.trim();
      if (!next) {
        fail({ code: 'VALIDATION_ERROR' });
        return;
      }
      setBooting(true);
      setStatus({ copy: null });
      try {
        const probe = createClient(() => next);
        const me = await probe.me();
        tokenRef.current = next;
        setToken(next);
        void saveToken(next);
        setRiderId(me.sub);
        setAuthed(true);
        await reload();
      } catch (e) {
        fail(e);
      } finally {
        setBooting(false);
      }
    },
    [reload],
  );

  /** Local dev shortcut: mint a seed-rider JWT, then reuse the normal sign-in. */
  const devSignIn = useCallback(async () => {
    setBooting(true);
    setStatus({ copy: null });
    try {
      await signIn(await devLogin());
    } catch (e) {
      fail(e);
      setBooting(false);
    }
  }, [signIn]);

  const signOut = useCallback(() => {
    tokenRef.current = '';
    setToken('');
    void clearToken();
    confirmedOnlineRef.current = null;
    queue.clear();
    setOptimisticStatus({});
    setSocketStatus('closed');
    setLastFix(null);
    setAuthed(false);
    setRiderId('');
    setOrders([]);
    setMyJobs([]);
    setOffers([]);
    setNotifications([]);
    setPayout(null);
    setHistory([]);
    setSelectedOrderId(null);
    setStatus({ copy: null });
  }, [queue]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await reload();
    } catch (e) {
      fail(e);
    } finally {
      setRefreshing(false);
    }
  }, [reload]);

  const toggleAvailability = useCallback(
    async (online: boolean) => {
      setPendingAction('availability');
      setAvailabilityState((cur) => setAvailability(cur, online));
      try {
        const rec = await client.setRiderAvailability(online);
        confirmedOnlineRef.current = rec.online;
        setAvailabilityState(confirmAvailability(rec.online));
        setStatus({ copy: null });
      } catch (e) {
        const copy = errorCopy(errorCode(e), errorMessage(e));
        // Roll back to what the server last confirmed, not to the inverse of
        // this attempt (a failed re-toggle would otherwise "confirm" a lie).
        const last = confirmedOnlineRef.current ?? !online;
        setAvailabilityState(rejectAvailability({ online: last, status: IDLE_SYNC }, copy.title));
        setStatus({ copy });
      } finally {
        setPendingAction(null);
      }
    },
    [client],
  );

  const acceptOffer = useCallback(
    async (orderId: string) => {
      setPendingAction(`accept:${orderId}`);
      try {
        await client.acceptDispatchOffer(orderId);
        await reload();
        setSelectedOrderId(orderId);
        setStatus({ copy: null });
      } catch (e) {
        fail(e);
      } finally {
        setPendingAction(null);
      }
    },
    [client, reload],
  );

  const declineOffer = useCallback(
    async (orderId: string) => {
      setPendingAction(`decline:${orderId}`);
      try {
        await client.declineDispatchOffer(orderId);
        await reload();
        setStatus({ copy: null });
      } catch (e) {
        fail(e);
      } finally {
        setPendingAction(null);
      }
    },
    [client, reload],
  );

  const transition = useCallback(
    async (orderId: string, to: string) => {
      setPendingAction(`transition:${to}`);
      try {
        await client.transitionOrderStatus(orderId, to);
        await reload();
        if (to === 'PICKED_UP') setArrivedPickup(false);
        if (to === 'DELIVERED' || to === 'RETURNED') {
          setArrivedCustomer(false);
          setSelectedOrderId(null);
        }
        setStatus({ copy: null });
        return true;
      } catch (e) {
        const code = errorCode(e);
        // Offline: keep the tap, advance the UI optimistically, replay later.
        if (code === undefined || code === 'NETWORK') {
          queue.enqueue({ orderId, to });
          setOptimisticStatus((prev) => ({ ...prev, [orderId]: to }));
          setStatus({ copy: null });
          return true;
        }
        fail(e);
        // The server may have applied the transition and failed a side effect
        // (e.g. stock consume) — refetch so the UI shows server truth, not a
        // stale phase the rider cannot act on.
        void reload().catch(() => undefined);
        return false;
      } finally {
        setPendingAction(null);
      }
    },
    [client, queue, reload],
  );

  const reportIssue = useCallback(
    async (orderId: string, _reasonCode: string) => {
      // ponytail: reason code is UI-only until the backend accepts it on the
      // failed-delivery route (Phase 4). The transition is the real effect.
      return transition(orderId, 'FAILED_DELIVERY');
    },
    [transition],
  );

  const requestOtp = useCallback(
    async (orderId: string): Promise<string | null> => {
      setPendingAction('proof:request');
      try {
        const res = await client.requestDeliveryOtp(orderId);
        setStatus({ copy: null });
        return res.devOtp ?? null;
      } catch (e) {
        fail(e);
        return null;
      } finally {
        setPendingAction(null);
      }
    },
    [client],
  );

  const submitProof = useCallback(
    async (orderId: string, otp: string): Promise<boolean> => {
      setPendingAction('proof:submit');
      try {
        await client.submitDeliveryProof(orderId, { type: 'OTP', otp });
        await reload();
        setArrivedCustomer(false);
        setSelectedOrderId(null);
        setStatus({ copy: null });
        return true;
      } catch (e) {
        fail(e);
        return false;
      } finally {
        setPendingAction(null);
      }
    },
    [client, reload],
  );

  const collectCod = useCallback(
    async (orderId: string, amountPaisa?: number): Promise<boolean> => {
      setPendingAction('cod:collect');
      try {
        const view = await client.getOrderCod(orderId);
        // Partial collections are allowed server-side; default to the full
        // outstanding amount so the one-tap path needs no typing.
        const amount = Math.min(
          Math.max(COD_MIN_PAISA, Math.round(amountPaisa ?? view.outstandingPaisa)),
          view.outstandingPaisa,
        );
        const updated = await client.collectOrderCod(orderId, amount);
        setCod(updated);
        setStatus({ copy: null });
        return true;
      } catch (e) {
        fail(e);
        return false;
      } finally {
        setPendingAction(null);
      }
    },
    [client],
  );

  const failCod = useCallback(
    async (orderId: string): Promise<boolean> => {
      setPendingAction('cod:fail');
      try {
        setCod(await client.failOrderCod(orderId));
        setStatus({ copy: null });
        return true;
      } catch (e) {
        fail(e);
        return false;
      } finally {
        setPendingAction(null);
      }
    },
    [client],
  );

  const pingLocation = useCallback(async (requestIfDenied = false) => {
    if (pingRef.current.pinging) return;
    pingRef.current = { ...pingRef.current, pinging: true };
    setPinging(true);
    try {
      const pos = await getDevicePosition({ requestIfDenied });
      await client.updateDispatchLocation(pos.lat, pos.lng);
      const at = Date.now();
      pingRef.current = { pinging: false, lastPingAt: at, permission: 'granted' };
      setLastPingAt(at);
      setPermission('granted');
      setLastFix(pos);
      setStatus({ copy: null });
    } catch (e) {
      const msg = errorMessage(e);
      const denied = /denied|permission/i.test(msg);
      pingRef.current = {
        ...pingRef.current,
        pinging: false,
        permission: denied ? 'denied' : pingRef.current.permission,
      };
      if (denied) setPermission('denied');
      fail({ message: msg });
    } finally {
      setPinging(false);
    }
  }, [client, fail]);

  const markArrived = useCallback((kind: 'pickup' | 'customer') => {
    if (kind === 'pickup') setArrivedPickup(true);
    else setArrivedCustomer(true);
  }, []);

  const selectOrder = useCallback((id: string | null) => setSelectedOrderId(id), []);

  const markRead = useCallback(
    async (id: string) => {
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
      try {
        await client.markNotificationRead(id);
      } catch {
        // best effort — the local read state is cosmetic
      }
    },
    [client],
  );

  const routeForNotification = useCallback((n: Notification): NotificationRoute => {
    const data = (n.data ?? {}) as Record<string, unknown>;
    return routeNotification({ type: n.type, data });
  }, []);

  const myOrderIds = useMemo(() => new Set(myJobs.map((j) => String(j.id))), [myJobs]);
  const myOrders = useMemo(
    () => orders.filter((o) => myOrderIds.has(String(o.id))),
    [orders, myOrderIds],
  );
  const activeOrders = useMemo(
    () => myOrders.filter((o) => isActiveDelivery(String(o.status))),
    [myOrders],
  );

  const activeOrder = useMemo<Order | null>(() => {
    const withOptimistic = (order: Order): Order => {
      const pending = optimisticStatus[String(order.id)];
      return pending && pending !== String(order.status) ? { ...order, status: pending } : order;
    };
    if (selectedOrderId) {
      const selected = myOrders.find((o) => String(o.id) === selectedOrderId);
      if (selected) return withOptimistic(selected);
    }
    const fromOrders = activeOrders[0];
    if (fromOrders) return withOptimistic(fromOrders);
    const job = myJobs.find((j) => isActiveDelivery(String(j.status)));
    if (!job) return null;
    return withOptimistic({
      id: String(job.id),
      userId: String(job.buyerId ?? ''),
      storeId: String(job.storeId),
      status: String(job.status),
      totalPaisa: Number(job.totalPaisa ?? 0),
    });
  }, [selectedOrderId, myOrders, activeOrders, myJobs, optimisticStatus]);

  useEffect(() => {
    setArrivedPickup(false);
    setArrivedCustomer(false);
  }, [activeOrder?.id]);

  useEffect(() => {
    const id = activeOrder?.id;
    if (!id) {
      setCod(null);
      return;
    }
    let cancelled = false;
    void client
      .getOrderCod(String(id))
      .then((view) => {
        if (!cancelled) setCod(view);
      })
      .catch(() => {
        if (!cancelled) setCod(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeOrder?.id, client]);

  // ponytail: 15s offers poll while online. Swap for the rider WS channel when
  // mobile gets a socket client — polling only runs for an available rider.
  useEffect(() => {
    if (!authed || !availability.online) return;
    const timer = setInterval(() => {
      void client
        .listMyDispatchOffers()
        .then(setOffers)
        .catch(() => undefined);
    }, 15_000);
    return () => clearInterval(timer);
  }, [authed, availability.online, client]);

  // Dispatch can only see a rider who reports in: ping while online on an
  // active delivery, at the shared cadence, and stop the moment either ends.
  const activeDeliveryId = activeOrder?.id ?? null;
  useEffect(() => {
    if (!authed || !availability.online || !activeDeliveryId) return;
    const tick = () => {
      const s = pingRef.current;
      if (
        shouldPingLocation({
          online: true,
          hasActiveDelivery: true,
          permission: s.permission,
          pinging: s.pinging,
          lastPingAt: s.lastPingAt,
          now: Date.now(),
        })
      ) {
        void pingLocation();
      }
    };
    tick();
    const timer = setInterval(tick, PING_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [authed, availability.online, activeDeliveryId, pingLocation]);

  const position: DeliveryPosition = useMemo(
    () => ({
      status: String(activeOrder?.status ?? ''),
      atPickup: arrivedPickup,
      atCustomer: arrivedCustomer,
    }),
    [activeOrder?.status, arrivedPickup, arrivedCustomer],
  );

  // Realtime channel: offers/assignments land without waiting for the 15s poll.
  // Events only trigger a refetch — the server stays the source of truth.
  const reloadDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!authed || !riderId) return;
    const socket = createRiderSocket({
      url: WS_BASE,
      token: tokenRef.current,
      channel: `user:${riderId}`,
      onStatus: setSocketStatus,
      onEvent: (event) => {
        if (!['dispatch.offer', 'dispatch.assigned', 'order.status', 'notification.created'].includes(event)) return;
        if (reloadDebounceRef.current) clearTimeout(reloadDebounceRef.current);
        reloadDebounceRef.current = setTimeout(() => {
          void reload().catch(() => undefined);
        }, 500);
      },
    });
    return () => {
      socket.close();
      if (reloadDebounceRef.current) clearTimeout(reloadDebounceRef.current);
    };
  }, [authed, riderId, reload]);

  // Push registration + tap routing. Fail-soft: no FCM creds → no push, the
  // WS channel and polling still carry offers.
  const pushTriedRef = useRef(false);
  useEffect(() => {
    if (!authed) {
      pushTriedRef.current = false;
      return;
    }
    if (!pushTriedRef.current) {
      pushTriedRef.current = true;
      void registerForPush(client).catch(() => undefined);
      void orderIdFromLastNotification().then((id) => {
        if (id) setSelectedOrderId(id);
      });
    }
    let sub: { remove: () => void } | null = null;
    void subscribeNotificationTaps((orderId) => setSelectedOrderId(orderId)).then((s) => {
      sub = s;
    });
    return () => sub?.remove();
  }, [authed, client]);

  // Queue replay: on reconnect, on foreground, and on a 10s timer while items
  // remain. Success clears the optimistic overrides and reconciles from server.
  useEffect(() => {
    if (!authed) return;
    const flush = () => {
      void queue.flush().then(({ pending }) => {
        if (pending === 0) {
          setOptimisticStatus({});
          void reload().catch(() => undefined);
        }
      });
    };
    if (pendingSync > 0) flush();
    if (socketStatus === 'open') flush();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && pendingSync > 0) flush();
    });
    const timer = pendingSync > 0 ? setInterval(flush, 10_000) : null;
    return () => {
      sub.remove();
      if (timer) clearInterval(timer);
    };
  }, [authed, pendingSync, socketStatus, queue, reload]);

  // Arrival fence: store coords are known, so the pickup leg auto-arrives the
  // moment the rider is inside the radius. Drop-off stays manual (no coords).
  useEffect(() => {
    if (!activeOrder || arrivedPickup) return;
    if (String(activeOrder.status) !== 'ASSIGNED') return;
    const store = activeOrder.store;
    if (!store || typeof store.lat !== 'number' || typeof store.lng !== 'number') return;
    if (isWithinArrivalRadius(lastFix, { lat: store.lat, lng: store.lng })) setArrivedPickup(true);
  }, [activeOrder, lastFix, arrivedPickup]);

  const unreadCount = useMemo(() => notifications.filter((n) => !n.read).length, [notifications]);

  return {
    token,
    authed,
    booting,
    riderId,
    refreshing,
    status,
    availability,
    orders,
    myJobs,
    offers,
    notifications,
    payout,
    cod,
    history,
    selectedOrderId,
    activeOrder,
    position,
    location: {
      lastPingAt,
      pinging,
      permission,
      deviceSupported: canUseDeviceLocation(),
    },
    pendingAction,
    unreadCount,
    pendingSync,
    socketStatus,
    locale,
    setLocale,
    t,
    signIn,
    devSignIn,
    signOut,
    refresh,
    toggleAvailability,
    acceptOffer,
    declineOffer,
    transition,
    reportIssue,
    requestOtp,
    submitProof,
    collectCod,
    failCod,
    pingLocation,
    markArrived,
    selectOrder,
    markRead,
    routeForNotification,
  };
}
