/**
 * Rider data + actions. Server is the source of truth: every mutation is
 * optimistic only where the UI must feel instant, and always reconciled (or
 * reverted) against the server answer.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError } from '@faltu/api-client';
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
  isActiveDelivery,
  isLocale,
  isWithinArrivalRadius,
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
import { AppState, Platform } from 'react-native';
import {
  canUseDeviceLocation,
  checkLocationReadiness,
  clearToken,
  createClient,
  devLogin,
  errorCode,
  errorMessage,
  GPS_DISABLED_CODE,
  getDevicePosition,
  logGps,
  loadLocalePref,
  loadRiderSession,
  loadVehicle,
  saveVehicle,
  type RiderVehicle,
  loadActiveOrder,
  loadCodAttempts,
  saveCodAttempt,
  clearCodAttempt,
  openLocationSettings,
  saveLocalePref,
  saveActiveOrder,
  saveToken,
  serverLogout,
  WS_BASE,
} from './api';
import { normalizeNotificationPermission } from './notificationPermissions';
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
  offersReadState: 'unknown' | 'confirmed' | 'unavailable';
  notifications: Notification[];
  payout: PayoutSummary | null;
  cod: CodView | null;
  /** Photo evidence controls are shown only when the server rollout flag is enabled. */
  photoProofEnabled: boolean;
  /** Whether an explicitly configured server-side masked-call provider is active. */
  maskedContactEnabled: boolean;
  /** Create/reuse a short-lived assigned-order masked number; returns null on failure. */
  startMaskedContact: (orderId: string) => Promise<string | null>;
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
  /** Omitted method recovers an existing exact receipt; never creates a new one. */
  collectCod(orderId: string, amountPaisa?: number, method?: 'CASH' | 'UPI'): Promise<boolean>;
  failCod(orderId: string): Promise<boolean>;
  vehicle?: RiderVehicle;
  setVehicle(value?: RiderVehicle): void;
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
  const supportActor = useRef<string | null>(null);
  const client = useMemo(() => createClient(() => tokenRef.current || null, () => supportActor.current), []);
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
  const [vehicle, setVehicleState] = useState<RiderVehicle>();
  const vehicleRef = useRef<RiderVehicle | undefined>(undefined);
  const [riderId, setRiderId] = useState('');
  supportActor.current = riderId || null;
  const setVehicle = useCallback((value?: RiderVehicle) => {
    if (!tokenRef.current || !riderId) return;
    vehicleRef.current = value;
    setVehicleState(value);
    void saveVehicle(riderId, value);
  }, [riderId]);
  const [authed, setAuthed] = useState(false);
  const [photoProofEnabled, setPhotoProofEnabled] = useState(false);
  const [maskedContactEnabled, setMaskedContactEnabled] = useState(false);
  const [booting, setBooting] = useState(false);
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
  const [offersReadState, setOffersReadState] = useState<RiderData['offersReadState']>('unknown');
  const offersReadStateRef = useRef<RiderData['offersReadState']>('unknown');
  const offerReadId = useRef(0);
  const offerAction = useRef<object | null>(null);
  const publishOfferReadState = useCallback((state: RiderData['offersReadState']) => {
    offersReadStateRef.current = state;
    setOffersReadState(state);
  }, []);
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
  const [unreadFromServer, setUnreadFromServer] = useState<number | null>(null);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [pendingSync, setPendingSync] = useState(0);
  const [socketStatus, setSocketStatus] = useState<SocketStatus>('closed');
  const [locale, setLocaleState] = useState<Locale>('en');
  const [supportCases, setSupportCases] = useState<SupportCase[]>([]);
  const supportEpoch = useRef(0);
  const supportReadId = useRef(0);
  const supportWritePending = useRef(false);
  const resetSupportScope = useCallback(() => {
    supportEpoch.current += 1;
    supportReadId.current += 1;
    supportWritePending.current = false;
    setSupportCases([]);
    setPendingAction((cur) => cur === 'support:create' || cur === 'support:reply' ? null : cur);
  }, []);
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
  const settingsEpoch = useRef(0);
  const profileReadId = useRef(0);
  const preferenceReadId = useRef(0);
  const settingsWritePending = useRef<'profile:edit' | 'notifications' | null>(null);
  const resetSettingsScope = useCallback(() => {
    settingsEpoch.current += 1;
    profileReadId.current += 1;
    preferenceReadId.current += 1;
    settingsWritePending.current = null;
    setProfileName(null);
    setProfilePhone(null);
    setProfileEmail(null);
    setProfileError(null);
    setNotificationPrefs(null);
    setPendingAction((cur) => cur === 'profile:edit' || cur === 'notifications' ? null : cur);
  }, []);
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

  // PHOTO controls stay hidden unless the backend explicitly enables the flag.
  // Lookup failure is fail-closed; OTP proof remains available.
  useEffect(() => {
    let stale = false;
    if (!authed) {
      setPhotoProofEnabled(false);
      return () => {
        stale = true;
      };
    }
    void client
      .getFlag('photo_delivery_proof')
      .then((flag) => {
        if (!stale) setPhotoProofEnabled(flag.enabled === true && flag.killSwitch !== true);
      })
      .catch(() => {
        if (!stale) setPhotoProofEnabled(false);
      });
    return () => {
      stale = true;
    };
  }, [authed, client]);

  // Masked calling stays hidden unless the backend has an explicitly configured provider.
  useEffect(() => {
    let stale = false;
    if (!authed) {
      setMaskedContactEnabled(false);
      return () => {
        stale = true;
      };
    }
    void client
      .getRiderContactCapability()
      .then((capability) => {
        if (!stale) setMaskedContactEnabled(capability.enabled === true);
      })
      .catch(() => {
        if (!stale) setMaskedContactEnabled(false);
      });
    return () => {
      stale = true;
    };
  }, [authed, client]);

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

  // Serialize collection, exact-key recovery and failure marking on-device.
  // Secure storage retains a pending receipt across process death.
  const codActionLock = useRef(false);

  // Keep the handler stable for existing async callbacks while always using
  // the currently selected rider locale when an error is surfaced.
  const failLocaleRef = useRef<Locale>(locale);
  failLocaleRef.current = locale;

  /** Every failure goes through here so the banner keeps its retry code. */
  const fail = useCallback((e: unknown) => {
    const code = typeof e === 'object' && e !== null && 'code' in e ? String((e as { code: unknown }).code) : errorCode(e);
    setStatus({ copy: errorCopy(code, undefined, failLocaleRef.current), code });
  }, []);

  const availabilityEpoch = useRef(0);
  const availabilityVersion = useRef(0);
  const availabilityTogglePending = useRef(false);
  const availabilityHeartbeatPending = useRef(false);
  const resetAvailabilityScope = useCallback(() => {
    availabilityEpoch.current += 1;
    availabilityVersion.current += 1;
    offerReadId.current += 1;
    offerAction.current = null;
    setOffers([]);
    publishOfferReadState('unknown');
    setPendingAction(cur => cur?.startsWith('accept:') || cur?.startsWith('decline:') ? null : cur);
    availabilityTogglePending.current = false;
    availabilityHeartbeatPending.current = false;
    confirmedOnlineRef.current = null;
    intentRef.current = null;
    setAvailabilityState({ online: false, status: IDLE_SYNC });
    setOperational(OPERATIONAL_INITIAL);
    operationalRef.current = OPERATIONAL_INITIAL;
    setPendingAction((cur) => cur === 'availability' ? null : cur);
  }, [publishOfferReadState]);

  // All offer reads share an identity. A successful bounded server page
  // replaces the previous page; failure retains rows but makes them unconfirmed.
  const readOffers = useCallback(async (session: string, allowed: () => boolean = () => true) => {
    if (!session || tokenRef.current !== session || offerAction.current || availabilityTogglePending.current || !allowed()) return;
    const epoch = availabilityEpoch.current;
    const request = ++offerReadId.current;
    const current = () => tokenRef.current === session && availabilityEpoch.current === epoch &&
      offerReadId.current === request && !offerAction.current && !availabilityTogglePending.current && allowed();
    try {
      const rows = await createClient(() => session).listMyDispatchOffers();
      if (current()) {
        setOffers(rows);
        publishOfferReadState('confirmed');
      }
    } catch {
      if (current()) publishOfferReadState('unavailable');
    }
  }, [publishOfferReadState]);

  const reloadRequestId = useRef(0);
  const reload = useCallback(async () => {
    const session = tokenRef.current;
    if (!session) return;
    const requestId = ++reloadRequestId.current;
    const profileRequest = settingsWritePending.current === 'profile:edit' ? null : ++profileReadId.current;
    const isCurrent = () => tokenRef.current === session && requestId === reloadRequestId.current;
    const [me, list, mine, , notifs] = await Promise.all([
      client.me(),
      client.listOrders(),
      client.listMyDispatchAssignments().catch(() => [] as DispatchQueueItem[]),
      readOffers(session, isCurrent),
      client.listNotifications({ limit: 30 }).catch(() => [] as Notification[]),
    ]);
    if (!isCurrent()) return;
    setRiderId(me.sub);
    if (profileRequest !== null && profileReadId.current === profileRequest) {
      setProfileName(me.name ?? null);
      setProfilePhone(me.phone ?? null);
      setProfileEmail(me.email ?? null);
      setProfileError(null);
    }
    setOrders(list);
    setMyJobs(mine);
    setNotifications(notifs);
    if (!isCurrent()) return;
    try {
      const result = await client.getMyEarnings();
      if (isCurrent()) setPayout(result);
    } catch {
      if (isCurrent()) setPayout(null);
    }
    if (!isCurrent()) return;
    try {
      const result = await client.listMyDispatchHistory({ limit: 20 });
      if (isCurrent()) setHistory(result);
    } catch {
      if (isCurrent()) setHistory([]);
    }
    if (!isCurrent()) return;
    if (settingsWritePending.current !== 'notifications') {
      const preferenceRequest = ++preferenceReadId.current;
      const preferenceCurrent = () => isCurrent() && preferenceReadId.current === preferenceRequest;
      try {
        const result = await client.getNotificationPreferences();
        if (preferenceCurrent()) setNotificationPrefs(result);
      } catch {
        if (preferenceCurrent()) setNotificationPrefs(null);
      }
    }
    if (!isCurrent()) return;
    if (!availabilityTogglePending.current && !availabilityHeartbeatPending.current) {
      const availabilityRequest = availabilityVersion.current;
      try {
        const a = await client.getRiderAvailability();
        if (!isCurrent()) return;
        if (availabilityVersion.current === availabilityRequest) {
          confirmedOnlineRef.current = a.online;
          intentRef.current = a.online ? intentRef.current ?? true : false;
          setAvailabilityState(confirmAvailability(a.online));
          dispatchOperational({ type: 'SERVER_OK', online: a.online });
        }
      } catch {
        // Availability store may be unwired in some environments — leave idle.
      }
    }
    // Server-side unread count is authoritative (list is capped at 30).
    if (!isCurrent()) return;
    try {
      const { unread } = await client.getNotificationUnreadCount();
      if (isCurrent()) setUnreadFromServer(unread);
    } catch {
      if (isCurrent()) setUnreadFromServer(null);
    }
  }, [client, dispatchOperational, readOffers]);

  // Boot: restore the persisted session (keychain on native, localStorage on web),
  // then validate it against the server before showing an authenticated screen.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [{ token: stored, riderId: storedRider }, savedLocale] = await Promise.all([loadRiderSession(), loadLocalePref()]);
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
        const storedVehicle = await loadVehicle(me.sub);
        if (cancelled || tokenRef.current !== stored) return;
        if (Platform.OS !== 'web' && storedRider !== me.sub) {
          // Migrate the native headless credential after the server identifies the rider.
          void saveToken(stored, me.sub);
        }
        vehicleRef.current = storedVehicle;
        setVehicleState(storedVehicle);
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
        const storedVehicle = await loadVehicle(me.sub);
        vehicleRef.current = storedVehicle;
        setVehicleState(storedVehicle);
        if (tokenRef.current !== next) resetSupportScope();
        if (tokenRef.current !== next) resetSettingsScope();
        if (tokenRef.current !== next) resetAvailabilityScope();
        tokenRef.current = next;
        setToken(next);
        void saveToken(next, me.sub);
        setRiderId(me.sub);
        setAuthed(true);
        await reload();
      } catch (e) {
        fail(e);
      } finally {
        setBooting(false);
      }
    },
    [reload, resetSupportScope, resetSettingsScope, resetAvailabilityScope],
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
    reloadRequestId.current += 1;
    resetSupportScope();
    resetSettingsScope();
    resetAvailabilityScope();
    vehicleRef.current = undefined;
    setVehicleState(undefined);
    setToken('');
    void clearToken();
    setUnreadFromServer(null);
    setGpsEnabled(true);
    setPinging(false);
    pingRef.current = { pinging: false, permission: 'undetermined', lastPingAt: null };
    setLastPingAt(null);
    setPermission('undetermined');
    setCanAskAgain(null);
    queue.clear();
    setOptimisticStatus({});
    setSocketStatus('closed');
    setLastFix(null);
    setAuthed(false);
    setRiderId('');
    setOsNotificationPermission('undetermined');
    setOrders([]);
    setMyJobs([]);
    setOffers([]);
    setNotifications([]);
    setPayout(null);
    setHistory([]);
    chooseOrder(null);
    setStatus({ copy: null });
  }, [queue, chooseOrder, resetSupportScope, resetSettingsScope, resetAvailabilityScope]);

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
      const session = tokenRef.current;
      if (!session || availabilityTogglePending.current) return;
      if (offerAction.current) return;
      offerReadId.current += 1;
      publishOfferReadState('unknown');
      const epoch = availabilityEpoch.current;
      const current = () => tokenRef.current === session && availabilityEpoch.current === epoch;
      availabilityTogglePending.current = true;
      availabilityVersion.current += 1;
      const sessionClient = createClient(() => session);
      const finish = () => {
        if (!current()) return;
        availabilityTogglePending.current = false;
        availabilityVersion.current += 1;
        setPendingAction((cur) => cur === 'availability' ? null : cur);
        void readOffers(session);
      };
      intentRef.current = online;
      if (online) {
        // Readiness gate: online is a contract — permission + GPS + a fresh
        // fix must exist BEFORE the server is told, or dispatch ranks a ghost.
        dispatchOperational({ type: 'TOGGLE', online: true });
        setPendingAction('availability');
        try {
          const ready = await checkLocationReadiness();
          if (!current()) return;
          setGpsEnabled(ready.gpsEnabled);
          if (ready.permission === 'granted') setCanAskAgain(null);
          else setCanAskAgain(ready.canAskAgain);
          dispatchOperational({ type: 'READINESS', permission: ready.permission, gpsEnabled: ready.gpsEnabled });
          // Gate requires granted permission — undetermined is not enough.
          // Explicit "Enable location" is the request path; "Go online" never
          // pops a dialog mid-toggle (the rider would lose context).
          if (ready.permission !== 'granted' || !ready.gpsEnabled) {
            const code = ready.permission !== 'granted' ? 'LOCATION_PERMISSION' : 'GPS_DISABLED';
            setStatus({ code, copy: errorCopy(code, undefined, failLocaleRef.current) });
            return;
          }
          // Acquire a fresh fix while the machine is watching it.
          setPinging(true);
          try {
            const pos = await getDevicePosition();
            if (!current()) return;
            const fixAgeMs = Date.now() - Date.parse(pos.capturedAt);
            // Server acceptance is the point at which the fix becomes live.
            await sessionClient.updateDispatchLocation(pos.lat, pos.lng, vehicleRef.current, {
              at: pos.capturedAt,
              accuracy: pos.accuracyM ?? undefined,
            });
            if (!current()) return;
            const at = Date.now();
            pingRef.current = { pinging: false, lastPingAt: at, permission: 'granted' };
            setLastPingAt(at);
            setPermission('granted');
            if (!gpsEnabled) setGpsEnabled(true); // a real fix proves the switch is on
            setLastFix(pos);
            dispatchOperational({ type: 'FIX', ok: true, ageMs: fixAgeMs });
          } catch (e) {
            if (!current()) return;
            dispatchOperational({ type: 'FIX', ok: false });
            const msg = errorMessage(e);
            if (/denied|permission/i.test(msg)) {
              pingRef.current = { ...pingRef.current, pinging: false, permission: 'denied' };
              setPermission('denied');
              dispatchOperational({ type: 'READINESS', permission: 'denied', gpsEnabled: true });
            }
            const code = errorCode(e) ?? 'NETWORK';
            setStatus({ code, copy: errorCopy(code, undefined, failLocaleRef.current) });
            return;
          } finally {
            if (current()) setPinging(false);
          }

          // READY → server call; SERVER_OK confirms online.
          if (!current()) return;
          setAvailabilityState((cur) => setAvailability(cur, true));
          const rec = await sessionClient.setRiderAvailability(true, { intent: 'explicit' });
          if (!current()) return;
          confirmedOnlineRef.current = rec.online;
          dispatchOperational({ type: 'SERVER_OK', online: rec.online });
          setAvailabilityState(confirmAvailability(rec.online));
          setStatus({ copy: null });
        } catch (e) {
          if (!current()) return;
          const copy = errorCopy(errorCode(e), undefined, failLocaleRef.current);
          const last = confirmedOnlineRef.current ?? false;
          dispatchOperational({ type: 'SERVER_FAIL', online: true, message: copy.title });
          setAvailabilityState(rejectAvailability({ online: last, status: IDLE_SYNC }, copy.title));
          setStatus({ copy });
        } finally {
          finish();
        }
        return;
      }

      // Going offline: no readiness gate, but the server answer decides truth.
      dispatchOperational({ type: 'TOGGLE', online: false });
      setPendingAction('availability');
      setAvailabilityState((cur) => setAvailability(cur, false));
      try {
        const rec = await sessionClient.setRiderAvailability(false);
        if (!current()) return;
        confirmedOnlineRef.current = rec.online;
        dispatchOperational({ type: 'SERVER_OK', online: rec.online });
        setAvailabilityState(confirmAvailability(rec.online));
        setStatus({ copy: null });
      } catch (e) {
        if (!current()) return;
        const copy = errorCopy(errorCode(e), undefined, failLocaleRef.current);
        const last = confirmedOnlineRef.current ?? true;
        dispatchOperational({ type: 'SERVER_FAIL', online: false, message: copy.title });
        setAvailabilityState(rejectAvailability({ online: last, status: IDLE_SYNC }, copy.title));
        setStatus({ copy });
      } finally {
        finish();
      }
    },
    [dispatchOperational, gpsEnabled, publishOfferReadState, readOffers],
  );

  const actOnOffer = useCallback(
    async (orderId: string, action: 'accept' | 'decline') => {
      const session = tokenRef.current;
      if (!session || offerAction.current || availabilityTogglePending.current || offersReadStateRef.current !== 'confirmed') return;
      const epoch = availabilityEpoch.current;
      const flight = {};
      offerAction.current = flight;
      offerReadId.current += 1;
      publishOfferReadState('unknown');
      const current = () => tokenRef.current === session && availabilityEpoch.current === epoch &&
        offerAction.current === flight;
      const sessionClient = createClient(() => session);
      const pending = `${action}:${orderId}`;
      setPendingAction(pending);
      try {
        if (action === 'accept') await sessionClient.acceptDispatchOffer(orderId);
        else await sessionClient.declineDispatchOffer(orderId);
        if (!current()) return;
        setOffers(prev => prev.filter(o => o.orderId !== orderId));
        await reload();
        if (!current()) return;
        if (action === 'accept') chooseOrder(orderId);
        setStatus({ copy: null });
      } catch (e) {
        if (!current()) return;
        const code = errorCode(e);
        if (code && OFFER_GONE_CODES.has(code)) {
          setOffers(prev => prev.filter(o => o.orderId !== orderId));
          setStatus({ copy: errorCopy(code, undefined, failLocaleRef.current) });
        } else {
          fail(e);
        }
      } finally {
        if (current()) {
          offerAction.current = null;
          setPendingAction(cur => cur === pending ? null : cur);
          // No automatic write replay, even after a lost acknowledgement.
          await readOffers(session);
        }
      }
    },
    [reload, chooseOrder, fail, publishOfferReadState, readOffers],
  );
  const acceptOffer = useCallback((orderId: string) => actOnOffer(orderId, 'accept'), [actOnOffer]);
  const declineOffer = useCallback((orderId: string) => actOnOffer(orderId, 'decline'), [actOnOffer]);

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
              copy: errorCopy(statusCode, undefined, locale),
            });
            if (needsPickupNetwork) {
              // The request may have reached the server before the response was
              // lost. Refresh server truth before the rider retries a one-use code.
              void reload().then(() => setStatus({ copy: null })).catch(() => undefined);
            }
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
    async (orderId: string, amountPaisa?: number, method?: 'CASH' | 'UPI'): Promise<boolean> => {
      const session = tokenRef.current;
      if (!session || !riderId || codActionLock.current) return false;
      codActionLock.current = true;
      setPendingAction('cod:collect');
      const sessionClient = createClient(() => session);
      try {
        const pending = (await loadCodAttempts())[orderId];
        if (!pending && method === 'UPI') {
          throw Object.assign(new Error('UPI collection is not yet authorized. Contact operations.'), { code: 'DELIVERY_UPI_UNAVAILABLE' });
        }
        if (tokenRef.current !== session) return false;
        if (pending && pending.actorId !== riderId) {
          throw Object.assign(new Error('Saved collection belongs to another or unknown rider. Contact operations.'), { code: 'COD_RECEIPT_MISMATCH' });
        }
        if (pending && method) {
          throw Object.assign(new Error('Recover the previous collection before recording another.'), { code: 'COD_ATTEMPT_PENDING' });
        }
        if (!pending && !method) {
          const view = await sessionClient.getOrderCod(orderId);
          if (tokenRef.current !== session) return false;
          setCod(view);
          setStatus({ copy: null });
          return true;
        }
        let attempt = pending;
        if (attempt) {
          // A changed aggregate balance is NOT evidence that our receipt landed.
          // Recover this exact immutable key, amount and tender first.
          try {
            const receipt = await sessionClient.getOrderCodCollectionAttempt(orderId, attempt.idempotencyKey);
            if (receipt.amountPaisa !== attempt.amountPaisa || receipt.method !== attempt.method) {
              throw Object.assign(new Error('Saved collection does not match the ledger. Contact operations.'), { code: 'COD_RECEIPT_MISMATCH' });
            }
            const view = await sessionClient.getOrderCod(orderId);
            if (tokenRef.current !== session) return false;
            await clearCodAttempt(orderId);
            if (tokenRef.current === session) { setCod(view); setStatus({ copy: null }); }
            return true;
          } catch (error) {
            if (!(error instanceof ApiError && error.status === 404)) throw error;
            // Only a missing exact receipt permits replay of the saved intent.
            // Never adjust the amount or switch to another tender on retry.
          }
        } else {
          const view = await sessionClient.getOrderCod(orderId);
          if (tokenRef.current !== session) return false;
          const amount = amountPaisa ?? view.outstandingPaisa;
          if (view.paymentMethod !== 'COD' || !Number.isSafeInteger(amount) ||
              amount < COD_MIN_PAISA || amount > view.outstandingPaisa ||
              (method !== 'CASH' && method !== 'UPI')) {
            throw Object.assign(new Error('Check the outstanding amount and collection method.'), { code: 'COD_COLLECTION_INVALID' });
          }
          attempt = { idempotencyKey: newCodIdempotencyKey(), amountPaisa: amount, method, actorId: riderId, createdAt: Date.now() };
          // If durable local storage fails, no collection POST is sent.
          await saveCodAttempt(orderId, attempt);
        }
        if (tokenRef.current !== session) return false;
        if (attempt.method === 'UPI') {
          throw Object.assign(new Error('Unresolved UPI transfer requires bank reconciliation. Do not collect again.'), { code: 'DELIVERY_UPI_UNAVAILABLE' });
        }
        const updated = await sessionClient.collectOrderCod(orderId, attempt.amountPaisa, {
          idempotencyKey: attempt.idempotencyKey,
          method: attempt.method,
        });
        if (tokenRef.current !== session) return false;
        await clearCodAttempt(orderId);
        if (tokenRef.current === session) { setCod(updated); setStatus({ copy: null }); }
        return true;
      } catch (error) {
        // Retain unresolved keys on ALL failures. Operations must reconcile
        // definitive conflicts; a timeout must never create a second receipt.
        if (tokenRef.current === session) fail(error);
        return false;
      } finally {
        codActionLock.current = false;
        if (tokenRef.current === session) setPendingAction(null);
      }
    },
    [fail, riderId],
  );

  const failCod = useCallback(
    async (orderId: string): Promise<boolean> => {
      const session = tokenRef.current;
      if (!session || codActionLock.current) return false;
      codActionLock.current = true;
      setPendingAction('cod:fail');
      try {
        if ((await loadCodAttempts())[orderId]) {
          throw Object.assign(new Error('Recover the previous collection before marking payment failed.'), { code: 'COD_ATTEMPT_PENDING' });
        }
        if (tokenRef.current !== session) return false;
        const view = await createClient(() => session).failOrderCod(orderId);
        if (tokenRef.current !== session) return false;
        setCod(view);
        setStatus({ copy: null });
        return true;
      } catch (error) {
        if (tokenRef.current === session) fail(error);
        return false;
      } finally {
        codActionLock.current = false;
        if (tokenRef.current === session) setPendingAction(null);
      }
    },
    [fail],
  );

  const pingLocation = useCallback(async (requestIfDenied = false) => {
    const session = tokenRef.current;
    if (!session || pingRef.current.pinging) return;
    pingRef.current = { ...pingRef.current, pinging: true };
    setPinging(true);
    try {
      const pos = await getDevicePosition({ requestIfDenied });
      if (tokenRef.current !== session) return;
      await createClient(() => session).updateDispatchLocation(pos.lat, pos.lng, vehicleRef.current, {
        at: pos.capturedAt,
        accuracy: pos.accuracyM ?? undefined,
      });
      if (tokenRef.current !== session) return;
      const at = Date.now();
      pingRef.current = { pinging: false, lastPingAt: at, permission: 'granted' };
      setLastPingAt(at);
      setPermission('granted');
      if (!gpsEnabled) setGpsEnabled(true); // a real fix proves the switch is on
      setLastFix(pos);
      setStatus({ copy: null });
    } catch (e) {
      if (tokenRef.current !== session) return;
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
      logGps('fix_failed', { code: eCode ?? 'UNKNOWN' });
      // Keep the typed code (GPS_DISABLED/GPS_TIMEOUT/LOCATION_PERMISSION)
      // so the banner shows the right copy — fail() drops it.
      if (eCode) fail({ code: eCode, message: msg });
      else fail({ message: msg });
    } finally {
      if (tokenRef.current === session) setPinging(false);
    }
  }, [fail]);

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
      const perm = await Notifications.getPermissionsAsync();
      setOsNotificationPermission(normalizeNotificationPermission(perm).status);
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
      const session = tokenRef.current;
      if (!session || settingsWritePending.current) return false;
      const epoch = settingsEpoch.current;
      const current = () => tokenRef.current === session && settingsEpoch.current === epoch;
      settingsWritePending.current = 'notifications';
      preferenceReadId.current += 1;
      setPendingAction('notifications');
      try {
        const next = await client.updateNotificationPreferences(prefs);
        if (!current()) return false;
        setNotificationPrefs(next);
        setStatus({ copy: null });
        return true;
      } catch (e) {
        if (current()) fail(e);
        return false;
      } finally {
        if (current()) {
          settingsWritePending.current = null;
          setPendingAction((cur) => cur === 'notifications' ? null : cur);
        }
      }
    },
    [client, fail],
  );

  const editProfile = useCallback(
    async (input: { name?: string | null; email?: string | null }): Promise<boolean> => {
      const session = tokenRef.current;
      if (!session || settingsWritePending.current) return false;
      const epoch = settingsEpoch.current;
      const current = () => tokenRef.current === session && settingsEpoch.current === epoch;
      settingsWritePending.current = 'profile:edit';
      profileReadId.current += 1;
      setPendingAction('profile:edit');
      try {
        const me = await client.updateMe(input);
        if (!current()) return false;
        setProfileName(me.name ?? null);
        setProfilePhone(me.phone ?? null);
        setProfileEmail(me.email ?? null);
        setProfileError(null);
        setStatus({ copy: null });
        return true;
      } catch (e) {
        if (current()) fail(e);
        return false;
      } finally {
        if (current()) {
          settingsWritePending.current = null;
          setPendingAction((cur) => cur === 'profile:edit' ? null : cur);
        }
      }
    },
    [client, fail],
  );

  const refreshProfile = useCallback(async () => {
    const session = tokenRef.current;
    if (!session || settingsWritePending.current === 'profile:edit') return;
    const epoch = settingsEpoch.current;
    const request = ++profileReadId.current;
    const current = () => tokenRef.current === session && settingsEpoch.current === epoch && profileReadId.current === request;
    try {
      const me = await client.me();
      if (!current()) return;
      setProfileName(me.name ?? null);
      setProfilePhone(me.phone ?? null);
      setProfileEmail(me.email ?? null);
      setProfileError(null);
    } catch {
      if (current()) setProfileError(translate(locale, 'profile.loadFailed'));
    }
  }, [client, locale]);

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

  // Reconciliation poll alongside the realtime channel. Do not overlap
  // requests or publish a response from an old account or stopped poll.
  useEffect(() => {
    if (!authed || !availability.online || !token) return;
    let stopped = false;
    let pending = false;
    const tick = async () => {
      if (stopped || pending || tokenRef.current !== token) return;
      pending = true;
      try {
        await readOffers(token, () => !stopped);
      } finally {
        pending = false;
      }
    };
    const timer = setInterval(() => void tick(), 15_000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [authed, availability.online, readOffers, token]);

  // Availability heartbeat: the server KV expires after 300s, so a silent
  // client goes offline without knowing. Re-assert well inside that window.
  useEffect(() => {
    if (!authed || !availability.online || !token) return;
    let stopped = false;
    const epoch = availabilityEpoch.current;
    const beat = () => {
      if (stopped || tokenRef.current !== token || availabilityEpoch.current !== epoch ||
          availabilityTogglePending.current || availabilityHeartbeatPending.current ||
          confirmedOnlineRef.current !== true) return;
      availabilityHeartbeatPending.current = true;
      const version = ++availabilityVersion.current;
      const current = () => !stopped && tokenRef.current === token &&
        availabilityEpoch.current === epoch && availabilityVersion.current === version;
      void createClient(() => token)
        .setRiderAvailability(true, { intent: 'heartbeat' })
        .then((rec) => {
          if (!current()) return;
          confirmedOnlineRef.current = rec.online;
          if (!rec.online) {
            // Server presence is gone (expired or ended elsewhere): stop
            // claiming online and let the rider toggle back on explicitly.
            setAvailabilityState(confirmAvailability(false));
            dispatchOperational({ type: 'SERVER_OK', online: false });
            return;
          }
          dispatchOperational({ type: 'REASSERT_OK' });
        })
        .catch((e) => {
          if (current()) dispatchOperational({ type: 'REASSERT_FAIL', message: errorMessage(e) });
        })
        .finally(() => {
          if (availabilityEpoch.current === epoch) availabilityHeartbeatPending.current = false;
        });
    };
    const timer = setInterval(beat, AVAILABILITY_REASSERT_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [authed, availability.online, token, dispatchOperational]);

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
      setStatus({ code: 'LOCATION_PERMISSION', copy: errorCopy('LOCATION_PERMISSION', undefined, failLocaleRef.current) });
      return false;
    } catch (e) {
      fail(e);
      return false;
    }
  }, [fail]);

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
    const session = tokenRef.current;
    if (!session) return;
    const epoch = supportEpoch.current;
    const request = ++supportReadId.current;
    const current = () => tokenRef.current === session && supportEpoch.current === epoch && supportReadId.current === request;
    try {
      const cases = await client.listSupportCases();
      if (current()) setSupportCases(cases);
    } catch (e) {
      if (current()) fail(e);
    }
  }, [client, fail]);

  const createSupportCase = useCallback(
    async (input: { subject: string; message: string; orderId?: string }): Promise<boolean> => {
      const session = tokenRef.current;
      if (!session || supportWritePending.current) return false;
      const epoch = supportEpoch.current;
      const current = () => tokenRef.current === session && supportEpoch.current === epoch;
      supportWritePending.current = true;
      setPendingAction('support:create');
      try {
        await client.createSupportCase(input);
        if (!current()) return false;
        setStatus({ copy: null });
        await refreshSupportCases();
        return current();
      } catch (e) {
        if (current()) fail(e);
        return false;
      } finally {
        if (current()) {
          supportWritePending.current = false;
          setPendingAction((cur) => cur === 'support:create' ? null : cur);
        }
      }
    },
    [client, refreshSupportCases, fail],
  );

  const replySupportCase = useCallback(
    async (caseId: string, body: string): Promise<boolean> => {
      const session = tokenRef.current;
      if (!session || supportWritePending.current) return false;
      const epoch = supportEpoch.current;
      const current = () => tokenRef.current === session && supportEpoch.current === epoch;
      supportWritePending.current = true;
      setPendingAction('support:reply');
      try {
        await client.replySupportCase(caseId, { body });
        if (!current()) return false;
        setStatus({ copy: null });
        await refreshSupportCases();
        return current();
      } catch (e) {
        if (current()) fail(e);
        return false;
      } finally {
        if (current()) {
          supportWritePending.current = false;
          setPendingAction((cur) => cur === 'support:reply' ? null : cur);
        }
      }
    },
    [client, refreshSupportCases, fail],
  );

  const startMaskedContact = useCallback(async (orderId: string): Promise<string | null> => {
    setPendingAction('contact:session');
    try {
      const session = await client.createRiderContactSession(orderId);
      setPendingAction(null);
      return session.maskedNumber;
    } catch {
      setPendingAction(null);
      return null;
    }
  }, [client]);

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
    offersReadState,
    notifications,
    payout,
    cod,
    photoProofEnabled,
  maskedContactEnabled,
  startMaskedContact,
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
    vehicle,
    setVehicle,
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
