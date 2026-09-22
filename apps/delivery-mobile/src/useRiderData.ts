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
  confirmAvailability,
  errorCopy,
  isActiveDelivery,
  rejectAvailability,
  routeNotification,
  setAvailability,
  type AvailabilityState,
  type DeliveryPosition,
  type ErrorCopy,
  type NotificationRoute,
} from '@faltu/delivery-app';
import {
  canUseDeviceLocation,
  createClient,
  devLogin,
  errorCode,
  errorMessage,
  getDevicePosition,
  readToken,
  writeToken,
} from './api';

export type LocationPermission = 'granted' | 'denied' | 'undetermined';

export interface RiderStatus {
  copy: ErrorCopy | null;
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
  collectCod(orderId: string): Promise<boolean>;
  failCod(orderId: string): Promise<boolean>;
  pingLocation(): Promise<void>;
  markArrived(kind: 'pickup' | 'customer'): void;
  selectOrder(id: string | null): void;
  markRead(id: string): Promise<void>;
  routeForNotification(n: Notification): NotificationRoute;
}

export function useRiderData(): RiderData {
  const tokenRef = useRef<string>(readToken());
  const client = useMemo(() => createClient(() => tokenRef.current || null), []);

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
      setAvailabilityState(confirmAvailability(a.online));
    } catch {
      // Availability store may be unwired in some environments — leave idle.
    }
  }, [client]);

  useEffect(() => {
    if (!tokenRef.current) return;
    let cancelled = false;
    setBooting(true);
    client
      .me()
      .then((me) => {
        if (cancelled) return;
        setRiderId(me.sub);
        setAuthed(true);
        return reload();
      })
      .catch((e) => {
        if (!cancelled) setStatus({ copy: errorCopy(errorCode(e), errorMessage(e)) });
      })
      .finally(() => {
        if (!cancelled) setBooting(false);
      });
    return () => {
      cancelled = true;
    };
  }, [client, reload]);

  const signIn = useCallback(
    async (raw: string) => {
      const next = raw.trim();
      if (!next) {
        setStatus({ copy: errorCopy('VALIDATION_ERROR') });
        return;
      }
      setBooting(true);
      setStatus({ copy: null });
      try {
        const probe = createClient(() => next);
        const me = await probe.me();
        tokenRef.current = next;
        setToken(next);
        writeToken(next);
        setRiderId(me.sub);
        setAuthed(true);
        await reload();
      } catch (e) {
        setStatus({ copy: errorCopy(errorCode(e), errorMessage(e)) });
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
      setStatus({ copy: errorCopy(errorCode(e), errorMessage(e)) });
      setBooting(false);
    }
  }, [signIn]);

  const signOut = useCallback(() => {
    tokenRef.current = '';
    setToken('');
    writeToken('');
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
  }, []);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await reload();
    } catch (e) {
      setStatus({ copy: errorCopy(errorCode(e), errorMessage(e)) });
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
        setAvailabilityState(confirmAvailability(rec.online));
        setStatus({ copy: null });
      } catch (e) {
        const copy = errorCopy(errorCode(e), errorMessage(e));
        setAvailabilityState(rejectAvailability({ online: !online, status: IDLE_SYNC }, copy.title));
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
        setStatus({ copy: errorCopy(errorCode(e), errorMessage(e)) });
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
        setStatus({ copy: errorCopy(errorCode(e), errorMessage(e)) });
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
        setStatus({ copy: errorCopy(errorCode(e), errorMessage(e)) });
        return false;
      } finally {
        setPendingAction(null);
      }
    },
    [client, reload],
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
        setStatus({ copy: errorCopy(errorCode(e), errorMessage(e)) });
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
        setStatus({ copy: errorCopy(errorCode(e), errorMessage(e)) });
        return false;
      } finally {
        setPendingAction(null);
      }
    },
    [client, reload],
  );

  const collectCod = useCallback(
    async (orderId: string): Promise<boolean> => {
      setPendingAction('cod:collect');
      try {
        const view = await client.getOrderCod(orderId);
        const updated = await client.collectOrderCod(orderId, Math.max(1, view.outstandingPaisa));
        setCod(updated);
        setStatus({ copy: null });
        return true;
      } catch (e) {
        setStatus({ copy: errorCopy(errorCode(e), errorMessage(e)) });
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
        setStatus({ copy: errorCopy(errorCode(e), errorMessage(e)) });
        return false;
      } finally {
        setPendingAction(null);
      }
    },
    [client],
  );

  const pingLocation = useCallback(async () => {
    setPinging(true);
    try {
      const pos = await getDevicePosition();
      await client.updateDispatchLocation(pos.lat, pos.lng);
      setLastPingAt(Date.now());
      setPermission('granted');
      setStatus({ copy: null });
    } catch (e) {
      const msg = errorMessage(e);
      if (/denied|permission/i.test(msg)) setPermission('denied');
      setStatus({ copy: errorCopy(undefined, msg) });
    } finally {
      setPinging(false);
    }
  }, [client]);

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
    if (selectedOrderId) {
      const selected = myOrders.find((o) => String(o.id) === selectedOrderId);
      if (selected) return selected;
    }
    const fromOrders = activeOrders[0];
    if (fromOrders) return fromOrders;
    const job = myJobs.find((j) => isActiveDelivery(String(j.status)));
    if (!job) return null;
    return {
      id: String(job.id),
      userId: String(job.buyerId ?? ''),
      storeId: String(job.storeId),
      status: String(job.status),
      totalPaisa: Number(job.totalPaisa ?? 0),
    };
  }, [selectedOrderId, myOrders, activeOrders, myJobs]);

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

  const position: DeliveryPosition = useMemo(
    () => ({
      status: String(activeOrder?.status ?? ''),
      atPickup: arrivedPickup,
      atCustomer: arrivedCustomer,
    }),
    [activeOrder?.status, arrivedPickup, arrivedCustomer],
  );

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
