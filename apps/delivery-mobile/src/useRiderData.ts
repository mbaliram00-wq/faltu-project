/**
 * Rider data + actions. Server is the source of truth: every mutation is
 * optimistic only where the UI must feel instant, and always reconciled (or
 * reverted) against the server answer.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { normalizeNotificationPermission } from './notificationPermissions';
import type {
  CodView,
  DispatchHistoryItem,
  DispatchOffer,
  DispatchQueueItem,
  Notification,
  Order,
  PayoutSummary,
  SupportCase,
  SupportCaseMessage,
} from '@faltu/api-client';
import {
  AVAILABILITY_REASSERT_MS,
  IDLE_SYNC,
  OFFER_GONE_CODES,
  OPERATIONAL_INITIAL,
  PING_INTERVAL_MS,
  shouldPingLocation,
  COD_MIN_PAISA,
  newCodIdempotencyKey,
  confirmAvailability,
  createOfflineQueue,
  detectLocale,
  errorCopy,
  localizedErrorCopy,
  isActiveDelivery,
  isLocale,
  isWithinArrivalRadius,
  mergeOffers,
  operationalReduce,
  rejectAvailability,
  requiresServerConfirm,
  routeNotification,
  setAvailability,
  t as translate,
  type AvailabilityState,
  type DeliveryPosition,
  type ErrorCopy,
  type Locale,
  type NotificationRoute,
  type OperationalEvent,
  type OperationalSnapshot,
} from '@faltu/delivery-app';
import { AppState } from 'react-native';
import {
  canUseDeviceLocation,
  checkLocationReadiness,
  clearToken,
  clearCodAttempt,
  loadCodAttempts,
  saveCodAttempt,
  type StoredCodAttempt,
  createClient,
  devLogin,
  errorCode,
  errorMessage,
  GPS_DISABLED_CODE,
  getDevicePosition,
  logGps,
  loadLocalePref,
  loadToken,
  loadActiveOrder,
  openLocationSettings,
  saveLocalePref,
  saveActiveOrder,
  saveToken,
  serverLogout,
  WS_BASE,
} from './api';
import { orderIdFromLastNotification, registerForPush, subscribeNotificationTaps } from './push';
import {
  getBackgroundPermission,
  requestBackgroundPermission,
  shouldTrackInBackground,
  startBackgroundLocation,
  stopBackgroundLocation,
  type BackgroundPermission,
} from './backgroundLocation';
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
  /** Operational state machine: readiness → go-online → online → reconnect. */
  operational: OperationalSnapshot;
  orders: Order[];
  myJobs: DispatchQueueItem[];
  offers: DispatchOffer[];
  notifications: Notification[];
  payout: PayoutSummary | null;
  cod: CodView | null;
  /** Unresolved, durable COD requests keyed by order; tender/amount lock retry. */
  codPendingAttempts?: Record<string, Pick<StoredCodAttempt, 'method' | 'amountPaisa'>>;
  history: DispatchHistoryItem[];
  selectedOrderId: string | null;
  activeOrder: Order | null;
  position: DeliveryPosition;
  location: {
    lastPingAt: number | null;
    pinging: boolean;
    permission: LocationPermission;
    deviceSupported: boolean;
    /** Device GPS switch as last observed by a ping/readiness check. */
    gpsEnabled: boolean;
    /** false (native only) ⇒ the OS will never prompt again — open Settings. */
    canAskAgain: boolean | null;
  };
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
  transition(orderId: string, to: string, opts?: { reason?: string; handoverCode?: string }): Promise<boolean>;
  reportIssue(orderId: string, reasonCode: string): Promise<boolean>;
  /** Ask the server to text the buyer a code. `ok` separates "sent" from
   *  "failed" — devOtp is only present on a local stack. */
  requestOtp(orderId: string): Promise<{ ok: boolean; devOtp?: string }>;
  submitProof(orderId: string, otp: string): Promise<boolean>;
  /** Upload a server-stored evidence photo; returns the server-issued id or null. */
  uploadProofPhoto(orderId: string, base64: string, contentType?: string): Promise<{ id: string; url: string } | null>;
  /** Complete delivery using a server-issued evidence id. */
  submitPhotoProof(orderId: string, photoId: string): Promise<boolean>;
  collectCod(orderId: string, amountPaisa?: number, method?: 'CASH' | 'UPI'): Promise<boolean>;
  failCod(orderId: string): Promise<boolean>;
  pingLocation(requestIfDenied?: boolean): Promise<void>;
  /** Android "Allow all the time" state for background tracking. */
  backgroundPermission: BackgroundPermission;
  /** Start the native background tracker (active delivery). */
  enableBackgroundTracking(): Promise<boolean>;
  markArrived(kind: 'pickup' | 'customer'): void;
  selectOrder(id: string | null): void;
  markRead(id: string): Promise<void>;
  markAllRead(): Promise<void>;
  routeForNotification(n: Notification): NotificationRoute;
  supportCases: SupportCase[];
  createSupportCase(input: { subject: string; message: string; orderId?: string }): Promise<boolean>;
  replySupportCase(caseId: string, body: string): Promise<boolean>;
  refreshSupportCases(): Promise<void>;
  profileName: string | null;
  profilePhone: string | null;
  profileEmail: string | null;
  profileError: string | null;
  refreshProfile(): Promise<void>;
  editProfile(input: { name?: string | null; email?: string | null }): Promise<boolean>;
  notificationPrefs: { push: boolean; sms: boolean; email: boolean; quietStart: string | null; quietEnd: string | null } | null;
  osNotificationPermission: 'granted' | 'denied' | 'undetermined';
  refreshOsPermission(): Promise<void>;
  updateNotificationPrefs(prefs: { channels?: { push?: boolean; sms?: boolean; email?: boolean }; quietStart?: string | null; quietEnd?: string | null }): Promise<boolean>;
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
  /** Operational machine: readiness checks, server confirmation, reconnects. */
  const [operational, setOperational] = useState<OperationalSnapshot>(OPERATIONAL_INITIAL);
  /** Rider's latest intent — in-flight server answers for a superseded intent are ignored. */
  const intentRef = useRef<boolean | null>(null);
  const operationalRef = useRef<OperationalSnapshot>(OPERATIONAL_INITIAL);
  const dispatchOperational = useCallback((ev: OperationalEvent) => {
    setOperational((cur) => {
      const next = operationalReduce(cur, ev, {
        intentOnline: intentRef.current,
        locationUsable: true,
      });
      operationalRef.current = next;
      return next;
    });
  }, []);
  const [orders, setOrders] = useState<Order[]>([]);
  const [myJobs, setMyJobs] = useState<DispatchQueueItem[]>([]);
  const [offers, setOffers] = useState<DispatchOffer[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [payout, setPayout] = useState<PayoutSummary | null>(null);
  const [cod, setCod] = useState<CodView | null>(null);
  const [codPendingAttempts, setCodPendingAttempts] = useState<Record<string, Pick<StoredCodAttempt, 'method' | 'amountPaisa'>>>({});
  const [history, setHistory] = useState<DispatchHistoryItem[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [arrivedPickup, setArrivedPickup] = useState(false);
  const [arrivedCustomer, setArrivedCustomer] = useState(false);
  const [lastPingAt, setLastPingAt] = useState<number | null>(null);
  const [pinging, setPinging] = useState(false);
  const [permission, setPermission] = useState<LocationPermission>('undetermined');
  const [unreadFromServer, setUnreadFromServer] = useState<number | null>(null);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [pendingSync, setPendingSync] = useState(0);
  const [socketStatus, setSocketStatus] = useState<SocketStatus>('closed');
  const [locale, setLocaleState] = useState<Locale>('en');
  const [supportCases, setSupportCases] = useState<SupportCase[]>([]);
  /** Rider display name + contact from /me (best-effort; principal always answers). */
  const [profileName, setProfileName] = useState<string | null>(null);
  const [profilePhone, setProfilePhone] = useState<string | null>(null);
  const [profileEmail, setProfileEmail] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  /** Application notification preferences (server-side channel toggles). */
  const [notificationPrefs, setNotificationPrefs] = useState<{
    push: boolean;
    sms: boolean;
    email: boolean;
    quietStart: string | null;
    quietEnd: string | null;
  } | null>(null);
  /** OS-level notification permission — distinct from app preferences. */
  const [osNotificationPermission, setOsNotificationPermission] =
    useState<'granted' | 'denied' | 'undetermined'>('undetermined');
  /** Device GPS switch, as last observed by a ping — drives the "GPS off" chip. */
  const [gpsEnabled, setGpsEnabled] = useState(true);
  /** Native: false ⇒ the OS will never prompt again — rider needs Settings. */
  const [canAskAgain, setCanAskAgain] = useState<boolean | null>(null);
  /** Android "Allow all the time" state — gates background tracking. */
  const [backgroundPermission, setBackgroundPermission] = useState<BackgroundPermission>('undetermined');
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

  /**
   * One setter for "the delivery I am working": every path (accept, notification
   * tap, explicit select, completion) goes through it so the choice survives an
   * OS kill. Restored at boot; a stale id simply falls back to the next active
   * assignment.
   */
  const chooseOrder = useCallback((id: string | null) => {
    setSelectedOrderId(id);
    void saveActiveOrder(id);
  }, []);

  /** Mirrors the ping state for the cadence loop (state alone would be stale inside the interval). */
  const pingRef = useRef<{ pinging: boolean; lastPingAt: number | null; permission: LocationPermission }>(
    { pinging: false, lastPingAt: null, permission: 'undetermined' },
  );

  /**
   * In-flight COD attempt per order: the key is reused only for the same
   * amount, so a retry after a timeout is a server-side replay, never a
   * second collection. Cleared once the outcome is settled.
   */
  const codAttemptRef = useRef<Record<string, StoredCodAttempt>>({});

  /** Every failure goes through here so the banner keeps its retry code. */
  const fail = useCallback((e: unknown) => {
    const code = typeof e === 'object' && e !== null && 'code' in e ? String((e as { code: unknown }).code) : errorCode(e);
    const message = typeof e === 'object' && e !== null && 'message' in e ? String((e as { message: unknown }).message) : errorMessage(e);
    setStatus({ copy: localizedErrorCopy(code, locale), code });
  }, [locale]);

  // Recover exact keyed COD attempts before a rider can start another tender.
  useEffect(() => {
    let alive = true;
    void loadCodAttempts().then((attempts) => {
      if (!alive) return;
      const merged = { ...attempts, ...codAttemptRef.current };
      codAttemptRef.current = merged;
      setCodPendingAttempts(Object.fromEntries(
        Object.entries(merged).map(([id, attempt]) => [id, { method: attempt.method, amountPaisa: attempt.amountPaisa }]),
      ));
    }).catch((e: unknown) => {
      if (alive) fail(e);
    });
    return () => { alive = false; };
  }, [fail]);
>>>>>>> d289a135 (feat(rider): render operational errors in selected locale)

  const reload = useCallback(async () => {
    const [me, list, mine, offs, notifs] = await Promise.all([
      client.me(),
      client.listOrders(),
      client.listMyDispatchAssignments().catch(() => [] as DispatchQueueItem[]),
      client.listMyDispatchOffers().catch(() => [] as DispatchOffer[]),
      client.listNotifications({ limit: 30 }).catch(() => [] as Notification[]),
    ]);
    setRiderId(me.sub);
    setProfileName(me.name ?? null);
    setProfilePhone(me.phone ?? null);
    setProfileEmail(me.email ?? null);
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
      setNotificationPrefs(await client.getNotificationPreferences());
    } catch {
      setNotificationPrefs(null);
    }
    try {
      const a = await client.getRiderAvailability();
      confirmedOnlineRef.current = a.online;
      intentRef.current = a.online ? intentRef.current ?? true : false;
      setAvailabilityState(confirmAvailability(a.online));
      dispatchOperational({ type: 'SERVER_OK', online: a.online });
    } catch {
      // Availability store may be unwired in some environments — leave idle.
    }
    // Server-side unread count is authoritative (list is capped at 30).
    try {
      const { unread } = await client.getNotificationUnreadCount();
      setUnreadFromServer(unread);
    } catch {
      setUnreadFromServer(null);
    }
  }, [client, dispatchOperational]);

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
        setProfileName(me.name ?? null);
        setProfilePhone(me.phone ?? null);
        setProfileEmail(me.email ?? null);
        setAuthed(true);
        void refreshOsPermission();
        // Resume the delivery the rider was on before the OS killed the app.
        const resumable = await loadActiveOrder();
        if (!cancelled && resumable) chooseOrder(resumable);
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
  }, [client, reload, chooseOrder]);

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
    // Fire the server logout first (bearer-authed, clears session cookies),
    // then clear all local session state. Local clear is the authoritative
    // device action — a failed network call must not trap the rider in-app.
    void serverLogout(tokenRef.current);
    tokenRef.current = '';
    setToken('');
    void clearToken();
    confirmedOnlineRef.current = null;
    intentRef.current = null;
    setOperational(OPERATIONAL_INITIAL);
    operationalRef.current = OPERATIONAL_INITIAL;
    setUnreadFromServer(null);
    setGpsEnabled(true);
    setCanAskAgain(null);
    queue.clear();
    setOptimisticStatus({});
    setSocketStatus('closed');
    setLastFix(null);
    setAuthed(false);
    setRiderId('');
    setProfileName(null);
    setProfilePhone(null);
    setProfileEmail(null);
    setProfileError(null);
    setNotificationPrefs(null);
    setOsNotificationPermission('undetermined');
    setOrders([]);
    setMyJobs([]);
    setOffers([]);
    setNotifications([]);
    setPayout(null);
    setHistory([]);
    chooseOrder(null);
    setStatus({ copy: null });
  }, [queue, chooseOrder]);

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
      intentRef.current = online;
      if (online) {
        // Readiness gate: online is a contract — permission + GPS + a fresh
        // fix must exist BEFORE the server is told, or dispatch ranks a ghost.
        dispatchOperational({ type: 'TOGGLE', online: true });
        setPendingAction('availability');
        try {
          const ready = await checkLocationReadiness();
          setGpsEnabled(ready.gpsEnabled);
          if (ready.permission === 'granted') setCanAskAgain(null);
          else setCanAskAgain(ready.canAskAgain);
          dispatchOperational({ type: 'READINESS', permission: ready.permission, gpsEnabled: ready.gpsEnabled });
          // Gate requires granted permission — undetermined is not enough.
          // Explicit "Enable location" is the request path; "Go online" never
          // pops a dialog mid-toggle (the rider would lose context).
          if (ready.permission !== 'granted' || !ready.gpsEnabled) {
            const code = ready.permission !== 'granted' ? 'LOCATION_PERMISSION' : 'GPS_DISABLED';
            setStatus({ code, copy: localizedErrorCopy(code, locale) });
            return;
          }
          // Acquire a fresh fix while the machine is watching it.
          setPinging(true);
          try {
            const pos = await getDevicePosition();
            const at = Date.now();
            pingRef.current = { pinging: false, lastPingAt: at, permission: 'granted' };
            setLastPingAt(at);
            setPermission('granted');
            if (!gpsEnabled) setGpsEnabled(true); // a real fix proves the switch is on
            setLastFix(pos);
            dispatchOperational({ type: 'FIX', ok: true, ageMs: 0 });
            await client.updateDispatchLocation(pos.lat, pos.lng);
          } catch (e) {
            dispatchOperational({ type: 'FIX', ok: false });
            const msg = errorMessage(e);
            if (/denied|permission/i.test(msg)) {
              pingRef.current = { ...pingRef.current, pinging: false, permission: 'denied' };
              setPermission('denied');
              dispatchOperational({ type: 'READINESS', permission: 'denied', gpsEnabled: true });
            }
            setStatus({ copy: localizedErrorCopy('NETWORK', locale), code: 'NETWORK' });
            return;
          } finally {
            setPinging(false);
          }

          // READY → server call; SERVER_OK confirms online.
          setAvailabilityState((cur) => setAvailability(cur, true));
          const rec = await client.setRiderAvailability(true);
          confirmedOnlineRef.current = rec.online;
          dispatchOperational({ type: 'SERVER_OK', online: rec.online });
          setAvailabilityState(confirmAvailability(rec.online));
          setStatus({ copy: null });
        } catch (e) {
          const copy = localizedErrorCopy(errorCode(e), locale);
          const last = confirmedOnlineRef.current ?? false;
          dispatchOperational({ type: 'SERVER_FAIL', online: true, message: copy.title });
          setAvailabilityState(rejectAvailability({ online: last, status: IDLE_SYNC }, copy.title));
          setStatus({ copy });
        } finally {
          setPendingAction(null);
        }
        return;
      }

      // Going offline: no readiness gate, but the server answer decides truth.
      dispatchOperational({ type: 'TOGGLE', online: false });
      setPendingAction('availability');
      setAvailabilityState((cur) => setAvailability(cur, false));
      try {
        const rec = await client.setRiderAvailability(false);
        confirmedOnlineRef.current = rec.online;
        dispatchOperational({ type: 'SERVER_OK', online: rec.online });
        setAvailabilityState(confirmAvailability(rec.online));
        setStatus({ copy: null });
      } catch (e) {
        const copy = localizedErrorCopy(errorCode(e), locale);
        const last = confirmedOnlineRef.current ?? true;
        dispatchOperational({ type: 'SERVER_FAIL', online: false, message: copy.title });
        setAvailabilityState(rejectAvailability({ online: last, status: IDLE_SYNC }, copy.title));
        setStatus({ copy });
      } finally {
        setPendingAction(null);
      }
    },
    [client, dispatchOperational],
  );

  const acceptOffer = useCallback(
    async (orderId: string) => {
      setPendingAction(`accept:${orderId}`);
      try {
        await client.acceptDispatchOffer(orderId);
        await reload();
        chooseOrder(orderId);
        setStatus({ copy: null });
      } catch (e) {
        const code = errorCode(e);
        if (code && OFFER_GONE_CODES.has(code)) {
          // Another rider won / expired — drop it locally, no scary banner.
          setOffers((prev) => prev.filter((o) => o.orderId !== orderId));
          setStatus({ copy: localizedErrorCopy(code, locale), code });
        } else {
          fail(e);
        }
      } finally {
        setPendingAction(null);
      }
    },
    [client, reload, chooseOrder],
  );

  const declineOffer = useCallback(
    async (orderId: string) => {
      setPendingAction(`decline:${orderId}`);
      try {
        await client.declineDispatchOffer(orderId);
        setOffers((prev) => prev.filter((o) => o.orderId !== orderId));
        await reload();
        setStatus({ copy: null });
      } catch (e) {
        const code = errorCode(e);
        if (code && OFFER_GONE_CODES.has(code)) {
          setOffers((prev) => prev.filter((o) => o.orderId !== orderId));
          setStatus({ copy: localizedErrorCopy(code, locale), code });
        } else {
          fail(e);
        }
      } finally {
        setPendingAction(null);
      }
    },
    [client, reload],
  );

  const transition = useCallback(
    async (orderId: string, to: string, opts?: { reason?: string; handoverCode?: string }) => {
      setPendingAction(`transition:${to}`);
      try {
        const updated = await client.transitionOrderStatus(orderId, to, opts);

        // The mutation response is authoritative. Reflect it immediately so a
        // subsequent GET failure cannot undo a server-confirmed pickup or keep
        // the rider on an ASSIGNED screen with an already-redeemed code.
        setOrders((prev) =>
          prev.map((order) =>
            String(order.id) === String(updated.id) ? { ...order, ...updated } : order,
          ),
        );
        setMyJobs((prev) =>
          prev.map((job) =>
            String(job.id) === String(updated.id) ? { ...job, status: updated.status } : job,
          ),
        );
        setOptimisticStatus((prev) => {
          if (!(String(updated.id) in prev)) return prev;
          const next = { ...prev };
          delete next[String(updated.id)];
          return next;
        });

        if (to === 'PICKED_UP') setArrivedPickup(false);
        if (to === 'DELIVERED' || to === 'RETURNED') {
          setArrivedCustomer(false);
          chooseOrder(null);
        }
        setStatus({ copy: null });

        // A read failure after a successful mutation is a refresh problem, not
        // a failed transition. Keep the confirmed server snapshot on screen.
        try {
          await reload();
        } catch (e) {
          fail(e);
        }
        return true;
      } catch (e) {
        const code = errorCode(e);
        // Pickup may require a short-lived, one-use code. Never queue it:
        // an offline replay would lose the code or redeem it after expiry.
        if (code === undefined || code === 'NETWORK') {
          if (requiresServerConfirm(to)) {
            const needsPickupNetwork = to === 'PICKED_UP';
            const statusCode = needsPickupNetwork ? 'PICKUP_NEEDS_NETWORK' : 'COMPLETION_NEEDS_NETWORK';
            setStatus({
              code: statusCode,
              copy: localizedErrorCopy(statusCode, locale),
            });
            if (needsPickupNetwork) {
              // The request may have reached the server before the response was
              // lost. Refresh server truth before the rider retries a one-use code.
              void reload().then(() => setStatus({ copy: null })).catch(() => undefined);
            }
>>>>>>> d4706bdb (fix(rider): localize all operational error banners)
            return false;
          }
          queue.enqueue({ orderId, to });
          setOptimisticStatus((prev) => ({ ...prev, [orderId]: to }));
          setStatus({ copy: null });
          return true;
        }
        fail(e);
        // Refresh after a rejected response because the server may have applied
        // the transition before a downstream side effect failed.
        void reload().catch(() => undefined);
        return false;
      } finally {
        setPendingAction(null);
      }
    },
    [client, queue, reload, chooseOrder, fail, locale],
  );

  const reportIssue = useCallback(
    async (orderId: string, reasonCode: string) => {
      // Reason code travels with the transition and lands on the order event
      // (PATCH /orders/:id/status { reason }) — ops can see WHY it failed.
      return transition(orderId, 'FAILED_DELIVERY', { reason: reasonCode });
    },
    [transition],
  );

  const requestOtp = useCallback(
    async (orderId: string): Promise<{ ok: boolean; devOtp?: string }> => {
      setPendingAction('proof:request');
      try {
        const res = await client.requestDeliveryOtp(orderId);
        setStatus({ copy: null });
        return res.devOtp ? { ok: true, devOtp: res.devOtp } : { ok: true };
      } catch (e) {
        fail(e);
        return { ok: false };
      } finally {
        setPendingAction(null);
      }
    },
    [client, fail],
  );

  const submitProof = useCallback(
    async (orderId: string, otp: string): Promise<boolean> => {
      setPendingAction('proof:submit');
      try {
        await client.submitDeliveryProof(orderId, { type: 'OTP', otp });
        await reload();
        setArrivedCustomer(false);
        chooseOrder(null);
        setStatus({ copy: null });
        return true;
      } catch (e) {
        fail(e);
        return false;
      } finally {
        setPendingAction(null);
      }
    },
    [client, reload, chooseOrder],
  );

  const uploadProofPhoto = useCallback(
    async (orderId: string, base64: string, contentType?: string): Promise<{ id: string; url: string } | null> => {
      setPendingAction('proof:upload');
      try {
        const res = await client.uploadDeliveryProofPhoto(orderId, base64, contentType);
        setStatus({ copy: null });
        return res;
      } catch (e) {
        fail(e);
        return null;
      } finally {
        setPendingAction(null);
      }
    },
    [client, fail],
  );

  const submitPhotoProof = useCallback(
    async (orderId: string, photoId: string): Promise<boolean> => {
      setPendingAction('proof:submit');
      try {
        await client.submitDeliveryProof(orderId, { type: 'PHOTO', photoId });
        await reload();
        setArrivedCustomer(false);
        chooseOrder(null);
        setStatus({ copy: null });
        return true;
      } catch (e) {
        fail(e);
        return false;
      } finally {
        setPendingAction(null);
      }
    },
    [client, reload, chooseOrder],
  );

  const collectCod = useCallback(
    async (orderId: string, amountPaisa?: number, method: 'CASH' | 'UPI' = 'CASH'): Promise<boolean> => {
      setPendingAction('cod:collect');
      let attempt: StoredCodAttempt | undefined;
      let requestSent = false;
      const setPendingAttempt = (value: StoredCodAttempt | null) => {
        if (value) {
          codAttemptRef.current[orderId] = value;
          setCodPendingAttempts((current) => ({
            ...current,
            [orderId]: { method: value.method, amountPaisa: value.amountPaisa },
          }));
        } else {
          delete codAttemptRef.current[orderId];
          setCodPendingAttempts((current) => {
            const next = { ...current };
            delete next[orderId];
            return next;
          });
        }
      };
      const clearPersistedAttempt = async () => {
        // If device storage cannot be cleared after a confirmed receipt, a
        // stale key is harmless: the next process will verify it via the API.
        await clearCodAttempt(orderId).catch(() => undefined);
        setPendingAttempt(null);
      };
      const errorCodeOf = (e: unknown): string | undefined => {
        if (errorCode(e)) return errorCode(e);
        return typeof e === 'object' && e !== null && 'code' in e
          ? String((e as { code: unknown }).code)
          : undefined;
      };
      const assertReceiptMatchesAttempt = (
        receipt: { amountPaisa: number; method: 'CASH' | 'UPI' | null },
        expected: StoredCodAttempt,
      ) => {
        if (
          receipt.amountPaisa !== expected.amountPaisa ||
          (receipt.method !== null && receipt.method !== expected.method)
        ) {
          throw Object.assign(
            new Error('The saved COD request does not match the server receipt. Do not collect again; contact operations.'),
            { code: 'COD_RECEIPT_MISMATCH' },
          );
        }
      };

      try {
        let pending = codAttemptRef.current[orderId];
        if (!pending) {
          const stored = await loadCodAttempts();
          pending = stored[orderId];
          if (pending) setPendingAttempt(pending);
        }

        if (pending) {
          attempt = pending;
          // Never silently change tender or amount while a prior request may
          // still be in flight or may have committed without its response.
          if (
            pending.method !== method ||
            (amountPaisa !== undefined && Math.round(amountPaisa) !== pending.amountPaisa)
          ) {
            setPendingAttempt(pending);
            setStatus({
              code: 'COD_METHOD_LOCKED',
              copy: {
                title: t('cod.pendingTitle'),
                safe: t('cod.pendingSafe'),
                next: t('cod.pendingNext', { method: pending.method, amount: (pending.amountPaisa / 100).toFixed(2) }),
              },
            });
            return false;
          }

          // A prior process may have committed the collection. This exact
          // lookup is authoritative; aggregate COD totals are not proof that
          // this specific idempotency key landed.
          try {
            const receipt = await client.getOrderCodCollectionAttempt(orderId, pending.idempotencyKey);
            assertReceiptMatchesAttempt(receipt, pending);
            const current = await client.getOrderCod(orderId);
            await clearPersistedAttempt();
            setCod(current);
            setStatus({ copy: null });
            return true;
          } catch (lookupError) {
            const lookupCode = errorCodeOf(lookupError);
            if (lookupCode !== 'NOT_FOUND') throw lookupError;
            // 404 proves this key is not recorded yet. Retry the same immutable
            // tuple; if an earlier POST is still completing, the unique key
            // serializes it on the server.
          }
        } else {
          const view = await client.getOrderCod(orderId);
          const amount = Math.min(
            Math.max(COD_MIN_PAISA, Math.round(amountPaisa ?? view.outstandingPaisa)),
            view.outstandingPaisa,
          );
          if (amount <= 0) {
            setCod(view);
            setStatus({ copy: null });
            return false;
          }
          attempt = {
            idempotencyKey: newCodIdempotencyKey(),
            amountPaisa: amount,
            method,
            createdAt: Date.now(),
          };
          // Durable write must succeed before the collection request is sent.
          // If SecureStore is unavailable, fail closed rather than send an
          // amount whose idempotency key cannot survive an OS kill.
          await saveCodAttempt(orderId, attempt);
          setPendingAttempt(attempt);
        }

        if (!attempt) throw new Error('COD attempt could not be prepared');
        requestSent = true;
        const updated = await client.collectOrderCod(orderId, attempt.amountPaisa, {
          idempotencyKey: attempt.idempotencyKey,
          method: attempt.method,
        });
        await clearPersistedAttempt();
        setCod(updated);
        setStatus({ copy: null });
        return true;
      } catch (e) {
        const code = errorCodeOf(e);
        if (requestSent && attempt && (code === undefined || code === 'NETWORK')) {
          // The POST response was ambiguous. Resolve only by the exact key.
          try {
            const receipt = await client.getOrderCodCollectionAttempt(orderId, attempt.idempotencyKey);
            assertReceiptMatchesAttempt(receipt, attempt);
            const after = await client.getOrderCod(orderId);
            await clearPersistedAttempt();
            setCod(after);
            setStatus({ copy: null });
            return true;
          } catch (lookupError) {
            // 404 or a mismatched/unavailable receipt must not release the key:
            // no new payment attempt is allowed until this one is resolved.
            setPendingAttempt(attempt);
            if (errorCodeOf(lookupError) === 'COD_RECEIPT_MISMATCH') {
              fail(lookupError);
              return false;
            }
          }
        } else if (
          attempt &&
          ['COD_OVERPAY', 'COD_ALREADY_PAID', 'COD_FAILED', 'NOT_COD', 'COD_ORDER_TERMINAL', 'VALIDATION_ERROR'].includes(code ?? '')
        ) {
          // These responses guarantee the transaction was rejected. Refresh
          // the aggregate and release the saved tuple for a corrected attempt.
          await clearPersistedAttempt();
          const refreshed = await client.getOrderCod(orderId).catch(() => null);
          if (refreshed) setCod(refreshed);
        } else if (attempt) {
          setPendingAttempt(attempt);
        }
        fail(e);
        return false;
      } finally {
        setPendingAction(null);
      }
    },
    [client, fail, t],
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
      if (!gpsEnabled) setGpsEnabled(true); // a real fix proves the switch is on
      setLastFix(pos);
      setStatus({ copy: null });
    } catch (e) {
      const msg = errorMessage(e);
      const denied = /denied|permission/i.test(msg);
      const eCode = typeof e === 'object' && e !== null && 'code' in e ? String((e as { code: unknown }).code) : undefined;
      pingRef.current = {
        ...pingRef.current,
        pinging: false,
        permission: denied ? 'denied' : pingRef.current.permission,
      };
      if (denied) {
        setPermission('denied');
        if (typeof (e as { canAskAgain?: unknown })?.canAskAgain === 'boolean') {
          setCanAskAgain((e as { canAskAgain: boolean }).canAskAgain);
        }
      }
      // GPS switch state feeds the Home chip ("GPS off") — only the real
      // switch can set it back to true (readiness probe on next online/retry).
      if (eCode === GPS_DISABLED_CODE) setGpsEnabled(false);
      // Dev telemetry: failure stage + code, no tokens (§4).
      logGps('fix_failed', { code: eCode ?? 'UNKNOWN', message: msg.slice(0, 120) });
      // Keep the typed code (GPS_DISABLED/GPS_TIMEOUT/LOCATION_PERMISSION)
      // so the banner shows the right copy — fail() drops it.
      if (eCode) fail({ code: eCode, message: msg });
      else fail({ message: msg });
    } finally {
      setPinging(false);
    }
  }, [client, fail]);

  const markArrived = useCallback((kind: 'pickup' | 'customer') => {
    if (kind === 'pickup') setArrivedPickup(true);
    else setArrivedCustomer(true);
  }, []);

  const selectOrder = chooseOrder;

  const markRead = useCallback(
    async (id: string) => {
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
      setUnreadFromServer((c) => (c != null ? Math.max(0, c - 1) : c));
      try {
        await client.markNotificationRead(id);
      } catch {
        // best effort — the local read state is cosmetic
      }
    },
    [client],
  );

  const markAllRead = useCallback(async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    setUnreadFromServer(0);
    try {
      await client.markAllNotificationsRead();
    } catch {
      // best effort — the local read state is cosmetic
    }
  }, [client]);

  const routeForNotification = useCallback((n: Notification): NotificationRoute => {
    const data = (n.data ?? {}) as Record<string, unknown>;
    return routeNotification({ type: n.type, data });
  }, []);

  /** Refresh OS notification permission status (expo-notifications). Fail-soft. */
  const refreshOsPermission = useCallback(async () => {
    try {
      const Notifications = await import('expo-notifications');
      const permission = normalizeNotificationPermission(await Notifications.getPermissionsAsync());
      setOsNotificationPermission(permission.status);
    } catch {
      // expo-notifications may be unavailable on some platforms; stay undetermined.
    }
  }, []);

  const updateNotificationPrefs = useCallback(
    async (prefs: {
      channels?: { push?: boolean; sms?: boolean; email?: boolean };
      quietStart?: string | null;
      quietEnd?: string | null;
    }): Promise<boolean> => {
      setPendingAction('notifications');
      try {
        const next = await client.updateNotificationPreferences(prefs);
        setNotificationPrefs(next);
        setStatus({ copy: null });
        return true;
      } catch (e) {
        fail(e);
        return false;
      } finally {
        setPendingAction(null);
      }
    },
    [client, fail],
  );

  const editProfile = useCallback(
    async (input: { name?: string | null; email?: string | null }): Promise<boolean> => {
      setPendingAction('profile:edit');
      try {
        const me = await client.updateMe(input);
        setProfileName(me.name ?? null);
        setProfilePhone(me.phone ?? null);
        setProfileEmail(me.email ?? null);
        setProfileError(null);
        setStatus({ copy: null });
        return true;
      } catch (e) {
        fail(e);
        return false;
      } finally {
        setPendingAction(null);
      }
    },
    [client, fail],
  );

  const refreshProfile = useCallback(async () => {
    try {
      const me = await client.me();
      setProfileName(me.name ?? null);
      setProfilePhone(me.phone ?? null);
      setProfileEmail(me.email ?? null);
      setProfileError(null);
    } catch (e) {
      setProfileError(errorMessage(e));
    }
  }, [client]);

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
        .then((next) => setOffers((prev) => mergeOffers(prev, next)))
        .catch(() => undefined);
    }, 15_000);
    return () => clearInterval(timer);
  }, [authed, availability.online, client]);

  // Availability heartbeat: the server KV expires after 300s, so a silent
  // client goes offline without knowing. Re-assert well inside that window.
  useEffect(() => {
    if (!authed || !availability.online) return;
    const beat = () => {
      void client
        .setRiderAvailability(true)
        .then((rec) => {
          confirmedOnlineRef.current = rec.online;
          dispatchOperational({ type: 'REASSERT_OK' });
        })
        .catch((e) => {
          dispatchOperational({ type: 'REASSERT_FAIL', message: errorMessage(e) });
        });
    };
    const timer = setInterval(beat, AVAILABILITY_REASSERT_MS);
    return () => clearInterval(timer);
  }, [authed, availability.online, client, dispatchOperational]);

  // Dispatch can only see a rider who reports in: ping while online — active
  // delivery at 15s, idle at 60s — and stop the moment availability ends.
  const activeDeliveryId = activeOrder?.id ?? null;
  useEffect(() => {
    if (!authed || !availability.online) return;
    const hasActiveDelivery = activeDeliveryId != null;
    const tick = () => {
      const s = pingRef.current;
      if (
        shouldPingLocation({
          online: true,
          hasActiveDelivery,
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
    const timer = setInterval(tick, hasActiveDelivery ? PING_INTERVAL_MS : 60_000);
    return () => clearInterval(timer);
  }, [authed, availability.online, activeDeliveryId, pingLocation]);

  // Background tracking: a rider with a live delivery stays locatable even
  // with the app in the background (native foreground service). Started only
  // for active deliveries and only with the "Allow all the time" permission.
  useEffect(() => {
    if (!authed) return;
    let cancelled = false;
    void (async () => {
      // The OS permission, not our "we have a fix" flag: indoors a fix times
      // out, and the rider must still be tracked through the delivery.
      const ready = await checkLocationReadiness();
      const bg = await getBackgroundPermission();
      if (cancelled) return;
      setBackgroundPermission(bg);
      const wanted = shouldTrackInBackground({
        online: availability.online,
        hasActiveDelivery: activeOrder != null,
        permission: ready.permission,
        backgroundPermission: bg,
      });
      logGps('background_gate', {
        online: availability.online,
        hasActiveDelivery: activeOrder != null,
        permission: ready.permission,
        backgroundPermission: bg,
        wanted,
      });
      // expo refuses to start a foreground service from the background
      // ("Foreground service cannot be started when the application is in the
      // background"). The AppState listener starts it on the next foreground.
      if (!wanted) {
        await stopBackgroundLocation();
        return;
      }
      if (AppState.currentState !== 'active') {
        logGps('background_start_deferred');
        return;
      }
      await startBackgroundLocation();
    })();
    return () => {
      cancelled = true;
    };
  }, [authed, availability.online, activeOrder?.id, backgroundPermission]);

  // Coming back from Settings (the rider picked "Allow all the time") must
  // start the service without another tap.
  useEffect(() => {
    if (!authed) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      void (async () => {
        const ready = await checkLocationReadiness();
        const bg = await getBackgroundPermission();
        setBackgroundPermission(bg);
        if (
          shouldTrackInBackground({
            online: availability.online,
            hasActiveDelivery: activeOrder != null,
            permission: ready.permission,
            backgroundPermission: bg,
          })
        ) {
          await startBackgroundLocation();
        }
      })();
    });
    return () => sub.remove();
  }, [authed, availability.online, activeOrder?.id]);

  /** Rider-triggered "keep location on in background" (active delivery). */
  const enableBackgroundTracking = useCallback(async (): Promise<boolean> => {
    try {
      let bg = await requestBackgroundPermission();
      if (bg !== 'granted') {
        // Android 11+ has no system dialog for "Allow all the time" — the
        // rider picks it in Settings; the AppState listener picks it up.
        await openLocationSettings();
        bg = await getBackgroundPermission();
      }
      setBackgroundPermission(bg);
      if (bg === 'granted') {
        await startBackgroundLocation();
        setStatus({ copy: null });
        return true;
      }
      setStatus({ code: 'LOCATION_PERMISSION', copy: localizedErrorCopy('LOCATION_PERMISSION', locale) });
      return false;
    } catch (e) {
      fail(e);
      return false;
    }
  }, [fail, locale]);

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
        if (id) chooseOrder(id);
      });
    }
    let sub: { remove: () => void } | null = null;
    void subscribeNotificationTaps((orderId) => chooseOrder(orderId)).then((s) => {
      sub = s;
    });
    return () => sub?.remove();
  }, [authed, client, chooseOrder]);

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

  // Server count is authoritative; local filter is the fallback while offline
  // or when the count endpoint is unavailable.
  const unreadCount = useMemo(
    () => unreadFromServer ?? notifications.filter((n) => !n.read).length,
    [unreadFromServer, notifications],
  );

  const refreshSupportCases = useCallback(async () => {
    try {
      const cases = await client.listSupportCases();
      setSupportCases(cases);
    } catch (e) {
      fail(e);
    }
  }, [client, fail]);

  const createSupportCase = useCallback(
    async (input: { subject: string; message: string; orderId?: string }): Promise<boolean> => {
      setPendingAction('support:create');
      try {
        await client.createSupportCase(input);
        await refreshSupportCases();
        setStatus({ copy: null });
        return true;
      } catch (e) {
        fail(e);
        return false;
      } finally {
        setPendingAction(null);
      }
    },
    [client, refreshSupportCases, fail],
  );

  const replySupportCase = useCallback(
    async (caseId: string, body: string): Promise<boolean> => {
      setPendingAction('support:reply');
      try {
        await client.replySupportCase(caseId, { body });
        await refreshSupportCases();
        setStatus({ copy: null });
        return true;
      } catch (e) {
        fail(e);
        return false;
      } finally {
        setPendingAction(null);
      }
    },
    [client, refreshSupportCases, fail],
  );

  return {
    token,
    authed,
    booting,
    riderId,
    refreshing,
    status,
    availability,
    operational,
    orders,
    myJobs,
    offers,
    notifications,
    payout,
    cod,
    codPendingAttempts,
    history,
    selectedOrderId,
    activeOrder,
    position,
    location: {
      lastPingAt,
      pinging,
      permission,
      deviceSupported: canUseDeviceLocation(),
      gpsEnabled,
      canAskAgain,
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
    uploadProofPhoto,
    submitPhotoProof,
    collectCod,
    failCod,
    pingLocation,
    backgroundPermission,
    enableBackgroundTracking,
    markArrived,
    selectOrder,
    markRead,
    markAllRead,
    routeForNotification,
    supportCases,
    createSupportCase,
    replySupportCase,
    refreshSupportCases,
    profileName,
    profilePhone,
    profileEmail,
    profileError,
    refreshProfile,
    editProfile,
    notificationPrefs,
    osNotificationPermission,
    refreshOsPermission,
    updateNotificationPrefs,
  };
}
