/**
 * Faltu Dark Store — dark-store ops console.
 *
 * Home (action queue + SLA aging + today pulse) · Orders (accept / decline /
 * timeline / returns) · Stock (restock) · Catalog (read-only browse) · More
 * (Dispatch, Supply, Notifications, Earnings, Profile). Live via ws-gateway + 60s poll.
 *
 * Run: pnpm --filter @faltu/dark-store-mobile start
 * Token: JWT from `pnpm mint-token partner` (paste once — persisted).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Alert,
  AppState,
  FlatList,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  useColorScheme,
  View,
  Linking,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Feather } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { makeMockClient } from './src/mock/mockClient';
import { canIssuePickupHandover, isPickupHandoverDisplayCodeActive, pickupHandoverFlagEnabled } from './src/pickup-handover';
import {
  createApiClient,
  type AuthUser,
  type FaltuApiClient,
  type InventoryLevel,
  type Notification,
  type Order,
  type OrderTimeline,
  type Store,
  type StoreProduct,
  type DispatchQueueItem,
  type RiderLoad,
  type StoreReport,
} from '@faltu/api-client';
import { connectOpsSocket } from '@faltu/utils/ws';
import { statusTone, summarizeOrders, statusLabel, sortOrdersForOps, slaUrgency, stockRank, orderGlance } from '@faltu/utils/ops';
import { relativeTime } from '@faltu/utils/time';
import { createIdempotencyKeyStore, runIdempotentMutation } from '@faltu/utils/idempotency';
import { paisa } from '@faltu/utils/ui';
import { LoginOtpError, sendLoginOtp, verifyLoginOtp } from '@faltu/utils/login-otp';
import { t, LOCALES, type Locale } from './src/copy';
import { recordedReplacement } from './src/substitution-recovery';
import { canAcceptStoreOrder, showsOpsMutations, surfaceFor, tabsFor } from './src/role-surface';
import { matchesOrderFilter } from './src/order-filter';
import { confirmedAvailableForProduct, confirmedReservedForProduct, hasConfirmedInventoryShortage, summarizeInventoryStock } from './src/inventory-exception';
import { settleRead } from './src/read-state';
import {
  Btn,
  Card,
  Empty,
  Kpi,
  Pill,
  Press,
  SectionTitle,
  SkeletonList,
  ThemeProvider,
  Toast,
  useOpsTheme,
  type Tone,
} from './src/ui';

const API_BASE =
  (typeof process !== 'undefined' && process.env.EXPO_PUBLIC_API_URL) || 'http://localhost:3000';
const WS_URL =
  (typeof process !== 'undefined' && process.env.EXPO_PUBLIC_WS_URL) || 'ws://localhost:3001';

const TOKEN_KEY = 'faltu_partner_token';
// Seed partner (packages/db/prisma/seed-ids.ts). Dev login only — server 404s without AUTH_DEV_LOGIN=1.
const SEED_PARTNER_ID = '88888888-8888-4888-8888-888888888888';
const SEED_STORE_ID = '22222222-2222-4222-8222-222222222222';
const THEME_KEY = 'faltu_partner_theme';
const LOCALE_KEY = 'faltu_partner_locale';
const APP_NAME = 'Faltu Dark Store';
const LOW_STOCK_QTY = 5;
const PRODUCT_PAGE = 40;
const stockMutationAttempts = createIdempotencyKeyStore();
/** Store may decline/cancel only up to PACKED (pre-dispatch). */
const DECLINABLE_STATUSES = [
  'CREATED',
  'PENDING_PAYMENT',
  'PAYMENT_CONFIRMED',
  'STORE_ACCEPTED',
  'PICKING',
  'PACKED',
];

type Tab = 'dashboard' | 'orders' | 'inventory' | 'catalog' | 'statements' | 'more';
type OrderView = '' | 'action' | 'active' | 'ready' | 'history';
type ReadAvailability = 'unknown' | 'loading' | 'available' | 'unavailable';
type MutationReadScope = 'orders' | 'inventory' | 'store' | 'dispatch' | 'none';
type MoreView =
  | 'dispatch'
  | 'supply'
  | 'alerts'
  | 'profile'
  | 'statements'
  | 'edit-profile'
  | 'notif-prefs'
  | 'help'
  | 'devtools';
type ThemeMode = 'system' | 'light' | 'dark';

type SupplyOrder = Awaited<ReturnType<FaltuApiClient['listSupplyOrders']>>[number];
type Statement = Awaited<ReturnType<FaltuApiClient['listSupplierStatements']>>[number];

const TABS: { key: Tab; label: 'home' | 'orders' | 'stock' | 'catalog' | 'more'; icon: React.ComponentProps<typeof Feather>['name'] }[] = [
  { key: 'dashboard', label: 'home', icon: 'layout' },
  { key: 'orders', label: 'orders', icon: 'package' },
  { key: 'inventory', label: 'stock', icon: 'list' },
  { key: 'catalog', label: 'catalog', icon: 'shopping-bag' },
  { key: 'more', label: 'more', icon: 'grid' },
];

function short(id: string): string {
  return id.slice(0, 8);
}
function toneOf(status: string): Tone {
  const t = statusTone(status);
  return t === '' ? 'neutral' : t;
}
function friendlyError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/401|unauthor/i.test(msg)) return 'Session expired — sign in again';
  if (/403|forbidden/i.test(msg)) return 'Not permitted for this role/store';
  if (/404/.test(msg)) return 'Not available on this backend version';
  if (/STALE_ORDER_VERSION/.test(msg)) return 'Order was already updated by someone else — reloaded';
  return msg;
}

/** Re-render cadence for relative timestamps (display only). */
function useNow(intervalMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

export default function App() {
  const systemDark = useColorScheme() === 'dark';
  const [themeMode, setThemeMode] = useState<ThemeMode>('system');
  useEffect(() => {
    void AsyncStorage.getItem(THEME_KEY).then((v) => {
      if (v === 'dark' || v === 'light' || v === 'system') setThemeMode(v);
    });
  }, []);
  const dark = themeMode === 'system' ? systemDark : themeMode === 'dark';
  const setThemeModePersist = useCallback((mode: ThemeMode) => {
    setThemeMode(mode);
    void AsyncStorage.setItem(THEME_KEY, mode);
  }, []);
  return (
    <SafeAreaProvider>
      <ThemeProvider dark={dark}>
        <PartnerShell dark={dark} themeMode={themeMode} setThemeMode={setThemeModePersist} />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

function PartnerShell({ dark, themeMode, setThemeMode }: { dark: boolean; themeMode: ThemeMode; setThemeMode: (m: ThemeMode) => void }) {
  const theme = useOpsTheme();
  const { colors, space, radius, isDark } = theme;
  const insets = useSafeAreaInsets();
  // ponytail: native RNCSafeAreaView doesn't pad on this build — JS insets do.
  const safePad = { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right };

  const [token, setToken] = useState('');
  const [tokenDraft, setTokenDraft] = useState('');
  const [authPhone, setAuthPhone] = useState('');
  const [authCode, setAuthCode] = useState('');
  const [authPhase, setAuthPhase] = useState<'phone' | 'otp'>('phone');
  const [authBusy, setAuthBusy] = useState(false);
  const [booting, setBooting] = useState(true);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [live, setLive] = useState(false);
  const [toast, setToast] = useState<{ msg: string; tone: Tone }>({ msg: '', tone: 'neutral' });
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [me, setMe] = useState<AuthUser | null>(null);
  const [storeId, setStoreId] = useState('');
  const [myStores, setMyStores] = useState<{ id: string; name: string }[]>([]);
  const [store, setStore] = useState<Store | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [ordersCapped, setOrdersCapped] = useState(false);
  const [ordersNextCursor, setOrdersNextCursor] = useState<string | null>(null);
  const [ordersLoadingMore, setOrdersLoadingMore] = useState(false);
  const ordersLoadMoreInFlight = useRef(false);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [inventory, setInventory] = useState<InventoryLevel[]>([]);
  const [dispatchQueue, setDispatchQueue] = useState<DispatchQueueItem[]>([]);
  const [riderLoads, setRiderLoads] = useState<RiderLoad[]>([]);
  const [opsReadAvailability, setOpsReadAvailability] = useState<{ store: ReadAvailability; dispatchQueue: ReadAvailability; riderLoads: ReadAvailability }>({ store: 'unknown', dispatchQueue: 'unknown', riderLoads: 'unknown' });
  const [ordersReadAvailability, setOrdersReadAvailability] = useState<ReadAvailability>('unknown');
  const [inventoryReadAvailability, setInventoryReadAvailability] = useState<ReadAvailability>('unknown');
  const [inventoryReadError, setInventoryReadError] = useState('');
  const [inventoryLastSyncAt, setInventoryLastSyncAt] = useState<Date | null>(null);
  const [reportReadAvailability, setReportReadAvailability] = useState<ReadAvailability>('unknown');
  const [reportReadError, setReportReadError] = useState('');
  const [todayOpsSummary, setTodayOpsSummary] = useState<StoreReport['todayOps'] | null>(null);
  const [reportLastSyncAt, setReportLastSyncAt] = useState<Date | null>(null);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [supplyAvailable, setSupplyAvailable] = useState<boolean | null>(null);
  const [statementsAvailable, setStatementsAvailable] = useState<boolean | null>(null);
  const [supplyOrders, setSupplyOrders] = useState<SupplyOrder[]>([]);
  const [statements, setStatements] = useState<Statement[]>([]);

  const [tab, setTab] = useState<Tab>('dashboard');
  const [statusFilter, setStatusFilter] = useState('');
  const [orderView, setOrderView] = useState<OrderView>('');
  const [moreView, setMoreView] = useState<MoreView | null>(null);
  const [search, setSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'out'>('all');
  const [countMode, setCountMode] = useState(false);
  const [countDraft, setCountDraft] = useState<Record<string, string>>({});
  const [productQuery, setProductQuery] = useState('');
  const [catalogQuery, setCatalogQuery] = useState('');
  const [catalogCategory, setCatalogCategory] = useState('');
  const [catalogProducts, setCatalogProducts] = useState<StoreProduct[]>([]);
  const [catalogSelected, setCatalogSelected] = useState<StoreProduct | null>(null);
  const productSearchRequestId = useRef(0);
  const catalogSearchRequestId = useRef(0);
  const loadRequestId = useRef(0);
  const inventoryReadId = useRef(0);
  const liveScope = useRef(0);
  const scanRequestId = useRef(0);
  const [lastSyncAt, setLastSyncAt] = useState<Date | null>(null);
  const [scanBarcode, setScanBarcode] = useState('');
  const [scanResult, setScanResult] = useState('');
  const [scanHit, setScanHit] = useState<StoreProduct | null>(null);
  const [scanCount, setScanCount] = useState('');
  const [cameraOn, setCameraOn] = useState(false);
  const [camPermission, requestCamPermission] = useCameraPermissions();
  const lastScannedRef = useRef('');
  const [adjustTarget, setAdjustTarget] = useState<StoreProduct | null>(null);
  const [adjustMode, setAdjustMode] = useState<'add' | 'remove' | 'set'>('add');
  const [adjustQty, setAdjustQty] = useState('');
  const [locale, setLocale] = useState<Locale>('en');
  const [replacingId, setReplacingId] = useState('');
  const [candidates, setCandidates] = useState<{ productId: string; name?: string | null; pricePaisa: number; score: number }[]>([]);
  const [selected, setSelected] = useState<Order | null>(null);
  /** Short-lived store-issued pickup codes; memory only, never logged or persisted. */
  const [pickupHandoverCodes, setPickupHandoverCodes] = useState<Record<string, { code: string; expiresAt: string }>>({});
  const pickupCodeNeedsClock = Object.values(pickupHandoverCodes).some((value) =>
    isPickupHandoverDisplayCodeActive(value, Date.now()),
  );
  const now = useNow(pickupCodeNeedsClock ? 1_000 : 60_000);
  const [pickupHandoverEnabled, setPickupHandoverEnabled] = useState(false);
  const [timeline, setTimeline] = useState<OrderTimeline | null>(null);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [timelineError, setTimelineError] = useState('');
  const timelineRequestId = useRef(0);
  const detailScopeRef = useRef(0);
  const detailGeneration = detailScopeRef.current;
  const storeSwitchPendingRef = useRef<object | null>(null);
  const [switchingStore, setSwitchingStore] = useState('');
  const detailOrderRef = useRef('');
  const candidateRequestId = useRef(0);
  const [candidateVersion, setCandidateVersion] = useState(0);
  const [candidateLoading, setCandidateLoading] = useState(false);
  const [candidateError, setCandidateError] = useState(false);
  const candidateOwnerRef = useRef<{ request: number; detail: number; orderId: string; productId: string; ids: Set<string> } | null>(null);
  const substitutionPendingRef = useRef<object | null>(null);
  const [substitutionBusy, setSubstitutionBusy] = useState('');
  const clearCandidates = useCallback(() => {
    candidateRequestId.current += 1;
    candidateOwnerRef.current = null;
    setCandidateVersion(0);
    setCandidateLoading(false);
    setCandidateError(false);
    setReplacingId('');
    setCandidates([]);
  }, []);
  const closeOrderDetail = useCallback(() => {
    timelineRequestId.current += 1;
    detailOrderRef.current = '';
    setSelected(null);
    setTimeline(null);
    setTimelineLoading(false);
    setTimelineError('');
    clearCandidates();
  }, [clearCandidates]);
  const [picklist, setPicklist] = useState<any>(null);
  const [picklistLoading, setPicklistLoading] = useState(false);
  const [picklistError, setPicklistError] = useState('');
  const [picklistRetry, setPicklistRetry] = useState(0);
  const picklistRequestId = useRef(0);
  const [busy, setBusy] = useState('');
  const mutationPendingRef = useRef<object | null>(null);
  const [degraded, setDegraded] = useState(false);
  const [notifPrefs, setNotifPrefs] = useState<{ push: boolean; sms: boolean; email: boolean } | null>(null);
  const [notifSaving, setNotifSaving] = useState(false);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [notifLoading, setNotifLoading] = useState(false);
  const [notifError, setNotifError] = useState(false);
  const notifReadId = useRef(0);
  const profileRevision = useRef(0);
  const settingsWriteRef = useRef<{ kind: 'profile' | 'prefs' } | null>(null);
  const resetAccountSettings = useCallback(() => {
    notifReadId.current += 1;
    profileRevision.current += 1;
    settingsWriteRef.current = null;
    setNotifPrefs(null);
    setNotifLoading(false);
    setNotifError(false);
    setNotifSaving(false);
    setEditName('');
    setEditEmail('');
    setEditSaving(false);
    setMoreView(null);
  }, []);

  const say = useCallback((msg: string, tone: Tone = 'neutral') => {
    setToast({ msg, tone });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast({ msg: '', tone: 'neutral' }), 4200);
    // Custom Toast is a plain View — VoiceOver/TalkBack never announces it.
    if (msg) AccessibilityInfo.announceForAccessibility(msg);
  }, []);

  const clearSession = useCallback(() => {
    void SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => {});
    setToken('');
    setTokenDraft('');
    setMe(null);
    setLoading(false);
    setStoreId('');
    loadRequestId.current += 1;
    liveScope.current += 1;
    scanRequestId.current += 1;
    stockMutationAttempts.clear();
    setOrders([]);
    setOrdersCapped(false);
    setOrdersNextCursor(null);
    setOrdersLoadingMore(false);
    ordersLoadMoreInFlight.current = false;
    setProducts([]);
    setInventory([]);
    setOrdersReadAvailability('unknown');
    setInventoryReadAvailability('unknown');
    setInventoryReadError('');
    setInventoryLastSyncAt(null);
    setReportReadAvailability('unknown');
    setReportReadError('');
    setTodayOpsSummary(null);
    setReportLastSyncAt(null);
    setDispatchQueue([]);
    setRiderLoads([]);
    setOpsReadAvailability({ store: 'unknown', dispatchQueue: 'unknown', riderLoads: 'unknown' });
    setNotifications([]);
    setSupplyOrders([]);
    setStatements([]);
    detailScopeRef.current += 1;
    resetAccountSettings();
    storeSwitchPendingRef.current = null;
    setSwitchingStore('');
    mutationPendingRef.current = null;
    setBusy('');
    substitutionPendingRef.current = null;
    setSubstitutionBusy('');
    closeOrderDetail();
    setPickupHandoverCodes({});
    setPickupHandoverEnabled(false);
  }, [closeOrderDetail, resetAccountSettings]);

  // Mock dev mode: replace the real client behind one env flag. No mock in prod.
    const MOCK = __DEV__ && typeof process !== 'undefined' && process.env.EXPO_PUBLIC_USE_MOCK === 'true';
  const [mockScenario, setMockScenario] = useState<'normal' | 'quiet' | 'busy' | 'high-pressure' | 'no-orders-today' | 'offline' | 'error'>('normal');
  const api = useMemo(
    () => {
      if (MOCK) {
        return makeMockClient(mockScenario).client;
      }
      return createApiClient({
        baseUrl: API_BASE,
        getToken: () => token || null,
        onUnauthorized: () => {
          if (!token || detailGeneration !== detailScopeRef.current) return;
          clearSession();
          say('Session expired — sign in again', 'error');
        },
      });
    },
    [MOCK, mockScenario, token, clearSession, say, detailGeneration],
  );

  useEffect(() => {
    let stale = false;
    setPickupHandoverEnabled(false);
    setPickupHandoverCodes({});

    if (!token || MOCK || !canIssuePickupHandover(me?.role)) {
      return () => {
        stale = true;
      };
    }

    void api.getFlag('pickup_handover_verification')
      .then((flag) => {
        if (!stale) setPickupHandoverEnabled(pickupHandoverFlagEnabled(flag));
      })
      .catch(() => {
        // Fail closed when the rollout state cannot be confirmed.
        if (!stale) setPickupHandoverEnabled(false);
      });

    return () => {
      stale = true;
    };
  }, [api, token, MOCK, me?.role]);

  useEffect(() => {
    if (!MOCK || token) return;
    setToken('mock-token');
    setTokenDraft('mock-token');
  }, [MOCK, token]);

  /* ── Session persistence ─────────────────────────────────────────────── */

  useEffect(() => {
    if (!tabsFor(surfaceFor(me?.role)).includes(tab)) setTab('dashboard');
  }, [me?.role, tab]);

  useEffect(() => {
    void AsyncStorage.getItem(LOCALE_KEY).then((v) => {
      if (v === 'hi' || v === 'bho' || v === 'en') setLocale(v);
    });
  }, []);

  const setLocalePersist = useCallback((next: Locale) => {
    setLocale(next);
    void AsyncStorage.setItem(LOCALE_KEY, next);
  }, []);

  useEffect(() => {
    void (async () => {
      // Migrate legacy AsyncStorage token to SecureStore once.
      const legacy = await AsyncStorage.getItem(TOKEN_KEY).catch(() => null);
      if (legacy) {
        try {
          await SecureStore.setItemAsync(TOKEN_KEY, legacy);
          const verified = await SecureStore.getItemAsync(TOKEN_KEY);
          if (verified === legacy) await AsyncStorage.removeItem(TOKEN_KEY);
        } catch {
          // Secure storage failed — discard the insecure token.
          await AsyncStorage.removeItem(TOKEN_KEY).catch(() => {});
        }
      }
      const v = await SecureStore.getItemAsync(TOKEN_KEY).catch(() => null);
      if (v) {
        setToken(v);
        setTokenDraft(v);
      }
      setBooting(false);
    })();
  }, []);

  const signIn = useCallback(async (raw: string) => {
    const t = raw.trim();
    if (!t) {
      say('Paste a partner JWT first', 'warning');
      return;
    }
    if (t !== token) {
      liveScope.current += 1;
      loadRequestId.current += 1;
      detailScopeRef.current += 1;
      resetAccountSettings();
      setMe(null);
      storeSwitchPendingRef.current = null;
      setSwitchingStore('');
      mutationPendingRef.current = null;
      setBusy('');
      substitutionPendingRef.current = null;
      setSubstitutionBusy('');
      closeOrderDetail();
    }
    setToken(t);
    setTokenDraft(t);
    await SecureStore.setItemAsync(TOKEN_KEY, t);
  }, [say, token, closeOrderDetail, resetAccountSettings]);

  const devSignIn = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/auth/dev-login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userId: SEED_PARTNER_ID, role: 'partner', storeId: SEED_STORE_ID }),
      });
      const body = (await res.json().catch(() => null)) as { token?: string; error?: { message?: string } } | null;
      if (!res.ok || !body?.token) {
        say(body?.error?.message ?? `Dev login failed (${res.status})`, 'warning');
        return;
      }
      await signIn(body.token);
    } catch (e) {
      say(e instanceof Error ? e.message : 'Dev login failed', 'warning');
    }
  }, [say, signIn]);

  const signOut = useCallback(async () => {
    clearSession();
    say('Signed out');
  }, [clearSession, say]);

  /* ── Data loading ────────────────────────────────────────────────────── */

  const load = useCallback(
    async (opts: { quiet?: boolean; api?: FaltuApiClient; scopeGeneration?: number } = {}) => {
      const generation = opts.scopeGeneration ?? detailGeneration;
      if (generation !== detailScopeRef.current || (storeSwitchPendingRef.current && !opts.api)) return;
      const activeApi = opts.api ?? api;
      const requestId = ++loadRequestId.current;
      const profileRead = profileRevision.current;
      const profileWriteInProgress = settingsWriteRef.current?.kind === 'profile';
      const inventoryRequest = ++inventoryReadId.current;
      const currentInventory = () => requestId === loadRequestId.current && inventoryRequest === inventoryReadId.current;
      if (!opts.quiet) setLoading(true);
      setOrdersReadAvailability('loading');
      setOrdersLoadingMore(false);
      ordersLoadMoreInFlight.current = false;
      setInventoryReadAvailability('loading');
      setInventoryReadError('');
      setReportReadAvailability('loading');
      setReportReadError('');
      try {
        const u = await activeApi.me();
        if (requestId !== loadRequestId.current) return;
        if (!profileWriteInProgress && profileRevision.current === profileRead) {
          setMe(u);
        } else {
          // Keep confirmed profile edits while accepting the fresh role/store snapshot.
          setMe((prev) => prev?.sub === u.sub ? { ...u, name: prev.name, email: prev.email } : u);
        }
        setDegraded(false);
        const sid = (u.storeId as string | undefined) || '';
        setStoreId(sid);
        try {
          const mine = await activeApi.listMyStores();
          if (requestId === loadRequestId.current) setMyStores(mine.stores);
        } catch {
          if (requestId === loadRequestId.current) setMyStores([]);
        }
        if (requestId !== loadRequestId.current) return;
        if (!sid) {
          setProducts([]);
          setInventory([]);
          setOrdersReadAvailability('unavailable');
          setInventoryReadAvailability('unavailable');
          setInventoryReadError('This session has no store claim. Select a store-scoped session.');
          setInventoryLastSyncAt(null);
          setReportReadAvailability('unavailable');
          setReportReadError('This session has no store claim.');
          setTodayOpsSummary(null);
          setReportLastSyncAt(null);
          setOrdersCapped(false);
          setOrdersNextCursor(null);
          setOpsReadAvailability({ store: 'unavailable', dispatchQueue: 'unavailable', riderLoads: 'unavailable' });
          setDegraded(false);
          say('Token has no storeId — mint a store-scoped partner token', 'warning');
          return;
        }
        const [ordersResult, inventoryResult, reportResult, qResult, loadsResult, storeResult] = await Promise.all([
          settleRead(() => activeApi.listStoreOrderPage({ limit: 200 })),
          settleRead(() => activeApi.listStoreInventory(sid)),
          settleRead(() => activeApi.getStoreReport(sid, 7)),
          activeApi.listDispatchQueue()
            .then((data) => ({ data, status: 'available' as const }))
            .catch(() => ({ data: [] as DispatchQueueItem[], status: 'unavailable' as const })),
          activeApi.listDispatchLoads()
            .then((data) => ({ data, status: 'available' as const }))
            .catch(() => ({ data: [] as RiderLoad[], status: 'unavailable' as const })),
          activeApi.getStore(sid)
            .then((data) => ({ data, status: 'available' as const }))
            .catch(() => ({ data: null, status: 'unavailable' as const })),
        ]);
        if (requestId !== loadRequestId.current) return;

        if (ordersResult.status === 'available') {
          const nextPage = ordersResult.data;
          const nextOrders = nextPage.items;
          setOrders(nextOrders);
          setOrdersCapped(nextPage.hasMore);
          setOrdersNextCursor(nextPage.nextCursor);
          setOrdersReadAvailability('available');
          const assignedIds = new Set(nextOrders.filter((order) => String(order.status) === 'ASSIGNED').map((order) => String(order.id)));
          setPickupHandoverCodes((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => assignedIds.has(id))));
          setLastSyncAt(new Date());
        } else {
          setOrdersReadAvailability('unavailable');
          say(`Orders unavailable — ${friendlyError(ordersResult.error)}`, 'warning');
        }

        if (currentInventory()) {
          if (inventoryResult.status === 'available') {
            setInventory(inventoryResult.data);
            setInventoryReadAvailability('available');
            setInventoryReadError('');
            setInventoryLastSyncAt(new Date());
          } else {
            setInventoryReadAvailability('unavailable');
            setInventoryReadError(friendlyError(inventoryResult.error));
          }
        }

        if (reportResult.status === 'available' && reportResult.data.todayOps) {
          setTodayOpsSummary(reportResult.data.todayOps);
          setReportReadAvailability('available');
          setReportReadError('');
          setReportLastSyncAt(new Date());
        } else {
          setTodayOpsSummary(null);
          setReportReadAvailability('unavailable');
          setReportReadError(reportResult.status === 'unavailable'
            ? friendlyError(reportResult.error)
            : 'The server did not return a daily operations summary');
        }

        setDispatchQueue(qResult.data);
        setRiderLoads(loadsResult.data);
        setStore(storeResult.data);
        setOpsReadAvailability({
          store: storeResult.status,
          dispatchQueue: qResult.status,
          riderLoads: loadsResult.status,
        });
        setDegraded(false);
        try {
          const nextSupplyOrders = await activeApi.listSupplyOrders();
          if (requestId !== loadRequestId.current) return;
          setSupplyOrders(nextSupplyOrders);
          setSupplyAvailable(true);
        } catch {
          if (requestId !== loadRequestId.current) return;
          setSupplyAvailable(false);
          setSupplyOrders([]);
        }
        try {
          const nextStatements = await activeApi.listSupplierStatements();
          if (requestId !== loadRequestId.current) return;
          setStatements(nextStatements);
          setStatementsAvailable(true);
        } catch {
          if (requestId !== loadRequestId.current) return;
          setStatementsAvailable(false);
          setStatements([]);
        }
        try {
          const nextNotifications = await activeApi.listNotifications({ limit: 40 });
          if (requestId !== loadRequestId.current) return;
          setNotifications(nextNotifications);
        } catch {
          if (requestId !== loadRequestId.current) return;
          /* alerts are best-effort */
        }
      } catch (e) {
        if (requestId === loadRequestId.current) {
          setDegraded(true);
          setOrdersReadAvailability('unavailable');
          if (currentInventory()) {
            setInventoryReadAvailability('unavailable');
            setInventoryReadError(friendlyError(e));
          }
          setReportReadAvailability('unavailable');
          setReportReadError(friendlyError(e));
          setTodayOpsSummary(null);
          say(friendlyError(e), 'error');
        }
      } finally {
        if (requestId === loadRequestId.current) setLoading(false);
      }
    },
    [api, say, detailGeneration],
  );

  const loadMoreOrders = useCallback(async () => {
    const cursor = ordersNextCursor;
    const generation = loadRequestId.current;
    if (
      ordersLoadMoreInFlight.current ||
      !ordersCapped ||
      !cursor ||
      ordersReadAvailability !== 'available' ||
      degraded
    ) return;

    ordersLoadMoreInFlight.current = true;
    setOrdersLoadingMore(true);
    try {
      const page = await api.listStoreOrderPage({ limit: 200, cursor });
      if (generation !== loadRequestId.current) return;
      setOrders((current) => {
        const seen = new Set(current.map((order) => String(order.id)));
        return [...current, ...page.items.filter((order) => !seen.has(String(order.id)))];
      });
      setOrdersNextCursor(page.nextCursor);
      setOrdersCapped(page.hasMore);
      setLastSyncAt(new Date());
    } catch (error) {
      if (generation === loadRequestId.current) {
        say(`Couldn't load older orders — ${friendlyError(error)}`, 'warning');
      }
    } finally {
      if (generation === loadRequestId.current) {
        ordersLoadMoreInFlight.current = false;
        setOrdersLoadingMore(false);
      }
    }
  }, [api, ordersNextCursor, ordersCapped, ordersReadAvailability, degraded, say]);

  const switchToStore = useCallback(
    async (sid: string) => {
      if (!sid || sid === storeId || detailGeneration !== detailScopeRef.current || storeSwitchPendingRef.current) return;
      if (mutationPendingRef.current || substitutionPendingRef.current || settingsWriteRef.current) {
        say('Another operation is in progress — retry when it finishes', 'warning');
        return;
      }
      const flight = {};
      storeSwitchPendingRef.current = flight;
      let generation = detailGeneration;
      const current = () => generation === detailScopeRef.current && storeSwitchPendingRef.current === flight;
      setSwitchingStore(sid);
      try {
        const r = await api.switchStore(sid);
        if (!current()) return;
        // Only invalidate the old snapshot after the server confirms the switch.
        // This prevents a failed switch request from leaving the old screen stuck
        // in a permanent loading state.
        loadRequestId.current += 1;
        scanRequestId.current += 1;
        productSearchRequestId.current += 1;
        catalogSearchRequestId.current += 1;
        setLoading(true);
        setDegraded(true);
        setStoreId('');
        setStore(null);
        setOrders([]);
        setOrdersCapped(false);
        setOrdersNextCursor(null);
        setOrdersLoadingMore(false);
        ordersLoadMoreInFlight.current = false;
        setProducts([]);
        setInventory([]);
        setOrdersReadAvailability('unknown');
        setInventoryReadAvailability('unknown');
        setInventoryReadError('');
        setInventoryLastSyncAt(null);
        setReportReadAvailability('unknown');
        setReportReadError('');
        setTodayOpsSummary(null);
        setReportLastSyncAt(null);
        setDispatchQueue([]);
        setRiderLoads([]);
        setOpsReadAvailability({ store: 'unknown', dispatchQueue: 'unknown', riderLoads: 'unknown' });
        setNotifications([]);
        setSupplyOrders([]);
        setStatements([]);
        setSupplyAvailable(null);
        setStatementsAvailable(null);
        generation = ++detailScopeRef.current;
        resetAccountSettings();
        setMe(null);
        liveScope.current += 1;
        mutationPendingRef.current = null;
        setBusy('');
        substitutionPendingRef.current = null;
        setSubstitutionBusy('');
        closeOrderDetail();
        setPicklist(null);
        setPicklistLoading(false);
        setPicklistError('');
        setLastSyncAt(null);
        setPickupHandoverCodes({});
        setCountDraft({});
        setCountMode(false);
        setAdjustTarget(null);
        setAdjustQty('');
        setScanBarcode('');
        setScanResult('');
        setScanHit(null);
        setScanCount('');
        setCameraOn(false);
        setProductQuery('');
        setStockFilter('all');
        setCatalogProducts([]);
        setCatalogSelected(null);
        setCatalogQuery('');
        setCatalogCategory('');
        setStatusFilter('');
        setOrderView('');
        setSearch('');
        // Bearer clients get the same token back; cookie clients keep their
        // HttpOnly cookie. The active store scope is always re-read from /me.
        let nextApi = api;
        if (r.token) {
          const nextToken = r.token;
          setToken(nextToken);
          setTokenDraft(nextToken);
          // The current callback still closes over the previous token. Hydrate the
          // new outlet with a client bound to the server-issued token immediately;
          // do not wait for React to render a new api/load closure.
          nextApi = createApiClient({
            baseUrl: API_BASE,
            getToken: () => nextToken,
            onUnauthorized: () => {
              if (generation !== detailScopeRef.current) return;
              clearSession();
              say('Session expired — sign in again', 'error');
            },
          });
          await SecureStore.setItemAsync(TOKEN_KEY, nextToken).catch(() => {
            if (current()) say('Store changed, but the session could not be saved securely on this device', 'warning');
          });
        }
        if (!current()) return;
        await load({ quiet: true, api: nextApi, scopeGeneration: generation });
        if (current()) say(`Switched to ${r.storeName}`, 'success');
      } catch (e) {
        if (current()) say(friendlyError(e), 'error');
      } finally {
        if (storeSwitchPendingRef.current === flight) {
          storeSwitchPendingRef.current = null;
          setSwitchingStore('');
        }
      }
    },
    [api, load, say, clearSession, storeId, detailGeneration, closeOrderDetail, resetAccountSettings],
  );

  useEffect(() => {
    const requestId = ++productSearchRequestId.current;
    if (!storeId) {
      setProducts([]);
      return () => {
        if (productSearchRequestId.current === requestId) productSearchRequestId.current += 1;
      };
    }
    const q = productQuery.trim();
    const handle = setTimeout(() => {
      void api
        .listStoreProducts(storeId, { q: q || undefined, limit: PRODUCT_PAGE })
        .then((result) => {
          if (productSearchRequestId.current === requestId) setProducts(result);
        })
        .catch((e) => {
          if (productSearchRequestId.current === requestId) say(friendlyError(e), 'error');
        });
    }, q ? 300 : 0);
    return () => {
      clearTimeout(handle);
      if (productSearchRequestId.current === requestId) productSearchRequestId.current += 1;
    };
  }, [api, storeId, productQuery, say]);

  useEffect(() => {
    const requestId = ++catalogSearchRequestId.current;
    if (!storeId) {
      setCatalogProducts([]);
      return () => {
        if (catalogSearchRequestId.current === requestId) catalogSearchRequestId.current += 1;
      };
    }
    const q = catalogQuery.trim();
    const handle = setTimeout(() => {
      void api
        .listStoreProducts(storeId, { q: q || undefined, limit: PRODUCT_PAGE })
        .then((result) => {
          if (catalogSearchRequestId.current === requestId) setCatalogProducts(result);
        })
        .catch((e) => {
          if (catalogSearchRequestId.current === requestId) say(friendlyError(e), 'error');
        });
    }, q ? 300 : 0);
    return () => {
      clearTimeout(handle);
      if (catalogSearchRequestId.current === requestId) catalogSearchRequestId.current += 1;
    };
  }, [api, storeId, catalogQuery, say]);

  useEffect(() => {
    const orderId = selected ? String(selected.id) : '';
    const requestId = ++picklistRequestId.current;
    if (!orderId) {
      setPicklist(null);
      setPicklistError('');
      setPicklistLoading(false);
      return () => {
        if (picklistRequestId.current === requestId) picklistRequestId.current += 1;
      };
    }
    setPicklist(null);
    setPicklistError('');
    setPicklistLoading(true);
    void api
      .getOrderPicklist(orderId)
      .then((result) => {
        if (picklistRequestId.current === requestId) setPicklist(result);
      })
      .catch((e) => {
        if (picklistRequestId.current === requestId) {
          setPicklistError(friendlyError(e));
          setPicklist(null);
        }
      })
      .finally(() => {
        if (picklistRequestId.current === requestId) setPicklistLoading(false);
      });
    return () => {
      if (picklistRequestId.current === requestId) picklistRequestId.current += 1;
    };
  }, [selected?.id, api, picklistRetry]);

  useEffect(() => {
    if (!booting && token) void load();
  }, [booting, token, load]);

  const liveRef = useRef(false);
  const ordersRef = useRef<Order[]>([]);
  useEffect(() => {
    ordersRef.current = orders;
  }, [orders]);

  /* ── Live updates: ws-gateway + reconciliation poll + foreground wake ── */

  const liveGeneration = liveScope.current;
  useEffect(() => {
    if (!token) return;
    if (MOCK) { setLive(true); return; } // ponytail: mock has no ws-gateway; pretend connected
    const scope = liveGeneration;
    let stopped = false;
    let inFlight = false;
    let queued = false;
    const isCurrent = () => !stopped && scope === liveScope.current;
    // One background refresh at a time, with one trailing refresh when
    // events arrive during the read. Explicit operator refreshes stay direct.
    const refreshLive = async () => {
      if (!isCurrent()) return;
      if (inFlight) { queued = true; return; }
      inFlight = true;
      try {
        await load({ quiet: true });
      } finally {
        inFlight = false;
        if (queued && isCurrent()) {
          queued = false;
          void refreshLive();
        }
      }
    };
    const sock = connectOpsSocket({
      url: WS_URL,
      getToken: () => isCurrent() ? token : null,
      onEvent: (event, data) => {
        if (!isCurrent()) return;
        const d = (data ?? {}) as { orderId?: string; to?: string };
        // Announce genuinely-new orders only (id unknown or not yet paid).
        if (event === 'order.status' && d.to === 'PAYMENT_CONFIRMED') {
          const known = ordersRef.current.find((o) => String(o.id) === String(d.orderId));
          if (!known || String(known.status) !== 'PAYMENT_CONFIRMED') {
            AccessibilityInfo.announceForAccessibility('New order received');
          }
        }
        void refreshLive();
      },
      onStatus: (s) => {
        if (!isCurrent()) return;
        const open = s === 'open';
        if (open && !liveRef.current) AccessibilityInfo.announceForAccessibility('Live updates connected');
        liveRef.current = open;
        setLive(open);
      },
    });
    const poll = setInterval(() => void refreshLive(), 60_000);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void refreshLive();
    });
    return () => {
      stopped = true;
      queued = false;
      sock.close();
      clearInterval(poll);
      sub.remove();
      liveRef.current = false;
      setLive(false);
    };
  }, [MOCK, token, load, liveGeneration]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void load({ quiet: true }).finally(() => setRefreshing(false));
  }, [load]);

  /* ── Actions ─────────────────────────────────────────────────────────── */

  const run = useCallback(
    async (key: string, fn: (current: () => boolean) => Promise<string>, scope: MutationReadScope = 'orders') => {
      if (detailGeneration !== detailScopeRef.current) return;
      if (storeSwitchPendingRef.current || mutationPendingRef.current || substitutionPendingRef.current) {
        say('Another operation is in progress — retry when it finishes', 'warning');
        return;
      }
      if (degraded) {
        say('Session data is unavailable — refresh or sign in again before changing operations', 'warning');
        return;
      }
      const requiredRead: ReadAvailability | null =
        scope === 'orders' ? ordersReadAvailability
        : scope === 'inventory' ? inventoryReadAvailability
        : scope === 'store' ? opsReadAvailability.store
        : scope === 'dispatch'
          ? (ordersReadAvailability !== 'available' ? ordersReadAvailability : opsReadAvailability.dispatchQueue)
        : null;
      if (requiredRead !== null && requiredRead !== 'available') {
        const label = scope === 'orders' ? 'Orders'
          : scope === 'inventory' ? 'Stock levels'
          : scope === 'store' ? 'Store status'
          : (ordersReadAvailability !== 'available' ? 'Orders' : 'Dispatch queue');
        say(requiredRead === 'loading'
          ? `${label} are still syncing — retry after refresh`
          : `${label} are not confirmed — refresh before continuing`, 'warning');
        return;
      }
      const flight = {};
      mutationPendingRef.current = flight;
      const current = () => detailGeneration === detailScopeRef.current && mutationPendingRef.current === flight;
      setBusy(key);
      try {
        const message = await fn(current);
        if (current() && message) say(message, 'success');
      } catch (e) {
        if (current()) say(friendlyError(e), 'error');
      } finally {
        if (mutationPendingRef.current === flight) {
          mutationPendingRef.current = null;
          setBusy('');
        }
      }
    },
    [say, degraded, ordersReadAvailability, inventoryReadAvailability, opsReadAvailability, detailGeneration],
  );

  const accept = (id: string) => {
    if (!canAcceptStoreOrder(me?.role)) {
      say('This role cannot accept grocery orders', 'warning');
      return;
    }
    return run(`accept:${id}`, async (current) => {
      await api.transitionOrderStatus(id, 'STORE_ACCEPTED');
      if (!current()) return '';
      await load({ quiet: true });
      return `Accepted ${short(id)}`;
    });
  };

  const decline = (id: string) =>
    run(`decline:${id}`, async (current) => {
      const detail = timelineRequestId.current;
      await api.cancelOrder(id, { reason: 'Declined by store' });
      if (!current()) return '';
      await load({ quiet: true });
      if (current() && detailOrderRef.current === id && timelineRequestId.current === detail) closeOrderDetail();
      return `Declined ${short(id)}`;
    });

  const completeReturn = (id: string) =>
    run(`return:${id}`, async (current) => {
      const detail = timelineRequestId.current;
      const o = await api.completeOrderReturn(id);
      if (!current()) return '';
      await load({ quiet: true });
      if (current() && detailOrderRef.current === id && timelineRequestId.current === detail) closeOrderDetail();
      return `Return complete ${short(id)} · ${o.status}`;
    });

  const openTimeline = async (o: Order) => {
    if (detailGeneration !== detailScopeRef.current || substitutionPendingRef.current) return;
    if (degraded || ordersReadAvailability !== 'available') {
      say('Orders are not confirmed — refresh before opening details', 'warning');
      return;
    }
    const request = ++timelineRequestId.current;
    const current = () => detailGeneration === detailScopeRef.current && request === timelineRequestId.current;
    detailOrderRef.current = String(o.id);
    setSelected(o);
    setTimeline(null);
    setTimelineError('');
    setTimelineLoading(true);
    clearCandidates();
    try {
      const result = await api.getOrderTimeline(String(o.id));
      if (current()) setTimeline(result);
    } catch (e) {
      if (current()) setTimelineError(friendlyError(e) || 'Timeline unavailable');
    } finally {
      if (current()) setTimelineLoading(false);
    }
  };

  const dispatchOrder = (id: string) =>
    run(`dispatch:${id}`, async (current) => {
      const a = await api.assignDispatch(id);
      if (!current()) return '';
      await load({ quiet: true });
      return `Dispatched ${short(id)} · rider ${short(String(a.riderId ?? '—'))}`;
    }, 'dispatch');

  const offerOrder = (id: string) =>
    run(`offer:${id}`, async (current) => {
      const r = await api.createDispatchOffers(id);
      if (!current()) return '';
      await load({ quiet: true });
      return `Offered ${short(id)} to ${r.count} rider(s)`;
    }, 'dispatch');

  /** Issue a single-use, ten-minute pickup code for an assigned grocery order. */
  const issuePickupHandover = (id: string) =>
    run(`handover:${id}`, async (current) => {
      const assigned = orders.some((order) => String(order.id) === id && String(order.status) === 'ASSIGNED');
      if (!pickupHandoverEnabled || !canIssuePickupHandover(me?.role) || !assigned) {
        throw new Error('Pickup handover is not available for this assigned order');
      }

      // Re-check the authoritative rollout before every issuance. A stale open
      // screen must not keep issuing codes after an admin disables the flag.
      const flag = await api.getFlag('pickup_handover_verification');
      if (!current()) return '';
      const enabled = pickupHandoverFlagEnabled(flag);
      setPickupHandoverEnabled(enabled);
      if (!enabled) {
        setPickupHandoverCodes((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
        throw new Error('Pickup handover verification is disabled');
      }

      const result = await api.issuePickupHandover(id);
      if (!current()) return '';
      if (String(result.orderId) !== id || !/^[A-Z0-9]{6}$/.test(String(result.handoverCode))) {
        throw new Error('Server returned an invalid pickup handover code');
      }
      setPickupHandoverCodes((prev) => ({
        ...prev,
        [id]: { code: String(result.handoverCode).toUpperCase(), expiresAt: result.expiresAt },
      }));
      return `Pickup code issued for ${short(id)} — show it only to the assigned rider`;
    });

  const loadSubs = async (orderId: string, productId: string) => {
    if (detailGeneration !== detailScopeRef.current || detailOrderRef.current !== orderId ||
        substitutionPendingRef.current) return;
    if (degraded || ordersReadAvailability !== 'available') {
      say('Orders are not confirmed — refresh before continuing', 'warning');
      return;
    }
    const detail = timelineRequestId.current;
    clearCandidates();
    const request = ++candidateRequestId.current;
    const current = () => detailGeneration === detailScopeRef.current &&
      detail === timelineRequestId.current && detailOrderRef.current === orderId &&
      request === candidateRequestId.current;
    setReplacingId(productId);
    setCandidateLoading(true);
    try {
      const list = await api.suggestSubstituteCandidates(orderId, productId);
      if (!current()) return;
      candidateOwnerRef.current = { request, detail, orderId, productId, ids: new Set(list.map((row) => String(row.productId))) };
      setCandidates(list);
      setCandidateVersion(request);
    } catch {
      if (current()) setCandidateError(true);
    } finally {
      if (current()) setCandidateLoading(false);
    }
  };

  const applySub = async (orderId: string, productId: string, substituteProductId: string, request: number) => {
    const owner = candidateOwnerRef.current;
    if (detailGeneration !== detailScopeRef.current || detailOrderRef.current !== orderId ||
        storeSwitchPendingRef.current || mutationPendingRef.current || substitutionPendingRef.current || !owner || owner.request !== request ||
        owner.detail !== timelineRequestId.current || owner.orderId !== orderId ||
        owner.productId !== productId || !owner.ids.has(substituteProductId)) return;
    if (degraded || ordersReadAvailability !== 'available') {
      say('Orders are not confirmed — refresh before continuing', 'warning');
      return;
    }
    const flight = {};
    substitutionPendingRef.current = flight;
    setSubstitutionBusy(`sub:${productId}:${substituteProductId}`);
    const currentScope = () => detailGeneration === detailScopeRef.current;
    const currentDetail = () => currentScope() && detailOrderRef.current === orderId &&
      timelineRequestId.current === owner.detail && candidateOwnerRef.current === owner;
    try {
      await api.substituteOrderItem(orderId, { productId, substituteProductId });
      if (!currentScope()) return;
      if (currentDetail()) {
        // The selected detail, timeline and picklist predate the mutation.
        // Reopen only from the refreshed queue, never reuse those snapshots.
        closeOrderDetail();
        say(t(locale, 'subSaved'), 'success');
      }
    } catch (e) {
      if (!currentScope()) return;
      if (currentDetail()) {
        const recorded = recordedReplacement(e);
        closeOrderDetail();
        say(t(locale, recorded === 'same' ? 'subRecorded' :
          recorded === 'different' ? 'subDifferent' : 'subUnconfirmed'), 'warning');
      }
    } finally {
      // Refresh after both successful and uncertain writes. Retired sessions
      // cannot start reads; never resend a substitution automatically.
      try {
        if (currentScope() && substitutionPendingRef.current === flight) {
          await load({ quiet: true });
        }
      } catch {
        if (currentScope() && substitutionPendingRef.current === flight) {
          setOrdersReadAvailability('unavailable');
          say(t(locale, 'refreshFailed'), 'warning');
        }
      } finally {
        if (substitutionPendingRef.current === flight) {
          substitutionPendingRef.current = null;
          setSubstitutionBusy('');
        }
      }
    }
  };

  const autoAssign = () =>
    run('auto-assign', async (current) => {
      const r = await api.autoAssignDispatch();
      if (!current()) return '';
      await load({ quiet: true });
      return `Auto-assigned ${r.count} order(s)`;
    }, 'dispatch');

  const resolveScan = (code: string) => {
    const b = code.trim();
    const sid = storeId;
    if (!b || !sid) return;
    const requestId = ++scanRequestId.current;
    setScanHit(null);
    setScanResult('Looking up barcode…');
    void api.scanStoreBarcode(sid, b).then((p) => {
      if (requestId !== scanRequestId.current) return;
      setScanHit(p);
      setScanCount('');
      setScanResult(`${p.name} @ ${paisa(p.pricePaisa)}`);
      setProductQuery(p.name);
    }).catch((e) => {
      if (requestId !== scanRequestId.current) return;
      setScanHit(null);
      const reason = friendlyError(e);
      setScanResult(/404|not found/i.test(reason)
        ? 'Barcode not found — verify the code or search by product name'
        : `Barcode lookup unavailable — ${reason}`);
    });
  };

  const restock = (productId: string, qty: number) => {
    const sid = storeId;
    const scopeGeneration = detailGeneration;
    const currentScope = () => scopeGeneration === detailScopeRef.current;
    if (!currentScope()) return;
    if (!sid) { say('Select a store before restocking', 'warning'); return; }
    if (inventoryReadAvailability !== 'available') { say('Stock levels are not confirmed — refresh inventory before restocking', 'warning'); return; }
    return run(`restock:${productId}:${qty}`, async () => {
      if (!currentScope()) return 'Store changed — reopen inventory before restocking';
      const scope = JSON.stringify(['restock', sid, productId, qty]);
      const result = await runIdempotentMutation(stockMutationAttempts, scope, (idempotencyKey) =>
        api.restockInventory(sid, productId, qty, { idempotencyKey }),
      );
      if (!result) return 'This stock update is already being submitted';
      if (!currentScope()) return 'Restock saved for the previous store · refresh the current store before continuing';
      const inventoryRequest = ++inventoryReadId.current;
      const currentRead = () => currentScope() && inventoryRequest === inventoryReadId.current;
      setInventoryReadAvailability('loading');
      setInventoryReadError('');
      try {
        const nextInventory = await api.listStoreInventory(sid);
        if (currentRead()) {
          setInventory(nextInventory);
          setInventoryReadAvailability('available');
          setInventoryReadError('');
          setInventoryLastSyncAt(new Date());
          return `Restocked +${qty} · ${short(productId)}`;
        }
        return `Restock saved · stock refresh superseded ${short(productId)}`;
      } catch {
        if (currentRead()) {
          setInventoryReadAvailability('unavailable');
          setInventoryReadError('Stock changed, but the latest quantity could not be refreshed.');
          void load({ quiet: true });
        }
        return `Restock saved · refresh stock to confirm ${short(productId)}`;
      }
    }, 'inventory');
  };

  const markRead = (id: string) =>
    run(`read:${id}`, async (current) => {
      await api.markNotificationRead(id);
      if (!current()) return '';
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
      return 'Marked read';
    }, 'none');

  const markAllRead = () =>
    run('read:all', async (current) => {
      const r = await api.markAllNotificationsRead();
      if (!current()) return '';
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
      return `Marked ${r.updated} read`;
    }, 'none');

  /* ── Derived ─────────────────────────────────────────────────────────── */

  const summary = useMemo(() => summarizeOrders(orders), [orders]);
  const recentOrders = useMemo(
    () =>
      [...orders]
        .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))
        .slice(0, 5),
    [orders],
  );
  const stock = useMemo(
    () => summarizeInventoryStock(inventoryReadAvailability === 'available', inventory, LOW_STOCK_QTY),
    [inventory, inventoryReadAvailability],
  );

  const unread = useMemo(() => notifications.filter((n) => !n.read).length, [notifications]);
  // ponytail: no per-order due field server-side — age vs store SLA (fallback 30m).
  // ponytail: no silent 30m. City SLA is 10–12; a missing field must not invent urgency.
  const slaMinutes = store?.etaMinutes && store.etaMinutes > 0 ? store.etaMinutes : 0;
  const storeLabel = store?.name?.trim() || (storeId ? `Store ${short(storeId)}` : 'No store');
  const surface = surfaceFor(me?.role);
  const opsMutations = showsOpsMutations(surface);
  const visibleTabs = TABS.filter((item) => tabsFor(surface).includes(item.key));
  const toAccept = useMemo(
    () =>
      orders
        .filter((o) => String(o.status) === 'PAYMENT_CONFIRMED')
        .sort((a, b) => String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? ''))),
    [orders],
  );
  const invFor = useCallback(
    (productId: string) => inventory.find((i) => String(i.productId) === String(productId)),
    [inventory],
  );

  const priorityOrder = useMemo(() => {
    const needsSub = orders.find(
      (o) => String(o.status) === 'PICKING' && hasConfirmedInventoryShortage(inventoryReadAvailability === 'available', (o.items ?? []).map((it) => ({ productId: String(it.productId), substituteOfProductId: it.substituteOfProductId })), inventory),
    );
    if (needsSub) return needsSub;
    const overSla = orders.find((o) => {
      if (String(o.status) !== 'PAYMENT_CONFIRMED' || !o.createdAt || !(slaMinutes > 0)) return false;
      const ageMin = Math.max(0, Math.round((now - Date.parse(String(o.createdAt))) / 60_000));
      return slaUrgency(ageMin, slaMinutes).kind === 'over';
    });
    if (overSla) return overSla;
    if (toAccept[0]) return toAccept[0];
    return orders.find((o) => String(o.status) === 'STORE_ACCEPTED') ?? null;
  }, [orders, inventory, inventoryReadAvailability, slaMinutes, now, toAccept]);


  const filteredOrders = useMemo(() => {
    const VIEW_TO_STATUSES: Record<OrderView, string[]> = {
      '': [],
      action: ['PAYMENT_CONFIRMED', 'DELAYED', 'EXCEPTIONS'],
      active: ['STORE_ACCEPTED', 'PICKING', 'PACKING'],
      ready: ['PACKED', 'ASSIGNED', 'PICKED_UP', 'IN_DELIVERY'],
      history: ['DELIVERED', 'CANCELLED', 'RETURNED', 'REFUNDED'],
    };
    return sortOrdersForOps(
      orders.filter((o) => {
        const st = String(o.status);
        if (orderView && !VIEW_TO_STATUSES[orderView].includes(st)) return false;
        const ageMin = o.createdAt
          ? Math.max(0, Math.round((now - Date.parse(String(o.createdAt))) / 60_000))
          : 0;
        const delayed = st === 'PAYMENT_CONFIRMED' && slaMinutes > 0 && slaUrgency(ageMin, slaMinutes).kind === 'over';
        const exception = st === 'PICKING' &&
          hasConfirmedInventoryShortage(inventoryReadAvailability === 'available', (o.items ?? []).map((it) => ({ productId: String(it.productId), substituteOfProductId: it.substituteOfProductId })), inventory);
        return matchesOrderFilter(
          statusFilter,
          st,
          { delayed, exception },
          search,
          [
            o.id,
            o.userId,
            (o as Order & { buyerId?: string }).buyerId,
            ...(o.items ?? []).flatMap((item) => {
              const product = products.find((candidate) => String(candidate.id) === String(item.productId));
              return [
                item.productId,
                item.name,
                product?.name,
                product?.brand,
                product?.barcode,
                product?.category,
                product?.variantLabel,
                product?.packSize,
              ];
            }),
          ],
        );
      }),
    );
  }, [orders, products, inventory, inventoryReadAvailability, orderView, statusFilter, search, slaMinutes, now]);

  const filteredProducts = useMemo(
    () =>
      products
        .filter((p) => {
          if (inventoryReadAvailability !== 'available') return true;
          const avail = confirmedAvailableForProduct(true, String(p.id), inventory);
          if (stockFilter === 'out') return avail !== null && avail <= 0;
          if (stockFilter === 'low') return avail !== null && avail > 0 && avail <= LOW_STOCK_QTY;
          return true;
        })
        .sort((a, b) => {
          if (inventoryReadAvailability !== 'available') return String(a.name).localeCompare(String(b.name));
          const aa = confirmedAvailableForProduct(true, String(a.id), inventory);
          const bb = confirmedAvailableForProduct(true, String(b.id), inventory);
          if (aa === null && bb === null) return String(a.name).localeCompare(String(b.name));
          if (aa === null) return 1;
          if (bb === null) return -1;
          return stockRank(aa, LOW_STOCK_QTY) - stockRank(bb, LOW_STOCK_QTY);
        }),
    [products, stockFilter, inventory, inventoryReadAvailability],
  );

  const catalogCategories = useMemo(
    () => [...new Set(catalogProducts.map((p) => p.category).filter((c): c is string => Boolean(c)))].sort(),
    [catalogProducts],
  );
  const catalogFiltered = useMemo(
    () => (catalogCategory ? catalogProducts.filter((p) => p.category === catalogCategory) : catalogProducts),
    [catalogProducts, catalogCategory],
  );

  const loadNotifPrefs = useCallback(async () => {
    if (!token || detailGeneration !== detailScopeRef.current || storeSwitchPendingRef.current ||
        settingsWriteRef.current?.kind === 'prefs') return;
    const request = ++notifReadId.current;
    const current = () => detailGeneration === detailScopeRef.current && request === notifReadId.current;
    setNotifPrefs(null);
    setNotifLoading(true);
    setNotifError(false);
    try {
      const result = await api.getNotificationPreferences();
      if (current()) setNotifPrefs(result);
    } catch {
      if (current()) setNotifError(true);
    } finally {
      if (current()) setNotifLoading(false);
    }
  }, [api, token, detailGeneration]);

  // Refresh when the preference screen opens; failure requires explicit retry.
  useEffect(() => {
    if (moreView === 'notif-prefs') void loadNotifPrefs();
  }, [moreView, loadNotifPrefs]);

  const saveProfile = async () => {
    if (!token || !me || detailGeneration !== detailScopeRef.current ||
        storeSwitchPendingRef.current || settingsWriteRef.current) return;
    const flight = { kind: 'profile' as const };
    settingsWriteRef.current = flight;
    profileRevision.current += 1;
    setEditSaving(true);
    const current = () => detailGeneration === detailScopeRef.current && settingsWriteRef.current === flight;
    try {
      const u = await api.updateMe({ name: editName, email: editEmail });
      if (!current()) return;
      setMe((prev) => prev?.sub === u.sub ? { ...prev, name: u.name, email: u.email } : prev);
      say('Profile updated', 'success');
    } catch (e) {
      if (current()) say(friendlyError(e), 'warning');
    } finally {
      if (current()) {
        profileRevision.current += 1;
        settingsWriteRef.current = null;
        setEditSaving(false);
      }
    }
  };

  const saveNotifPreference = async (key: 'push' | 'sms' | 'email', value: boolean) => {
    if (!token || !notifPrefs || detailGeneration !== detailScopeRef.current ||
        storeSwitchPendingRef.current || settingsWriteRef.current) return;
    const flight = { kind: 'prefs' as const };
    settingsWriteRef.current = flight;
    notifReadId.current += 1;
    setNotifLoading(false);
    setNotifSaving(true);
    const current = () => detailGeneration === detailScopeRef.current && settingsWriteRef.current === flight;
    try {
      const result = await api.updateNotificationPreferences({ channels: { [key]: value } });
      if (current()) setNotifPrefs(result);
    } catch (e) {
      if (current()) say(friendlyError(e), 'warning');
    } finally {
      if (current()) {
        settingsWriteRef.current = null;
        setNotifSaving(false);
      }
    }
  };

  /* ── Auth gate ───────────────────────────────────────────────────────── */

  if (booting) {
    return (
      <View style={[styles.flex, { backgroundColor: colors.bg }, safePad]}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <View style={styles.center}>
          <ActivityIndicator color={colors.accent} />
        </View>
      </View>
    );
  }

  if (!token) {
    return (
      <View style={[styles.flex, { backgroundColor: colors.bg }, safePad]}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md, flexGrow: 1, justifyContent: 'center' }}>
          <View style={{ alignItems: 'center', gap: 6 }}>
            <Feather name="briefcase" size={40} color={colors.accent} />
            <Text style={{ color: colors.text, fontSize: 24, fontWeight: '700' }} accessibilityRole="header">{APP_NAME}</Text>
            <Text style={{ color: colors.textMuted, fontSize: 13, textAlign: 'center' }}>
              Store operations console · {API_BASE}
            </Text>
          </View>
          <Card>
            <Text style={{ color: colors.textSecondary, fontWeight: '600' }}>+91 {t(locale, 'signInTitle')}</Text>
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 4 }}>
              {t(locale, 'signInHint')}
            </Text>
            <TextInput
              style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md, marginTop: space.xs }]}
              value={authPhone}
              onChangeText={(v) => { setAuthPhone(v.replace(/\D/g, '').slice(0, 10)); if (authPhase === 'otp') setAuthPhase('phone'); }}
              keyboardType="phone-pad"
              maxLength={10}
              autoComplete="tel"
              placeholder="8888888888"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel={t(locale, 'phoneLabel')}
              testID="auth-phone"
            />
            {authPhase === 'otp' ? (
              <TextInput
                style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md, marginTop: space.xs }]}
                value={authCode}
                onChangeText={(v) => setAuthCode(v.replace(/\D/g, '').slice(0, 6))}
                keyboardType="number-pad"
                maxLength={6}
                autoComplete="sms-otp"
                textContentType="oneTimeCode"
                placeholder="6-digit code"
                placeholderTextColor={colors.textMuted}
                accessibilityLabel={t(locale, 'otpLabel')}
                testID="auth-otp"
              />
            ) : null}
            <View style={{ marginTop: space.sm }}>
              <Btn
                title={authBusy ? t(locale, 'wait') : authPhase === 'phone' ? t(locale, 'continue') : t(locale, 'verify')}
                loading={authBusy}
                onPress={() => {
                  setAuthBusy(true);
                  const run = authPhase === 'phone'
                    ? sendLoginOtp(API_BASE, authPhone).then(() => setAuthPhase('otp'))
                    : verifyLoginOtp(API_BASE, authPhone, authCode, { acceptRoles: ['partner', 'manager'] }).then(async (session) => {
                        if (session.role !== 'partner' && session.role !== 'manager') {
                          throw new LoginOtpError(403, 'ROLE_MISMATCH', t(locale, 'notStoreAccount'));
                        }
                        await signIn(session.token);
                        if (!session.storeId) say(t(locale, 'unassigned'), 'warning');
                      });
                  void run.catch((e) => say(e instanceof LoginOtpError ? e.message : 'Sign-in failed', 'warning')).finally(() => setAuthBusy(false));
                }}
                accessibilityLabel={authPhase === 'phone' ? t(locale, 'continue') : t(locale, 'verify')}
              />
            </View>
          </Card>
          <Card>
            <Text style={{ color: colors.textSecondary, fontWeight: '600' }}>Partner JWT</Text>
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 4 }}>
              Mint with <Text style={{ fontFamily: 'monospace' }}>pnpm mint-token partner</Text> and paste below. Stored on device only.
            </Text>
            <TextInput
              style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md, marginTop: space.xs }]}
              multiline
              autoCapitalize="none"
              autoCorrect={false}
              value={tokenDraft}
              onChangeText={setTokenDraft}
              placeholder="eyJ…"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel="Partner JWT token"
              testID="auth-jwt"
            />
            <View style={{ marginTop: space.sm, gap: space.xs }}>
              <Btn
                title="Sign in"
                onPress={() => void signIn(tokenDraft)}
                accessibilityHint="Validates the token and loads store data"
              />
              {__DEV__ ? (
                <Btn
                  title="Dev sign in"
                  variant="ghost"
                  testID="auth-dev-login"
                  onPress={() => void devSignIn()}
                  accessibilityHint="Mints a seed-partner JWT. Needs AUTH_DEV_LOGIN=1. Hidden in release builds."
                />
              ) : null}
            </View>
          </Card>
          <Toast message={toast.msg} tone={toast.tone} />
        </ScrollView>
      </View>
    );
  }

  /* ── Tab content ─────────────────────────────────────────────────────── */

  const refreshControl = <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />;

  const orderCard = (o: Order, inDetail = false) => {
    const st = String(o.status);
    const lines = (o.items ?? []).length;
    const glance = orderGlance(o.items, (id) => products.find((p) => String(p.id) === id)?.name ?? undefined);
    const ageMin = o.createdAt ? Math.max(0, Math.round((now - Date.parse(o.createdAt)) / 60_000)) : 0;
    const urgency = st === 'PAYMENT_CONFIRMED' && slaMinutes > 0 ? slaUrgency(ageMin, slaMinutes) : { kind: '', label: '' };
    const overSla = urgency.kind === 'over';
    const aging = urgency.kind === 'aging';
    // State-aware CTA — never show Accept for every order.
    const cta: { title: string; onPress: () => void; loadingKey: string; variant?: 'primary' | 'soft' | 'ghost' | 'danger' } | null =
      st === 'PAYMENT_CONFIRMED' && opsMutations && canAcceptStoreOrder(me?.role)

        ? { title: t(locale, 'accept'), onPress: () => void accept(String(o.id)), loadingKey: `accept:${o.id}` }
        : st === 'PACKED' && opsMutations
                ? { title: t(locale, 'openDispatch'), onPress: () => { setTab('more'); setMoreView('dispatch'); }, loadingKey: '' }
                : null;
    const floorStageLabel = st === 'STORE_ACCEPTED'
      ? 'Waiting for picker'
      : st === 'PICKING'
        ? 'Picking in progress'
        : st === 'PACKING'
          ? 'Packing in progress'
          : '';
    return (
      <Press
        onPress={() => void openTimeline(o)}
        accessibilityRole="button"
        accessibilityLabel={`Order ${short(String(o.id))}, status ${statusLabel(st)}, total ${paisa(o.totalPaisa ?? 0)}, ${lines} items`}
        accessibilityHint="Opens the order detail and timeline"
        testID={`order-card-${short(String(o.id))}`}
        style={{
          paddingVertical: 10,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: colors.border,
          gap: 4,
        }}
      >
        <View style={styles.rowBetween}>
          <Text style={{ color: colors.text, fontWeight: '700', fontSize: 14, fontFamily: 'monospace' }}>
            #{short(String(o.id))}
          </Text>
          <Text style={{ color: colors.text, fontWeight: '800', fontSize: 15 }}>{paisa(o.totalPaisa ?? 0)}</Text>
        </View>
        <Text style={{ color: colors.textSecondary, fontSize: 13 }} numberOfLines={1}>
          {glance || `${lines} item${lines === 1 ? '' : 's'}`}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <Pill label={statusLabel(st)} tone={toneOf(st)} />
          {urgency.label ? (
            <Pill label={urgency.label} tone={overSla ? 'error' : 'warning'} />
          ) : null}
          <Text style={{ color: colors.textMuted, fontSize: 12 }}>
            {relativeTime(o.createdAt, now) || '—'}
          </Text>
        </View>
        {floorStageLabel && !inDetail ? (
          <Text style={{ color: colors.textMuted, fontSize: 12 }}>{floorStageLabel} · Floor work is handled in Picker/Packer</Text>
        ) : null}
        {cta && !inDetail ? (
          <View style={{ marginTop: 4 }}>
            <Btn
              title={cta.title}
              variant={cta.variant ?? 'soft'}
              compact
              disabled={degraded || ordersReadAvailability !== 'available'}
              loading={cta.loadingKey ? busy === cta.loadingKey : false}
              onPress={cta.onPress}
              accessibilityLabel={`${cta.title} for ${glance || short(String(o.id))}`}
            />
          </View>
        ) : null}
      </Press>
    );
  };

  const floorQueue = orders.filter((o) =>
    surface === 'floor-pick'
      ? String(o.status) === 'STORE_ACCEPTED' || String(o.status) === 'PICKING'
      : String(o.status) === 'PICKING' || String(o.status) === 'PACKING',
  );

  const inventoryReadNotice = inventoryReadAvailability === 'available' ? null : (
    <Card style={{ borderColor: colors.statusWarning }}>
      <Text accessibilityRole="alert" style={{ color: colors.statusWarning, fontWeight: '700', fontSize: 12 }}>
        {inventoryReadAvailability === 'loading' ? 'Stock syncing' : 'Stock levels unavailable'}
      </Text>
      <Text style={{ color: colors.textSecondary, fontSize: 12, marginTop: 3 }}>
        {inventory.length > 0 && inventoryLastSyncAt
          ? inventoryReadAvailability === 'loading'
            ? `Refreshing stock. Showing last confirmed data from ${relativeTime(inventoryLastSyncAt.toISOString(), now)}.`
            : 'Latest refresh failed: ' + (inventoryReadError || 'temporarily unavailable') + '. Showing last confirmed stock from ' + relativeTime(inventoryLastSyncAt.toISOString(), now) + '. Stock changes and counts are disabled until refresh succeeds.'
          : inventoryReadError || 'Stock levels have not been confirmed for this store. Refresh before making stock decisions.'}
      </Text>
      <Btn title="Retry stock refresh" variant="soft" compact onPress={onRefresh} accessibilityLabel="Retry inventory refresh" />
    </Card>
  );

  const staleDataNotice = degraded ? (
    <Card style={{ borderColor: colors.statusWarning }}>
      <Text accessibilityRole="alert" style={{ color: colors.statusWarning, fontWeight: '700', fontSize: 12 }}>
        Last confirmed data
      </Text>
      <Text style={{ color: colors.textSecondary, fontSize: 12, marginTop: 3 }}>
        {lastSyncAt
          ? `Showing data last confirmed ${relativeTime(lastSyncAt.toISOString(), now)}. Mutations are disabled until refresh succeeds.`
          : 'Store data is unavailable. Refresh before changing orders, dispatch or stock.'}
      </Text>
    </Card>
  ) : null;

  const renderDashboard = () => {
  const delayedCount = orders.filter((o) => {
    if (String(o.status) !== 'PAYMENT_CONFIRMED' || !o.createdAt || !(slaMinutes > 0)) return false;
    const ageMin = Math.max(0, Math.round((now - Date.parse(String(o.createdAt))) / 60_000));
    return slaUrgency(ageMin, slaMinutes).kind === 'over';
  }).length;
  const statusExplain = store === null
    ? opsReadAvailability.store === 'unavailable'
      ? 'Store status unavailable — refresh to retry'
      : 'Loading store status…'
    : storeStatus === 'Open'
    ? 'Accepting grocery orders'
    : storeStatus === 'Scheduled'
      ? `Paused — reopens at ${store?.intakeResumeAt ? new Date(String(store.intakeResumeAt)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'scheduled time'}`
    : storeStatus === 'Busy'
      ? 'Busy — new orders are paused'
      : storeStatus === 'Paused'
        ? 'Paused — new orders are paused'
        : 'Closed — customers cannot place new orders';
  const exceptionCount = orders.filter(
    (o) =>
      String(o.status) === 'PICKING' &&
      hasConfirmedInventoryShortage(
        inventoryReadAvailability === 'available',
        (o.items ?? []).map((it) => ({
          productId: String(it.productId),
          substituteOfProductId: it.substituteOfProductId,
        })),
        inventory,
      ),
  ).length;
  type AttentionItem = { key: string; count: number; label: string; tone: 'error' | 'warning'; onPress: () => void; testID?: string };
  const attentionItems: AttentionItem[] = [];
  if (opsMutations && store !== null && storeStatus !== 'Open') {
    attentionItems.push({ key: 'store', count: 1, label: `store ${storeStatus.toLowerCase()}`, tone: 'error', onPress: openIntake });
  }
  if (delayedCount > 0) attentionItems.push({ key: 'late', count: delayedCount, label: delayedCount === 1 ? 'delayed' : 'delayed', tone: 'error', onPress: () => { setStatusFilter('DELAYED'); setTab('orders'); } });
  if (opsMutations && toAccept.length > 0) attentionItems.push({ key: 'wait', count: toAccept.length, label: toAccept.length === 1 ? 'new order' : 'new orders', tone: 'warning', onPress: () => { setStatusFilter('PAYMENT_CONFIRMED'); setTab('orders'); } });
  if (exceptionCount > 0) attentionItems.push({ key: 'exc', count: exceptionCount, label: exceptionCount === 1 ? 'substitution' : 'substitutions', tone: 'warning', onPress: () => { setStatusFilter('EXCEPTIONS'); setTab('orders'); } });
  if (stock.known && stock.outCount > 0) attentionItems.push({ key: 'out', count: stock.outCount, label: 'out of stock', tone: 'error', onPress: () => { setStockFilter('out'); setTab('inventory'); }, testID: 'attention-out' });
  if (stock.known && stock.lowCount > 0) attentionItems.push({ key: 'low', count: stock.lowCount, label: 'low stock', tone: 'warning', onPress: () => { setStockFilter('low'); setTab('inventory'); } });
  if (stock.known && stock.unknownCount > 0) attentionItems.push({ key: 'stock-unknown', count: stock.unknownCount, label: 'stock values unavailable', tone: 'warning', onPress: () => { setStockFilter('all'); setTab('inventory'); } });
  return (
    <ScrollView style={{ flex: 1 }} refreshControl={refreshControl} contentContainerStyle={{ paddingHorizontal: space.md, paddingBottom: space.xl }}>
      <Card style={{ marginTop: space.sm, borderColor: store === null || storeStatus === 'Open' ? colors.border : colors.statusWarning }}>
        <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: '700' }}>STORE STATUS</Text>
        <View
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}
          accessibilityLabel={`Store status, ${storeStatus}, ${statusExplain}`}
        >
          <Text style={{ color: storeStatus === 'Open' ? colors.statusSuccess : storeStatus === 'Closed' ? colors.statusError : colors.statusWarning, fontSize: 16 }}>●</Text>
          <Text style={{ color: colors.text, fontSize: 20, fontWeight: '800' }}>{storeStatus}</Text>
        </View>
        <Text style={{ color: colors.textSecondary, fontSize: 13, marginTop: 4 }}>{statusExplain}</Text>
        {store === null ? (
          loading ? <SkeletonList rows={1} /> : null
        ) : opsMutations ? (
          <View style={{ marginTop: space.sm }}>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <Btn
                title={storeStatus === 'Open' ? t(locale, 'closeStore') : storeStatus === 'Closed' ? t(locale, 'reopenStore') : 'Open'}
                variant={storeStatus === 'Open' ? 'ghost' : 'soft'}
                compact
                disabled={degraded || opsReadAvailability.store !== 'available'}
                onPress={storeStatus === 'Busy' || storeStatus === 'Paused' ? () => void run('store-pause', async (current) => { const u = await api.setStoreIntake(storeId, 'OPEN'); if (!current()) return ''; setStore(u); return 'Intake open'; }, 'store') : confirmStoreOpen}
              />
              <Btn
                title="Manage intake"
                variant="ghost"
                compact
                disabled={degraded || opsReadAvailability.store !== 'available'}
                onPress={openIntake}
              />
            </View>
          </View>
        ) : null}
      </Card>
      {staleDataNotice}
      {surface !== 'ops' ? (
        <>
          <SectionTitle>
            {surface === 'floor-pick' ? t(locale, 'pickNext') : t(locale, 'packNext')}
            {floorQueue.length ? ` · ${floorQueue.length}` : ''}
          </SectionTitle>
          <Text style={{ color: colors.textMuted, fontSize: 12, marginBottom: space.xs }}>{t(locale, 'noBarcode')}</Text>
          {floorQueue.length === 0 ? (
            <Card>
              <Text style={{ color: colors.textMuted, fontSize: 13 }}>
                {surface === 'floor-pick' ? t(locale, 'pickEmpty') : t(locale, 'packEmpty')}
              </Text>
            </Card>
          ) : (
            floorQueue.slice(0, 3).map((o) => <View key={String(o.id)}>{orderCard(o)}</View>)
          )}
        </>
      ) : null}
      {ordersCapped ? (
        <Card>
          <Text style={{ color: colors.statusWarning, fontSize: 12 }}>
            Showing {orders.length} loaded orders. Attention counts may be incomplete until older pages are loaded in Orders.
          </Text>
        </Card>
      ) : null}
      <SectionTitle>Needs attention</SectionTitle>
      {loading && orders.length === 0 ? (
        <SkeletonList rows={3} />
      ) : attentionItems.length === 0 ? (
        <Card>
          <Text style={{ color: colors.text, fontWeight: '800' }}>All caught up</Text>
          <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 4 }}>No exceptions right now. Good run.</Text>
        </Card>
      ) : (
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
          {attentionItems.map((a) => (
            <Press
              key={a.key}
              onPress={a.onPress}
              accessibilityLabel={`${a.count} ${a.label}`}
              testID={a.testID}
              style={{
                borderRadius: radius.lg,
                borderWidth: 1,
                borderColor: a.tone === 'error' ? colors.statusError : colors.statusWarning,
                backgroundColor: colors.surface,
                paddingHorizontal: 12,
                paddingVertical: 8,
                minHeight: 48,
                justifyContent: 'center',
              }}
            >
              <Text style={{ color: colors.text, fontWeight: '800', fontSize: 13 }}>
                {a.count} <Text style={{ color: colors.textSecondary, fontWeight: '600' }}>{a.label}</Text>
              </Text>
            </Press>
          ))}
        </View>
      )}
      {opsMutations && priorityOrder ? (
        <>
          <SectionTitle>Priority order</SectionTitle>
          {orderCard(priorityOrder)}
          {toAccept.length > 1 ? (
            <Btn
              title={`${toAccept.length} waiting for acceptance`}
              variant="ghost"
              compact
              onPress={() => { setStatusFilter('PAYMENT_CONFIRMED'); setTab('orders'); }}
              accessibilityHint="Opens the orders tab filtered to unaccepted orders"
            />
          ) : null}
        </>
      ) : null}
      <SectionTitle>Live orders</SectionTitle>
      {(() => {
        const chips: { label: string; count: number; filter: string }[] = [
          { label: 'New', count: summary.unaccepted, filter: 'PAYMENT_CONFIRMED' },
          { label: 'Accepted', count: orders.filter((o) => String(o.status) === 'STORE_ACCEPTED').length, filter: 'STORE_ACCEPTED' },
          { label: 'Picking', count: orders.filter((o) => String(o.status) === 'PICKING').length, filter: 'PICKING' },
          { label: 'Packing', count: orders.filter((o) => String(o.status) === 'PACKING').length, filter: 'PACKING' },
          { label: 'Ready', count: summary.readyToDispatch, filter: 'PACKED' },
          { label: 'In delivery', count: summary.inDelivery, filter: 'IN_DELIVERY' },
        ].filter((c) => c.count > 0);
        if (chips.length === 0) {
          return (
            <Card>
              <Text style={{ color: colors.text, fontWeight: '800' }}>No active orders</Text>
              <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 4 }}>You're all caught up.</Text>
            </Card>
          );
        }
        return (
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            {chips.map((c) => (
              <Press
                key={c.filter}
                onPress={() => { setStatusFilter(c.filter); setTab('orders'); }}
                accessibilityRole="button"
                accessibilityLabel={`${c.count} ${c.label} orders`}
                testID={`live-${c.filter}`}
                style={{
                  borderRadius: radius.full,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.surface,
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  minHeight: 48,
                  justifyContent: 'center',
                }}
              >
                <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13 }}>
                  <Text style={{ color: colors.accent, fontWeight: '800' }}>{c.count}</Text> {c.label}
                </Text>
              </Press>
            ))}
          </View>
        );
      })()}
      <SectionTitle>Quick actions</SectionTitle>
      <View style={{ flexDirection: 'row', gap: space.xs, flexWrap: 'wrap' }}>
        <Btn title="Scan" icon="camera" compact onPress={() => setTab('inventory')} accessibilityHint="Opens stock to scan a barcode" />
      </View>
      <SectionTitle>Created today</SectionTitle>
      {reportReadAvailability === 'loading' ? (
        <SkeletonList rows={1} />
      ) : reportReadAvailability !== 'available' || !todayOpsSummary ? (
        <Text style={{ color: colors.statusWarning, fontSize: 12, marginTop: space.xs }}>
          Daily summary unavailable{reportReadError ? ` — ${reportReadError}` : ''}. Refresh to retry.
        </Text>
      ) : (
        <>
          <View style={styles.kpiGrid}>
            <Kpi value={todayOpsSummary.total ? paisa(todayOpsSummary.revenuePaisa) : '—'} label="Sales" />
            <Kpi value={String(todayOpsSummary.total)} label="Orders" />
            <Kpi value={todayOpsSummary.total ? paisa(todayOpsSummary.avgOrderPaisa) : '—'} label="AOV" />
          </View>
          <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: space.xs }}>
            {todayOpsSummary.total === 0
              ? 'No orders created today.'
              : `${todayOpsSummary.delivered} delivered · ${todayOpsSummary.cancelled} cancelled · ${todayOpsSummary.inDelivery} in delivery`}{' '}
            · {reportLastSyncAt ? `updated ${relativeTime(reportLastSyncAt.toISOString(), now)}` : 'not synced yet'}
          </Text>
        </>
      )}
    </ScrollView>
  );
  };

  const STATUS_CHIPS = ['', 'PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKING', 'PACKED', 'ASSIGNED', 'DELIVERED', 'DELAYED', 'EXCEPTIONS', 'CANCELLED'];

  const renderOrders = () => {
    // Primary views: group lifecycle states into merchant-friendly buckets.
    const VIEW_LABELS: Record<OrderView, string> = {
      '': 'All',
      action: 'Needs action',
      active: 'Active',
      ready: 'Ready',
      history: 'History',
    };
    const viewToStatuses: Record<OrderView, string[]> = {
      '': [],
      action: ['PAYMENT_CONFIRMED', 'DELAYED', 'EXCEPTIONS'],
      active: ['STORE_ACCEPTED', 'PICKING', 'PACKING'],
      ready: ['PACKED', 'ASSIGNED', 'PICKED_UP', 'IN_DELIVERY'],
      history: ['DELIVERED', 'CANCELLED', 'RETURNED', 'REFUNDED'],
    };
    const secondaryStatuses = ['PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKING', 'PACKED', 'ASSIGNED', 'DELIVERED', 'DELAYED', 'EXCEPTIONS', 'CANCELLED'];
    return (
      <View style={styles.flex}>
        <View style={{ paddingHorizontal: space.md, paddingTop: space.sm, gap: space.xs }}>
          <Text style={{ color: colors.text, fontSize: 20, fontWeight: '800', letterSpacing: -0.3 }} accessibilityRole="header">
            Orders
          </Text>
          <Text style={{ color: colors.textMuted, fontSize: 12 }}>
            {storeLabel} · {filteredOrders.length} order{filteredOrders.length === 1 ? '' : 's'} shown
          </Text>
          {ordersCapped ? (
            <Text style={{ color: colors.statusWarning, fontSize: 12 }}>
              Showing {orders.length} loaded orders. Older pages are available below.
            </Text>
          ) : null}
          {staleDataNotice}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
            <TextInput
              style={[styles.input, { flex: 1, color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
              value={search}
              onChangeText={setSearch}
              placeholder="Order, buyer, product, brand or barcode"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              accessibilityLabel="Search orders"
              testID="orders-search"
            />
            {search ? (
              <Btn title="Clear" variant="ghost" compact onPress={() => setSearch('')} accessibilityLabel="Clear order search" />
            ) : null}
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginTop: 2 }}>
            {(Object.keys(VIEW_LABELS) as OrderView[]).map((v) => (
              <Press
                key={v || 'all'}
                onPress={() => { setOrderView(v); setStatusFilter(''); }}
                accessibilityLabel={`Show ${VIEW_LABELS[v]}`}
                accessibilityState={{ selected: orderView === v }}
                style={{
                  borderRadius: radius.full,
                  borderWidth: 1,
                  borderColor: orderView === v ? colors.accent : colors.border,
                  backgroundColor: orderView === v ? colors.accent : colors.surface,
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                  minHeight: 48,
                  justifyContent: 'center',
                }}
              >
                <Text style={{ color: orderView === v ? colors.textOnAccentPrimary : colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
                  {VIEW_LABELS[v]}
                </Text>
              </Press>
            ))}
          </ScrollView>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginTop: 2 }}>
            {secondaryStatuses.map((s) => {
              const selectedChip = statusFilter === s;
              const label = s === 'DELAYED' ? 'Delayed' : s === 'EXCEPTIONS' ? 'Exceptions' : statusLabel(s);
              return (
                <Press
                  key={s}
                  onPress={() => { setStatusFilter(selectedChip ? '' : s); setOrderView(''); }}
                  accessibilityLabel={`Filter ${label}`}
                  accessibilityState={{ selected: selectedChip }}
                  style={{
                    borderRadius: radius.full,
                    borderWidth: 1,
                    borderColor: selectedChip ? colors.accent : colors.border,
                    backgroundColor: selectedChip ? colors.accent : colors.surface,
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    minHeight: 48,
                    justifyContent: 'center',
                  }}
                >
                  <Text style={{ color: selectedChip ? (isDark ? colors.accentDeep : colors.textOnAccentPrimary) : colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
                    {label}
                  </Text>
                </Press>
              );
            })}
          </ScrollView>
        </View>
        <FlatList
          data={filteredOrders}
          keyExtractor={(o) => String(o.id)}
          contentContainerStyle={{ padding: space.md, paddingBottom: space.xl }}
          refreshControl={refreshControl}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            loading || refreshing ? (
              <SkeletonList rows={5} />
            ) : ordersReadAvailability === 'unavailable' ? (
              <View style={{ gap: space.xs }}>
                <Empty icon="package" title="Orders unavailable" sub="Retry when the connection is restored" />
                <Btn title={t(locale, 'retry')} variant="soft" onPress={onRefresh} />
              </View>
            ) : ordersReadAvailability === 'loading' && orders.length === 0 ? (
              <SkeletonList rows={5} />
            ) : degraded ? (
              <View style={{ gap: space.xs }}>
                <Empty icon="package" title="Couldn't load orders" sub="Refresh to retry." />
                <Btn title={t(locale, 'retry')} variant="soft" onPress={onRefresh} />
              </View>
            ) : search.trim() || orderView || statusFilter ? (
              <View style={{ gap: space.xs }}>
                <Empty icon="search" title="No orders in this view" sub="Clear search and filters to see loaded orders." />
                <Btn title={t(locale, 'clearFilters')} variant="soft" onPress={() => { setSearch(''); setOrderView(''); setStatusFilter(''); }} />
              </View>
            ) : (
              <Empty icon="package" title="No orders" sub="Pull to refresh" />
            )
          }
          ListFooterComponent={ordersCapped ? (
            <View style={{ paddingVertical: space.md, gap: space.xs }}>
              {ordersNextCursor ? (
                <Btn
                  title={ordersLoadingMore ? 'Loading older orders…' : 'Load older orders'}
                  loading={ordersLoadingMore}
                  disabled={ordersLoadingMore || degraded || ordersReadAvailability !== 'available'}
                  variant="soft"
                  onPress={() => void loadMoreOrders()}
                  accessibilityHint="Loads the next page of older store orders"
                />
              ) : (
                <Text style={{ color: colors.statusWarning, fontSize: 12, textAlign: 'center' }}>
                  More orders are reported by the server but no cursor was returned. Refresh the queue before continuing.
                </Text>
              )}
              <Text style={{ color: colors.textMuted, fontSize: 11, textAlign: 'center' }}>
                Search and counts apply only to pages loaded so far.
              </Text>
            </View>
          ) : undefined}
          renderItem={({ item }) => orderCard(item)}
        />
      </View>
    );
  };

  const renderOrderDetail = () => {
    if (!selected) return null;
    const o = selected;
    const st = String(o.status);
    const canReturn = ['admin', 'support'].includes(String(me?.role)) && st === 'RETURN_REQUESTED';
    return (
    <ScrollView style={{ flex: 1 }} refreshControl={refreshControl} contentContainerStyle={{ paddingHorizontal: space.md, paddingBottom: space.xl }}>
        <Press onPress={closeOrderDetail} accessibilityLabel="Back to orders" style={{ marginBottom: space.xs }}>
          <Text style={{ color: colors.accent, fontWeight: '600' }}>← Back to orders</Text>
        </Press>
        {st === 'PICKING' ? (
          <View style={{ marginBottom: space.sm, gap: 4 }}>
            {picklistLoading ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <ActivityIndicator size="small" color={colors.accent} />
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>Loading picker progress…</Text>
              </View>
            ) : picklistError ? (
              <View style={{ gap: 4 }}>
                <Text style={{ color: colors.statusError, fontSize: 12 }}>Picker progress unavailable: {picklistError}</Text>
                <Btn title="Retry progress" variant="ghost" compact onPress={() => setPicklistRetry((value) => value + 1)} />
              </View>
            ) : picklist?.items?.length ? (
              <Text style={{ color: colors.text, fontSize: 16, fontWeight: '800' }}>
                Picker progress {picklist.items.reduce((n: number, x: { pickedQty?: number }) => n + Number(x.pickedQty ?? 0), 0)}/{picklist.items.reduce((n: number, x: { quantity?: number }) => n + Number(x.quantity ?? 0), 0)} units
              </Text>
            ) : (
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>Picker progress is not available yet.</Text>
            )}
          </View>
        ) : null}
        <Card>
          <View style={styles.rowBetween}>
            <Text style={{ color: colors.text, fontWeight: '700', fontFamily: 'monospace' }}>{String(o.id)}</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <Pill label={statusLabel(st)} tone={toneOf(st)} />
            {(() => {
              const ageMin = st === 'PAYMENT_CONFIRMED' && o.createdAt
                ? Math.max(0, Math.round((now - Date.parse(o.createdAt)) / 60_000))
                : 0;
              const urgency = slaUrgency(ageMin, slaMinutes);
              return urgency.label ? <Pill label={urgency.label} tone={urgency.kind === 'over' ? 'error' : 'warning'} /> : null;
            })()}
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>{relativeTime(o.createdAt, now)}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={{ color: colors.textMuted }}>Items</Text>
            <Text style={{ color: colors.text, fontWeight: '600' }}>{(o.items ?? []).length}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={{ color: colors.textMuted }}>Total</Text>
            <Text style={{ color: colors.text, fontWeight: '600' }}>{paisa(o.totalPaisa ?? 0)}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={{ color: colors.textMuted }}>Buyer</Text>
            <Text style={{ color: colors.text, fontFamily: 'monospace' }}>{short(String(o.userId ?? '—'))}…</Text>
          </View>
          {o.deliveryNote ? (
            <View style={styles.detailRow}>
              <Text style={{ color: colors.textMuted }}>Note</Text>
              <Text style={{ color: colors.text, flex: 1, textAlign: 'right' }}>{String(o.deliveryNote)}</Text>
            </View>
          ) : null}
          {opsMutations && canAcceptStoreOrder(me?.role) && st === 'PAYMENT_CONFIRMED' ? (
            <View style={{ marginTop: space.sm }}>
              <Btn title={t(locale, 'acceptOrder')} disabled={degraded || ordersReadAvailability !== 'available'} loading={busy === `accept:${o.id}`} onPress={() => void accept(String(o.id))} />
            </View>
          ) : null}
          {opsMutations && ['STORE_ACCEPTED', 'PICKING', 'PACKING'].includes(st) ? (
            <View style={{ marginTop: space.sm, padding: space.sm, borderRadius: radius.md, backgroundColor: colors.surfaceLow }}>
              <Text style={{ color: colors.text, fontWeight: '600', fontSize: 13 }}>
                {st === 'STORE_ACCEPTED' ? 'Waiting for picker' : st === 'PICKING' ? 'Picking in progress' : 'Packing in progress'}
              </Text>
              <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 3, lineHeight: 18 }}>
                Floor work is completed in the dedicated Picker/Packer app. This console shows progress but does not edit picking or packing.
              </Text>
            </View>
          ) : null}
          {st === 'PACKED' && opsMutations ? (
            <View style={{ marginTop: space.sm }}>
              <Btn
                title={t(locale, 'openDispatch')}
                onPress={() => {
                  closeOrderDetail();
                  setTab('more');
                  setMoreView('dispatch');
                }}
              />
            </View>
          ) : null}
          {canReturn ? (
            <View style={{ marginTop: space.sm }}>
              <Btn
                title="Complete return"
                variant="danger"
                loading={busy === `return:${o.id}`}
                onPress={() =>
                  Alert.alert('Complete return?', 'Refunds the buyer and closes the return.', [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Complete',
                      style: 'destructive',
                      onPress: () => void completeReturn(String(o.id)),
                    },
                  ])
                }
                accessibilityHint="Refunds the buyer and closes the return"
              />
            </View>
          ) : null}
          {opsMutations && DECLINABLE_STATUSES.includes(st) ? (
            <View style={{ marginTop: space.sm }}>
              <Btn
                title={t(locale, 'decline')}
                variant="danger"
                loading={busy === `decline:${o.id}`}
                onPress={() =>
                  Alert.alert('Decline order?', 'Paid orders trigger auto-refund.', [
                    { text: 'Keep', style: 'cancel' },
                    {
                      text: 'Decline',
                      style: 'destructive',
                      onPress: () => void decline(String(o.id)),
                    },
                  ])
                }
                accessibilityHint="Cancels the order; paid orders refund automatically"
              />
            </View>
          ) : null}
        </Card>
        <SectionTitle>Items ({(o.items ?? []).length})</SectionTitle>
        {(o.items ?? []).map((it, idx) => {
          const p = products.find((x) => String(x.id) === String(it.productId));
          const inv = invFor(String(it.productId));
          const currentAvailable = confirmedAvailableForProduct(inventoryReadAvailability === 'available', String(it.productId), inventory);
          const lastConfirmedAvailable = typeof inv?.available === 'number' && Number.isFinite(inv.available) ? inv.available : null;
          const stockText = currentAvailable !== null
            ? String(currentAvailable)
            : inventoryReadAvailability === 'available'
              ? 'unavailable'
              : lastConfirmedAvailable !== null
                ? `last confirmed ${lastConfirmedAvailable}`
                : 'unavailable';
          return (
            <Card key={idx} style={{ marginBottom: space.xs }}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.text, fontWeight: '600' }}>{p?.name ?? it.name ?? short(String(it.productId))}</Text>
                  <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
                    × {it.quantity}
                    {p?.packSize ? ` · ${p.packSize}` : ''}
                    {it.substituteOfProductId ? ' · substitute' : ''} · stock {stockText}
                  </Text>
                </View>
                {st === 'PICKING' && !it.substituteOfProductId ? (
                  <Btn
                    title={t(locale, 'replace')}
                    variant="ghost"
                    compact
                    loading={replacingId === String(it.productId) && candidateLoading}
                    disabled={Boolean(substitutionBusy) || busy !== ''}
                    onPress={() => void loadSubs(String(o.id), String(it.productId))}
                  />
                ) : null}
              </View>
              {picklist?.items ? (() => {
                const pi = picklist.items.find((x: any) => x.productId === it.productId);
                if (!pi) return null;
                const progress = Number(pi.quantity) > 0
                  ? Math.min(100, Math.max(0, Number(pi.pickedQty ?? 0) / Number(pi.quantity) * 100))
                  : 0;
                return (
                  <View style={{ marginTop: 6 }} accessibilityLabel={`Picker progress ${pi.pickedQty} of ${pi.quantity} units`}>
                    <View style={styles.rowBetween}>
                      <Text style={{ color: colors.textMuted, fontSize: 12 }}>Picker progress</Text>
                      <Text style={{ color: colors.text, fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{pi.pickedQty}/{pi.quantity}</Text>
                    </View>
                    <View style={{ height: 6, marginTop: 5, borderRadius: 4, overflow: 'hidden', backgroundColor: colors.border }}>
                      <View style={{ height: 6, width: `${progress}%`, backgroundColor: colors.accent, borderRadius: 4 }} />
                    </View>
                  </View>
                );
              })() : st === 'PICKING' ? (
                <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 6 }}>Picker progress is unavailable. Refresh to retry.</Text>
              ) : null}
              {replacingId === String(it.productId) ? (
                <View style={{ marginTop: space.xs, gap: 6 }}>
                  {candidateLoading ? (
                    <Text accessibilityLiveRegion="polite" style={{ color: colors.textMuted, fontSize: 12 }}>{t(locale, 'wait')}</Text>
                  ) : candidateError ? (
                    <>
                      <Text accessibilityLiveRegion="polite" style={{ color: colors.statusError, fontSize: 12 }}>{t(locale, 'subCandidatesFailed')}</Text>
                      <Btn title={t(locale, 'retry')} compact variant="soft" onPress={() => void loadSubs(String(o.id), String(it.productId))} />
                    </>
                  ) : candidates.length === 0 ? (
                    <Text style={{ color: colors.textMuted, fontSize: 12 }}>{t(locale, 'subCandidatesEmpty')}</Text>
                  ) : (
                    candidates.slice(0, 5).map((c) => (
                      <Btn
                        key={c.productId}
                        title={`${c.name ?? short(c.productId)} · ${paisa(c.pricePaisa)}`}
                        variant="soft"
                        compact
                        loading={substitutionBusy === `sub:${it.productId}:${c.productId}`}
                        disabled={Boolean(substitutionBusy) || busy !== ''}
                        onPress={() =>
                          Alert.alert(t(locale, 'replaceTitle'), `${c.name ?? short(c.productId)} · ${paisa(c.pricePaisa)}\n${t(locale, 'subTotalUnchanged')}`, [
                            { text: 'Cancel', style: 'cancel' },
                            {
                              text: t(locale, 'replace'),
                              onPress: () => void applySub(String(o.id), String(it.productId), c.productId, candidateVersion),
                            },
                          ])
                        }
                      />
                    ))
                  )}
                </View>
              ) : null}
            </Card>
          );
        })}
        <SectionTitle>Timeline</SectionTitle>
        <Card>
          {timelineLoading ? (
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
              <ActivityIndicator color={colors.accent} />
              <Text style={{ color: colors.textMuted }}>Loading events…</Text>
            </View>
          ) : timelineError ? (
            <View style={{ gap: space.xs }}>
              <Text accessibilityLiveRegion="polite" style={{ color: colors.statusError, fontSize: 12 }}>{t(locale, 'timelineFailed')}</Text>
              <Btn title={t(locale, 'retry')} variant="soft" compact onPress={() => void openTimeline(o)} />
            </View>
          ) : timeline && timeline.events.length > 0 ? (
            timeline.events.map((ev, idx) => (
              <View key={idx} style={styles.detailRow}>
                <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
                  {statusLabel(String(ev.fromStatus))} → {statusLabel(String(ev.toStatus))}
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>{relativeTime(String(ev.createdAt ?? ''), now)}</Text>
              </View>
            ))
          ) : timeline ? (
            <Text style={{ color: colors.textMuted, fontSize: 13 }}>{t(locale, 'timelineEmpty')}</Text>
          ) : (
            <Btn title={t(locale, 'retry')} variant="soft" compact onPress={() => void openTimeline(o)} />
          )}
        </Card>
      </ScrollView>
    );
  };

  const renderDispatch = () => (
    <ScrollView style={{ flex: 1 }} refreshControl={refreshControl} contentContainerStyle={{ paddingBottom: space.xl }}>
      {staleDataNotice}
      <SectionTitle>{opsReadAvailability.riderLoads === 'unavailable' ? 'Rider loads · unavailable' : `Rider loads (${riderLoads.length})`}</SectionTitle>
      {opsReadAvailability.riderLoads === 'unavailable' ? (
        <Empty icon="alert-circle" title="Rider availability unavailable" sub="Refresh to retry. No online/offline conclusion can be made from this failed read." />
      ) : riderLoads.length === 0 ? (
        <Empty icon="truck" title="No riders online" sub="Riders appear when they ping location" />
      ) : (
        riderLoads.map((r) => (
          <Card key={r.riderId} style={{ marginBottom: space.xs }}>
            <View style={styles.rowBetween}>
              <Text style={{ color: colors.text, fontFamily: 'monospace', fontWeight: '600' }}>{short(r.riderId)}…</Text>
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                {r.active} active{r.distanceKm != null ? ` · ${r.distanceKm} km` : ''}
                {r.vehicleType ? ` · ${r.vehicleType}` : ''}
              </Text>
            </View>
          </Card>
        ))
      )}
      <View style={styles.rowBetween}>
        <SectionTitle>{opsReadAvailability.dispatchQueue === 'unavailable' ? 'Dispatch queue · unavailable' : `Dispatch queue (${dispatchQueue.length})`}</SectionTitle>
        <Btn
          title="Auto-assign"
          variant="soft"
          compact
          loading={busy === 'auto-assign'}
          disabled={dispatchQueue.length === 0 || opsReadAvailability.dispatchQueue !== 'available' || degraded}
          onPress={() =>
            Alert.alert('Auto-assign?', 'Assigns packed orders in the queue to riders.', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Assign', onPress: () => void autoAssign() },
            ])
          }
        />
      </View>
      {opsReadAvailability.dispatchQueue === 'unavailable' ? (
        <Empty icon="alert-circle" title="Dispatch queue unavailable" sub="Refresh to retry. Do not treat this as an empty dispatch queue." />
      ) : dispatchQueue.length === 0 ? (
        <Empty icon="truck" title="Empty queue" sub="Pack orders first, then dispatch" />
      ) : (
        dispatchQueue.map((q) => {
          const st = String(q.status);
          const rider = q.assignment?.riderId ? short(String(q.assignment.riderId)) : null;
          return (
            <Card key={String(q.id)} style={{ marginBottom: space.xs }}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={{ color: colors.text, fontFamily: 'monospace', fontWeight: '600' }}>{short(String(q.id))}…</Text>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    <Pill label={statusLabel(st)} tone={toneOf(st)} />
                    {rider ? <Text style={{ color: colors.textMuted, fontSize: 12 }}>rider {rider}</Text> : null}
                  </View>
                </View>
          {opsMutations && st === 'PACKED' ? (
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    <Btn
                      title="Offer"
                      variant="ghost"
                      compact
                      loading={busy === `offer:${q.id}`}
                      onPress={() => void offerOrder(String(q.id))}
                    />
                    <Btn
                      title="Dispatch"
                      compact
                      loading={busy === `dispatch:${q.id}`}
                      onPress={() => void dispatchOrder(String(q.id))}
                    />
                  </View>
                ) : null}
              </View>
            </Card>
          );
        })
      )}

      {opsMutations && pickupHandoverEnabled && canIssuePickupHandover(me?.role) ? (
        <>
          <SectionTitle>{t(locale, 'pickupHandoverTitle')}</SectionTitle>
          {orders.filter((o) => String(o.status) === 'ASSIGNED').length === 0 ? (
            <Text style={{ color: colors.textMuted, fontSize: 12, marginBottom: space.sm }}>
              {t(locale, 'pickupHandoverEmpty')} {t(locale, 'pickupHandoverHint')}
            </Text>
          ) : (
            orders
              .filter((o) => String(o.status) === 'ASSIGNED')
              .map((o) => {
                const id = String(o.id);
                const issued = pickupHandoverCodes[id];
                const activeCode = isPickupHandoverDisplayCodeActive(issued, now);
                return (
                  <Card key={id} style={{ marginBottom: space.xs }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text style={{ color: colors.text, fontFamily: 'monospace', fontWeight: '700' }}>
                          Order {short(id)}…
                        </Text>
                        <Pill label={t(locale, 'pickupHandoverAssigned')} tone="success" />
                        {activeCode && issued ? (
                          <>
                            <Text
                              selectable
                              accessibilityLabel={t(locale, 'pickupHandoverCodeLabel')}
                              style={{ color: colors.text, fontSize: 20, fontWeight: '800', letterSpacing: 3 }}
                            >
                              {issued.code}
                            </Text>
                            <Text style={{ color: colors.textMuted, fontSize: 11 }}>
                              {t(locale, 'pickupHandoverExpires')} {new Date(issued.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. {t(locale, 'pickupHandoverInstruction')}
                            </Text>
                          </>
                        ) : issued ? (
                          <Text style={{ color: colors.statusWarning, fontSize: 11 }}>{t(locale, 'pickupHandoverExpired')}</Text>
                        ) : (
                          <Text style={{ color: colors.textMuted, fontSize: 11 }}>{t(locale, 'pickupHandoverHint')}</Text>
                        )}
                      </View>
                      <Btn
                        title={activeCode ? t(locale, 'pickupHandoverIssued') : issued ? t(locale, 'pickupHandoverNew') : t(locale, 'pickupHandoverIssue')}
                        compact
                        testID={`pickup-handover-${short(id)}`}
                        accessibilityLabel={`${t(locale, 'pickupHandoverIssue')} · ${short(id)}`}
                        variant={activeCode ? 'ghost' : 'soft'}
                        disabled={Boolean(activeCode) || degraded}
                        loading={busy === `handover:${id}`}
                        onPress={() => void issuePickupHandover(id)}
                      />
                    </View>
                  </Card>
                );
              })
          )}
        </>
      ) : null}
    </ScrollView>
  );

  const stockFilterLabel = (f: 'all' | 'low' | 'out') => (f === 'low' ? 'Low stock' : f === 'out' ? 'Out of stock' : 'All');
  const invCount = filteredProducts.length;

  const renderInventory = () => (
    <View style={styles.flex}>
      <View style={{ paddingHorizontal: space.md, paddingTop: space.sm, gap: space.xs }}>
        <Text style={{ color: colors.text, fontSize: 20, fontWeight: '800', letterSpacing: -0.3 }} accessibilityRole="header">
          Inventory
        </Text>
        <Text style={{ color: colors.textMuted, fontSize: 12 }}>
          {storeLabel}{store?.location ? ` · ${store.location}` : ''} · {invCount} product{invCount === 1 ? '' : 's'}
        </Text>
        {staleDataNotice}
        {inventoryReadNotice}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
          <TextInput
            style={[styles.input, { flex: 1, color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
            value={productQuery}
            onChangeText={setProductQuery}
            placeholder="Search products, SKU or barcode"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="Search inventory"
            testID="inv-search"
            autoCapitalize="none"
          />
          {productQuery ? (
            <Btn title="Clear" variant="ghost" compact onPress={() => setProductQuery('')} accessibilityLabel="Clear inventory search" />
          ) : null}
          <Btn
            title="Scan"
            compact
            variant="soft"
            icon="camera"
            onPress={() => {
              if (camPermission?.granted) { setCameraOn(true); return; }
              void requestCamPermission().then((permission) => {
                if (permission.granted) setCameraOn(true);
                else setScanResult(t(locale, 'cameraDenied'));
              }).catch(() => setScanResult(t(locale, 'cameraFailed')));
            }}
            accessibilityLabel="Scan barcode"
            accessibilityHint="Opens the camera to scan a GS1 barcode"
            testID="inv-camera"
          />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <TextInput
              style={[styles.input, { flex: 1, minWidth: 100, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
              value={scanBarcode}
              onChangeText={(v) => { scanRequestId.current += 1; setScanBarcode(v); setScanResult(''); setScanHit(null); }}
              placeholder={t(locale, 'barcodeLookup')}
              placeholderTextColor={colors.textMuted}
              accessibilityLabel={t(locale, 'barcodeLookup')}
              testID="inv-barcode"
              keyboardType="numeric"
            />
            <Btn title={t(locale, 'barcodeFind')} compact variant="soft" disabled={!scanBarcode.trim()} onPress={() => resolveScan(scanBarcode)} />
            {scanResult ? <Text accessibilityLiveRegion="polite" style={{ color: colors.text, fontSize: 12, fontWeight: '600' }}>{scanResult}</Text> : null}
            {scanHit ? (
              <Btn
                title="Adjust"
                compact
                variant="soft"
                disabled={inventoryReadAvailability !== 'available'}
                onPress={() => setAdjustTarget(scanHit)}
                accessibilityLabel={inventoryReadAvailability === 'available' ? `Adjust stock for ${scanHit.name}` : `Stock adjustment unavailable for ${scanHit.name} until stock is confirmed`}
              />
            ) : null}
          </View>
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 2 }}>
          {(['all', 'low', 'out'] as const).map((f) => (
            <Press
              key={f}
              onPress={() => setStockFilter(f)}
              disabled={f !== 'all' && inventoryReadAvailability !== 'available'}
              accessibilityRole="button"
              accessibilityState={{ selected: (inventoryReadAvailability === 'available' ? stockFilter : 'all') === f, disabled: f !== 'all' && inventoryReadAvailability !== 'available' }}
              accessibilityLabel={stockFilterLabel(f)}
              style={{
                borderRadius: radius.full,
                borderWidth: 1,
                borderColor: (inventoryReadAvailability === 'available' ? stockFilter : 'all') === f ? colors.accent : colors.border,
                backgroundColor: (inventoryReadAvailability === 'available' ? stockFilter : 'all') === f ? colors.accent : colors.surface,
                paddingHorizontal: 12,
                paddingVertical: 6,
                minHeight: 48,
                justifyContent: 'center',
              }}
            >
              <Text style={{ color: (inventoryReadAvailability === 'available' ? stockFilter : 'all') === f ? colors.textOnAccentPrimary : colors.textSecondary, fontWeight: '600', fontSize: 12 }}>
                {stockFilterLabel(f)}
              </Text>
            </Press>
          ))}
          <View style={{ flex: 1 }} />
          <Btn
            title={countMode ? 'Stock count · on' : 'Stock count'}
            variant={countMode ? 'primary' : 'soft'}
            compact
            disabled={inventoryReadAvailability !== 'available' || degraded}
            onPress={() => { setCountMode(!countMode); if (countMode) setCountDraft({}); }}
            accessibilityHint="Type shelf counts; blank lines stay unchanged when posted"
          />
        </View>
        {countMode ? (
          <Btn
            title={(() => {
              const total = Object.values(countDraft).filter((v) => v !== '').length;
              return total > 50 ? `Post next 50 of ${total}` : `Post count (${total})`;
            })()}
            variant="soft"
            compact
            loading={busy === 'count-post'}
            disabled={inventoryReadAvailability !== 'available' || degraded || busy !== ''}
            onPress={() => {
              const sid = storeId;
              const requestGeneration = loadRequestId.current;
              const stockScopeGeneration = detailGeneration;
              const allLines = Object.entries(countDraft)
                .filter(([, v]) => v !== '')
                .map(([productId, v]) => ({ productId, countedQty: Number(v) }))
                .sort((a, b) => a.productId.localeCompare(b.productId));
              if (!allLines.length) { say('Type a counted qty first — blank lines stay unchanged', 'warning'); return; }
              const lines = allLines.slice(0, 50);
              const remainingCount = allLines.length - lines.length;
              if (lines.some((line) => !Number.isSafeInteger(line.countedQty) || line.countedQty < 0)) {
                say('Every count must be a whole number at or above zero', 'warning');
                return;
              }
              Alert.alert('Post count?', `Posts ${lines.length} line(s). ${remainingCount ? `${remainingCount} additional line(s) will remain in this draft.` : 'Uncounted lines stay as they are.'}`, [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Post',
                  onPress: () => void run('count-post', async () => {
                    if (stockScopeGeneration !== detailScopeRef.current || requestGeneration !== loadRequestId.current) {
                      throw new Error('Store or stock snapshot changed — reopen stock count before posting');
                    }
                    const scope = JSON.stringify(['count', sid, lines]);
                    const r = await runIdempotentMutation(stockMutationAttempts, scope, (idempotencyKey) =>
                      api.postInventoryCount(sid, lines, { idempotencyKey }),
                    );
                    if (!r) return 'This stock count is already being submitted';
                    if (stockScopeGeneration !== detailScopeRef.current) {
                      return 'Stock count saved for the previous store · refresh the current store before continuing';
                    }
                    const postedIds = new Set(lines.map((line) => line.productId));
                    if (remainingCount === 0) {
                      setCountDraft({});
                      setCountMode(false);
                    } else {
                      setCountDraft((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => !postedIds.has(id))));
                    }
                    void load({ quiet: true });
                    return `Count posted for ${r.counted} line(s)${remainingCount ? `; ${remainingCount} line(s) remain in the draft` : ''}`;
                  }, 'inventory'),
                },
              ]);
            }}
          />
        ) : null}
      </View>
      <FlatList
        data={filteredProducts}
        keyExtractor={(p) => String(p.id)}
        contentContainerStyle={{ padding: space.md, paddingBottom: space.xl }}
        refreshControl={refreshControl}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          loading ? (
            <SkeletonList rows={4} />
          ) : inventoryReadAvailability !== 'available' ? (
            <Empty icon="list" title="Stock levels unavailable" sub="Product names may still be shown, but stock cannot be confirmed. Retry refresh." />
          ) : degraded ? (
            <Empty icon="list" title="Couldn't load inventory" sub="Pull to refresh when you're back online" />
          ) : productQuery.trim() ? (
            <View style={{ gap: space.xs }}>
              <Empty icon="search" title="No products found" sub={`No matches for "${productQuery.trim()}".`} />
              <Btn title={t(locale, 'clearFilters')} variant="soft" onPress={() => { setProductQuery(''); setStockFilter('all'); }} />
            </View>
          ) : stockFilter === 'low' ? (
            <Empty icon="check-circle" title="No confirmed low-stock products" sub="Products with unknown stock are not included in this filter." />
          ) : stockFilter === 'out' ? (
            <Empty icon="check-circle" title="No confirmed out-of-stock products" sub="Products with unknown stock are not included in this filter." />
          ) : (
            <Empty icon="list" title="No inventory available" sub="Pull to refresh" />
          )
        }
        renderItem={({ item }) => {
          const inv = invFor(String(item.id));
          const snapshotAvailable = inventoryReadAvailability === 'available';
          const avail = confirmedAvailableForProduct(snapshotAvailable, String(item.id), inventory);
          const stockConfirmed = snapshotAvailable && avail !== null;
          const reserved = typeof inv?.reserved === 'number' && Number.isFinite(inv.reserved) ? inv.reserved : null;
          const stockLabel = stockConfirmed ? (avail <= 0 ? 'Out of stock' : avail <= LOW_STOCK_QTY ? 'Low stock' : 'In stock') : snapshotAvailable ? 'Stock data unavailable' : inv ? 'Last confirmed' : 'Unavailable';
          const tone: Tone = stockConfirmed ? (avail <= 0 ? 'error' : avail <= LOW_STOCK_QTY ? 'warning' : 'neutral') : 'warning';
          return (
            <Press
              onPress={() => { if (!countMode && stockConfirmed) setAdjustTarget(item); }}
              disabled={countMode || !stockConfirmed || degraded}
              accessibilityRole={countMode || !stockConfirmed ? 'none' : 'button'}
              accessibilityLabel={countMode
                ? `${item.name}, ${stockLabel}, enter physical count below`
                : stockConfirmed
                  ? `${item.name}, ${item.brand ?? ''} ${item.packSize ?? ''}, stock ${avail} units, ${stockLabel}`
                  : `${item.name}, ${stockLabel}${inv ? `, last confirmed ${avail} units` : ''}`}
              accessibilityHint={countMode ? 'Enter the observed shelf quantity in the count field' : stockConfirmed ? 'Opens stock adjustment' : 'Refresh inventory before stock adjustment'}
              testID={`inv-row-${item.id}`}
              style={{
                paddingVertical: 10,
                borderBottomWidth: StyleSheet.hairlineWidth,
                borderBottomColor: colors.border,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
              }}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ color: colors.text, fontWeight: '700', fontSize: 14 }}>
                  {item.name}
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                  {[item.brand, item.packSize].filter(Boolean).join(' · ')}
                </Text>
                {item.location || item.barcode ? (
                  <Text style={{ color: colors.textMuted, fontSize: 11 }}>
                    {[item.location ? `Shelf ${item.location}` : '', item.barcode ? `Barcode ${item.barcode}` : ''].filter(Boolean).join(' · ')}
                  </Text>
                ) : null}
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                  {item.pricePaisa != null ? paisa(item.pricePaisa) : '—'}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2, flexWrap: 'wrap' }}>
                  <Text style={{ color: colors.text, fontWeight: '600', fontSize: 13 }}>
                    {stockConfirmed ? `${avail} units${reserved !== null && reserved > 0 ? ` · ${reserved} reserved` : ''}` : inv && typeof inv.available === 'number' && Number.isFinite(inv.available) ? `Last confirmed ${inv.available} units` : snapshotAvailable ? 'Stock data unavailable' : inv ? 'Last confirmed stock unavailable' : 'Stock unavailable'}
                  </Text>
                  <Pill label={stockLabel} tone={tone} />
                </View>
                {countMode ? (
                  <TextInput
                    style={[styles.input, { width: 96, textAlign: 'right', borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md, marginTop: 4 }]}
                    value={countDraft[String(item.id)] ?? ''}
                    onChangeText={(v) => setCountDraft((d) => ({ ...d, [String(item.id)]: v.replace(/[^0-9]/g, '') }))}
                    placeholder="counted"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="numeric"
                    accessibilityLabel={`Counted quantity for ${item.name}`}
                    testID={`inv-count-${item.id}`}
                  />
                ) : null}
              </View>
              {!countMode ? (
                <Text style={{ color: colors.accent, fontWeight: '600', fontSize: 12 }}>Adjust</Text>
              ) : null}
            </Press>
          );
        }}
      />
      <Modal visible={adjustTarget != null} animationType="slide" transparent onRequestClose={() => setAdjustTarget(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: colors.surface, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: space.md, paddingBottom: space.xl + insets.bottom }}>
            {adjustTarget ? (
              <>
                <Text style={{ color: colors.text, fontWeight: '800', fontSize: 16 }}>{adjustTarget.name}</Text>
                <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 2 }}>
                  Current: {confirmedAvailableForProduct(true, String(adjustTarget.id), inventory) === null ? 'Unavailable' : `${confirmedAvailableForProduct(true, String(adjustTarget.id), inventory)} units`}
                </Text>
                <View style={{ flexDirection: 'row', gap: 6, marginTop: space.sm }}>
                  {(['add', 'remove', 'set'] as const).map((m) => (
                    <Press
                      key={m}
                      onPress={() => setAdjustMode(m)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: adjustMode === m }}
                      accessibilityLabel={m === 'add' ? 'Add stock' : m === 'remove' ? 'Remove stock' : 'Set exact quantity'}
                      style={{
                        borderRadius: radius.full,
                        borderWidth: 1,
                        borderColor: adjustMode === m ? colors.accent : colors.border,
                        backgroundColor: adjustMode === m ? colors.accent : colors.surface,
                        paddingHorizontal: 12,
                        paddingVertical: 6,
                        minHeight: 48,
                        justifyContent: 'center',
                      }}
                    >
                      <Text style={{ color: adjustMode === m ? colors.textOnAccentPrimary : colors.textSecondary, fontWeight: '600', fontSize: 12 }}>
                        {m === 'add' ? 'Add' : m === 'remove' ? 'Remove' : 'Set'}
                      </Text>
                    </Press>
                  ))}
                </View>
                <TextInput
                  style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md, marginTop: space.sm }]}
                  value={adjustQty}
                  onChangeText={(v) => setAdjustQty(v.replace(/[^0-9]/g, ''))}
                  placeholder="Quantity"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="numeric"
                  accessibilityLabel={`Quantity to ${adjustMode}`}
                  testID="adjust-qty"
                />
                {adjustMode === 'add' ? (
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: space.xs }}>
                    <View style={{ flex: 1 }}>
                      <Btn
                        title="+10"
                        variant="soft"
                        compact
                        loading={busy === `restock:${String(adjustTarget.id)}:10`}
                        disabled={degraded || inventoryReadAvailability !== 'available' || busy !== ''}
                        onPress={() => Alert.alert('Restock +10 units?', `Add 10 units of ${adjustTarget.name} to this store?`, [
                          { text: 'Cancel', style: 'cancel' },
                          { text: 'Restock +10', onPress: () => void restock(String(adjustTarget.id), 10) },
                        ])}
                        accessibilityLabel={`Restock 10 units of ${adjustTarget.name}`}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Btn
                        title="+50"
                        variant="soft"
                        compact
                        loading={busy === `restock:${String(adjustTarget.id)}:50`}
                        disabled={degraded || inventoryReadAvailability !== 'available' || busy !== ''}
                        onPress={() => Alert.alert('Restock +50 units?', `Add 50 units of ${adjustTarget.name} to this store?`, [
                          { text: 'Cancel', style: 'cancel' },
                          { text: 'Restock +50', onPress: () => void restock(String(adjustTarget.id), 50) },
                        ])}
                        accessibilityLabel={`Restock 50 units of ${adjustTarget.name}`}
                      />
                    </View>
                  </View>
                ) : null}
                <View style={{ flexDirection: 'row', gap: 8, marginTop: space.sm }}>
                  <View style={{ flex: 1 }}>
                    <Btn title="Cancel" variant="ghost" onPress={() => { setAdjustTarget(null); setAdjustQty(''); }} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Btn
                      title="Save"
                      loading={busy === 'adjust-stock'}
                      disabled={degraded || inventoryReadAvailability !== 'available' || confirmedAvailableForProduct(true, String(adjustTarget.id), inventory) === null || confirmedReservedForProduct(true, String(adjustTarget.id), inventory) === null || busy !== '' || adjustQty === ''}
                      onPress={() => {
                        const qty = Number(adjustQty);
                        if (!Number.isSafeInteger(qty) || qty < 0 || (!qty && adjustMode !== 'set')) { say('Enter a valid whole-number quantity', 'warning'); return; }
                        const cur = confirmedAvailableForProduct(true, String(adjustTarget.id), inventory);
                        if (cur === null) { say('Current stock is unavailable — refresh before adjusting', 'warning'); return; }
                        const reserved = confirmedReservedForProduct(true, String(adjustTarget.id), inventory);
                        if (reserved === null) { say('Reserved stock is unavailable — refresh before adjusting', 'warning'); return; }
                        const nextQty = adjustMode === 'add' ? cur + qty : adjustMode === 'remove' ? Math.max(0, cur - qty) : qty;
                        void run('adjust-stock', async () => {
                          const sid = storeId;
                          const stockScopeGeneration = detailGeneration;
                          if (stockScopeGeneration !== detailScopeRef.current) return 'Store changed — reopen inventory before adjusting';
                          const lines = [{ productId: String(adjustTarget.id), countedQty: nextQty + reserved }];
                          const scope = JSON.stringify(['count', sid, lines]);
                          // countLines treats countedQty as physical on-hand and subtracts reserved.
                          const result = await runIdempotentMutation(stockMutationAttempts, scope, (idempotencyKey) =>
                            api.postInventoryCount(sid, lines, { idempotencyKey }),
                          );
                          if (!result) return 'This stock count is already being submitted';
                          if (stockScopeGeneration !== detailScopeRef.current) {
                            return 'Stock update saved for the previous store · refresh the current store before continuing';
                          }
                          setAdjustTarget(null);
                          setAdjustQty('');
                          void load({ quiet: true });
                          return `Stock updated · ${adjustTarget.name} → ${nextQty} units`;
                        }, 'inventory');
                      }}
                    />
                  </View>
                </View>
              </>
            ) : null}
          </View>
        </View>
      </Modal>
      <Modal visible={cameraOn} animationType="slide" onRequestClose={() => setCameraOn(false)}>
        <View style={{ flex: 1, backgroundColor: '#000' }}>
          <CameraView
            style={{ flex: 1 }}
            barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39', 'qr', 'itf14'] }}
            onBarcodeScanned={({ data }) => {
              const code = String(data ?? '').trim();
              if (!code || code === lastScannedRef.current) return;
              lastScannedRef.current = code;
              setScanBarcode(code);
              setCameraOn(false);
              resolveScan(code);
            }}
          />
          <View style={{ position: 'absolute', bottom: 40, left: 0, right: 0, alignItems: 'center', gap: 8 }}>
            <Text style={{ color: '#fff', fontSize: 13 }}>Point at the GS1 barcode</Text>
            <Btn title="Close camera" variant="soft" compact onPress={() => setCameraOn(false)} />
          </View>
        </View>
      </Modal>
    </View>
  );

  // Catalog is read-only this phase: browse/search/details from existing
  // endpoints. No Add/Edit/price/availability mutation — backend has no
  // product write API yet (SPEC "still not built").
  const renderCatalog = () => {
    const catalogAll = catalogProducts;
    return (
    <View style={styles.flex}>
      <View style={{ paddingHorizontal: space.md, paddingTop: space.sm, gap: space.xs }}>
        <Text style={{ color: colors.text, fontSize: 20, fontWeight: '800', letterSpacing: -0.3 }} accessibilityRole="header">
          Catalog
        </Text>
        <Text style={{ color: colors.textMuted, fontSize: 12 }}>
          Browse store products · {catalogAll.length} product{catalogAll.length === 1 ? '' : 's'}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
          <TextInput
            style={[styles.input, { flex: 1, color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
            value={catalogQuery}
            onChangeText={setCatalogQuery}
            placeholder="Search products, brands or SKU"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="Search catalog"
            testID="catalog-search"
          />
          {catalogQuery ? (
            <Btn title="Clear" variant="ghost" compact onPress={() => setCatalogQuery('')} accessibilityLabel="Clear catalog search" />
          ) : null}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginTop: 2, paddingBottom: 2 }}>
          {(['', ...catalogCategories] as string[]).map((c) => (
            <Press
              key={c || 'all'}
              onPress={() => setCatalogCategory(c)}
              accessibilityRole="button"
              accessibilityState={{ selected: catalogCategory === c }}
              accessibilityLabel={c ? `Category ${c}` : 'All categories'}
              style={{
                borderRadius: radius.full,
                borderWidth: 1,
                borderColor: catalogCategory === c ? colors.accent : colors.border,
                backgroundColor: catalogCategory === c ? colors.accent : colors.surface,
                paddingHorizontal: 12,
                paddingVertical: 6,
                minHeight: 48,
                justifyContent: 'center',
              }}
            >
              <Text style={{ color: catalogCategory === c ? colors.textOnAccentPrimary : colors.textSecondary, fontWeight: '600', fontSize: 12 }}>
                {c || 'All'}
              </Text>
            </Press>
          ))}
        </ScrollView>
      </View>
      <FlatList
        data={catalogFiltered}
        keyExtractor={(p) => String(p.id)}
        contentContainerStyle={{ padding: space.md, paddingBottom: space.xl }}
        refreshControl={refreshControl}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          loading ? (
            <SkeletonList rows={4} />
          ) : degraded ? (
            <Empty icon="shopping-bag" title="Couldn't load products" sub="Pull to refresh when you're back online" />
          ) : catalogQuery.trim() && catalogCategory ? (
            <Empty icon="search" title="No products found" sub={`No matches for "${catalogQuery.trim()}" in ${catalogCategory}. Clear search or pick another category.`} />
          ) : catalogQuery.trim() ? (
            <Empty icon="search" title="No products found" sub={`No matches for "${catalogQuery.trim()}". Try a different name, brand or SKU.`} />
          ) : catalogCategory ? (
            <Empty icon="shopping-bag" title="No products in this category" sub={`Nothing in ${catalogCategory}. Choose another category.`} />
          ) : (
            <Empty icon="shopping-bag" title="No products available" sub="Pull to refresh" />
          )
        }
        renderItem={({ item }) => {
          const avail = invFor(String(item.id))?.available ?? item.available ?? null;
          const availLabel = avail == null ? 'Not tracked' : avail <= 0 ? 'Out of stock' : 'Available';
          const availTone: Tone = avail == null ? 'neutral' : avail <= 0 ? 'error' : 'neutral';
          return (
            <Press
              onPress={() => setCatalogSelected(item)}
              accessibilityRole="button"
              accessibilityLabel={`${item.name}, ${item.brand ?? ''} ${item.packSize ?? ''}, ${item.pricePaisa != null ? paisa(item.pricePaisa) : 'no price'}, ${availLabel}`}
              accessibilityHint="Opens product details"
              testID={`catalog-product-${item.id}`}
              style={{
                paddingVertical: 10,
                borderBottomWidth: StyleSheet.hairlineWidth,
                borderBottomColor: colors.border,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
              }}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ color: colors.text, fontWeight: '700', fontSize: 14 }} numberOfLines={2}>
                  {item.name}
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: 12 }} numberOfLines={1}>
                  {[item.brand, item.packSize, item.category].filter(Boolean).join(' · ') || 'No details on file'}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                  <Text style={{ color: colors.text, fontWeight: '700', fontSize: 14 }}>
                    {item.pricePaisa != null ? paisa(item.pricePaisa) : '—'}
                  </Text>
                  <Pill label={availLabel} tone={availTone} />
                </View>
              </View>
              <Feather name="chevron-right" size={16} color={colors.textMuted} />
            </Press>
          );
        }}
      />
      <Modal visible={catalogSelected != null} animationType="slide" onRequestClose={() => setCatalogSelected(null)}>
        <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ padding: space.md, paddingTop: 48 }}>
          {catalogSelected
            ? (() => {
                const p = catalogSelected;
                const inv = invFor(String(p.id));
                const avail = inv?.available ?? p.available ?? null;
                const availText = avail == null ? 'Not tracked' : avail <= 0 ? 'Out of stock' : 'Available';
                const row = (label: string, value: string) => (
                  <View style={styles.rowBetween} key={label}>
                    <Text style={{ color: colors.textMuted, fontSize: 13 }}>{label}</Text>
                    <Text style={{ color: colors.text, fontWeight: '600', fontSize: 13, flex: 1, textAlign: 'right' }}>{value}</Text>
                  </View>
                );
                return (
                  <>
                    <Text style={{ color: colors.text, fontSize: 20, fontWeight: '800' }}>{p.name}</Text>
                    <Text style={{ color: colors.textMuted, marginTop: 4 }}>
                      {[p.brand, p.packSize, p.unit].filter(Boolean).join(' · ') || 'No pack details on file'}
                    </Text>
                    <Card style={{ marginTop: space.md, gap: 8 }}>
                      {row('Price', p.pricePaisa != null ? paisa(p.pricePaisa) : '—')}
                      {row('Category', p.category ?? '—')}
                      {row('Availability', availText)}
                      {(() => {
                        const barcode = (p as unknown as { barcode?: string | null }).barcode;
                        const shelf = (p as unknown as { location?: string | null }).location;
                        return (
                          <>
                            {barcode ? row('Barcode', barcode) : null}
                            {shelf ? row('Shelf', shelf) : null}
                          </>
                        );
                      })()}
                    </Card>
                  </>
                );
              })()
            : null}
          <Btn title="Close" variant="ghost" onPress={() => setCatalogSelected(null)} style={{ marginTop: space.sm }} />
        </ScrollView>
      </Modal>
    </View>
    );
  };

  const renderSupply = () => {
    if (supplyAvailable === false) {
      return (
        <ScrollView refreshControl={refreshControl} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}>
          <Empty icon="box" title="Not available" sub="Available on partner web" />
        </ScrollView>
      );
    }
    return (
      <ScrollView style={{ flex: 1 }} refreshControl={refreshControl} contentContainerStyle={{ padding: space.md, paddingBottom: space.xl }}>
        <SectionTitle>Supply orders ({supplyOrders.length})</SectionTitle>
        {loading && supplyOrders.length === 0 ? (
          <SkeletonList rows={3} />
        ) : supplyOrders.length === 0 ? (
          <Empty icon="box" title="No supply orders" sub="Pull to refresh" />
        ) : (
          supplyOrders.map((s) => (
            <Card key={s.id} style={{ marginBottom: space.xs }}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={{ color: colors.text, fontFamily: 'monospace', fontWeight: '600' }}>
                    {short(String(s.id))}…
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                    <Pill label={statusLabel(s.status)} tone={toneOf(s.status)} />
                    <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                      {new Date(s.createdAt).toLocaleDateString('en-IN')}
                    </Text>
                  </View>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={{ color: colors.text, fontWeight: '700' }}>{paisa(s.netPaisa)}</Text>
                  <Text style={{ color: colors.textMuted, fontSize: 11 }}>net · gross {paisa(s.grossPaisa)}</Text>
                </View>
              </View>
            </Card>
          ))
        )}
      </ScrollView>
    );
  };

  const renderStatements = () => {
    if (statementsAvailable === false) {
      return (
        <ScrollView refreshControl={refreshControl} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}>
          <Empty icon="file-text" title="Not available" sub="Available on partner web" />
        </ScrollView>
      );
    }
    return (
      <ScrollView style={{ flex: 1 }} refreshControl={refreshControl} contentContainerStyle={{ padding: space.md, paddingBottom: space.xl }}>
        <SectionTitle>Earnings ({statements.length})</SectionTitle>
        {loading && statements.length === 0 ? (
          <SkeletonList rows={3} />
        ) : statements.length === 0 ? (
          degraded ? (
            <Empty icon="file-text" title="Couldn't load statements" sub="Pull to refresh when you're back online" />
          ) : (
            <Empty icon="file-text" title="No statements yet" sub="Pull to refresh" />
          )
        ) : (
          statements.map((s) => (
            <Card key={s.id} style={{ marginBottom: space.xs }}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={{ color: colors.text, fontWeight: '600' }}>
                    {s.cycleStart.slice(0, 10)} → {s.cycleEnd.slice(0, 10)}
                  </Text>
                  <Pill label={statusLabel(s.status)} tone={toneOf(s.status)} />
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={{ color: colors.text, fontWeight: '700' }}>{paisa(s.netPaisa)}</Text>
                  <Text style={{ color: colors.textMuted, fontSize: 11 }}>
                    gross {paisa(s.grossPaisa)} · comm {paisa(s.commissionPaisa)}
                  </Text>
                </View>
              </View>
            </Card>
          ))
        )}
      </ScrollView>
    );
  };

  const renderAlerts = () => (
    <View style={styles.flex}>
      <View style={[styles.rowBetween, { paddingHorizontal: space.md, paddingTop: space.sm }]}>
        <Text style={{ color: colors.text, fontWeight: '700' }}>
          Notifications{unread ? ` · ${unread} unread` : ''}
        </Text>
        {unread > 0 ? <Btn title="Mark all read" variant="ghost" compact loading={busy === 'read:all'} onPress={() => void markAllRead()} /> : null}
      </View>
      <FlatList
        data={[...notifications].sort((a, b) => Number(a.read) - Number(b.read))}
        keyExtractor={(n) => String(n.id)}
        contentContainerStyle={{ padding: space.md, paddingBottom: space.xl }}
        refreshControl={refreshControl}
        ListEmptyComponent={<Empty icon="bell" title="No notifications" sub="Order updates appear here" />}
        renderItem={({ item }) => (
          <Card style={{ marginBottom: space.xs, borderColor: item.read ? colors.border : colors.accent }}>
            <Press
              onPress={() => {
                if (!item.read) void markRead(String(item.id));
                const oid = item.data?.orderId;
                if (oid !== undefined && oid !== null) {
                  const target = orders.find((o) => String(o.id) === String(oid));
                  setTab('orders');
                  if (target) void openTimeline(target);
                }
              }}
              accessibilityLabel={`${item.read ? '' : 'Unread: '}${item.title}`}
              accessibilityHint={
                item.data?.orderId ? 'Opens the order' : item.read ? undefined : 'Marks this notification read'
              }
            >
              <Text style={{ color: colors.text, fontWeight: '600' }}>
                {item.read ? '' : '● '}
                {item.title}
              </Text>
              <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>{item.body}</Text>
              <Text style={{ color: colors.textSecondary, fontSize: 11, marginTop: 4 }}>
                {item.type} · {relativeTime(item.createdAt, now) || '—'}
              </Text>
            </Press>
          </Card>
        )}
      />
    </View>
  );

  const isDevTools = __DEV__;
  const roleLabel =
    me?.role === 'partner' ? 'Dark Store' : me?.role === 'manager' ? 'Manager' : me?.role === 'admin' ? 'Owner' : me?.role ?? 'Dark Store';
  const displayName = me?.name?.trim() || 'Dark Store';

  const profileRow = (
    icon: React.ComponentProps<typeof Feather>['name'],
    label: string,
    hint: string,
    onPress: () => void,
  ) => (
    <Press
      onPress={onPress}
      accessibilityLabel={hint ? `${label}, ${hint}` : label}
      accessibilityHint={`Opens ${label}`}
      style={[styles.rowBetween, { paddingVertical: 10 }]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
        <Feather name={icon} size={18} color={colors.textMuted} />
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontWeight: '600', fontSize: 14 }}>{label}</Text>
          {hint ? <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 1 }}>{hint}</Text> : null}
        </View>
      </View>
      <Feather name="chevron-right" size={16} color={colors.textMuted} />
    </Press>
  );

  const profileSection = (label: string, children: ReactNode) => (
    <View>
      <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase', marginTop: space.md, marginBottom: space.xs, paddingHorizontal: space.md }}>
        {label}
      </Text>
      <Card style={{ marginHorizontal: space.md, marginBottom: space.xs }}>{children}</Card>
    </View>
  );

  const renderProfile = () => (
    <ScrollView style={{ flex: 1 }} refreshControl={refreshControl} contentContainerStyle={{ paddingBottom: space.xl }}>
      <View style={{ paddingHorizontal: space.md, paddingTop: space.sm, paddingBottom: space.xs, gap: 2 }}>
        <Text style={{ color: colors.text, fontSize: 22, fontWeight: '800', letterSpacing: -0.4 }} accessibilityRole="header">
          {storeLabel}
        </Text>
        <Text style={{ color: colors.textMuted, fontSize: 12 }}>{store?.location ?? '—'}</Text>
        <View style={{ flexDirection: 'row', gap: space.xs, marginTop: 4 }}>
          <Pill label={roleLabel} tone="neutral" />
        </View>
      </View>

      {profileSection('Account', (
        <>
          {profileRow('user', 'Profile', displayName, () => {
            setEditName(me?.name ?? '');
            setEditEmail(me?.email ?? '');
            setMoreView('edit-profile');
          })}
          {myStores.length > 1 ? (
            <View style={{ paddingTop: 4 }}>
              <Text style={{ color: colors.text, fontWeight: '600', fontSize: 14, marginBottom: 2 }}>Switch store</Text>
              {myStores.map((s) => (
                <Btn
                  key={s.id}
                  title={s.name + (s.id === storeId ? ' · current' : '')}
                  variant={s.id === storeId ? 'primary' : 'ghost'}
                  compact
                  disabled={s.id === storeId || Boolean(switchingStore) || busy !== '' || Boolean(substitutionBusy) || editSaving || notifSaving}
                  loading={switchingStore === s.id}
                  onPress={() => void switchToStore(s.id)}
                  accessibilityLabel={`Switch to ${s.name}`}
                />
              ))}
            </View>
          ) : (
            profileRow('home', 'Store', storeLabel, () => {})
          )}
        </>
      ))}

      {profileSection(t(locale, 'language'), (
        <View accessibilityRole="radiogroup" accessibilityLabel="Language">
          {LOCALES.map((l) => {
            const selected = locale === l.id;
            return (
              <Press
                key={l.id}
                onPress={() => setLocalePersist(l.id)}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`Language, ${l.label}${selected ? ', selected' : ''}`}
                style={[styles.rowBetween, { paddingVertical: 8 }]}
              >
                <Text style={{ color: colors.text, fontWeight: selected ? '700' : '400', fontSize: 14 }}>{l.label}</Text>
                {selected ? <Feather name="check" size={16} color={colors.accent} /> : null}
              </Press>
            );
          })}
        </View>
      ))}

      {profileSection('Appearance', (
        <View accessibilityRole="radiogroup" accessibilityLabel="Appearance">
          {(['system', 'light', 'dark'] as const).map((m) => {
            const selected = themeMode === m;
            const label = m === 'system' ? 'System default' : m === 'light' ? 'Light' : 'Dark';
            return (
              <Press
                key={m}
                onPress={() => setThemeMode(m)}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`Appearance, ${label}${selected ? ', selected' : ''}`}
                style={[styles.rowBetween, { paddingVertical: 8 }]}
              >
                <Text style={{ color: colors.text, fontWeight: selected ? '700' : '400', fontSize: 14 }}>{label}</Text>
                {selected ? <Feather name="check" size={16} color={colors.accent} /> : null}
              </Press>
            );
          })}
        </View>
      ))}

      {profileSection('Notifications', (
        profileRow('bell', 'Notification preferences', 'Push, SMS and email alerts', () => setMoreView('notif-prefs'))
      ))}

      {profileSection('Help & support', (
        <>
          {profileRow('help-circle', 'Help Center', 'How to use Faltu', () => setMoreView('help'))}
          {profileRow('mail', 'Contact Support', 'Orders, inventory or payments', () => {
            void Linking.openURL('mailto:support@faltu.app?subject=Faltu%20partner%20support');
          })}
          {profileRow('alert-circle', 'Report a Problem', 'Tell us what went wrong', () => {
            const body = `Store: ${storeLabel}%0D%0AScreen: More%20%E2%86%92%20Profile%0D%0AApp: ${APP_NAME}%0D%0ATime: ${new Date().toISOString()}`;
            void Linking.openURL(`mailto:support@faltu.app?subject=Problem%20report&body=${body}`);
          })}
        </>
      ))}

      {profileSection('Account actions', (
        <Press
          onPress={() =>
            Alert.alert('Sign out?', "You'll need to sign in again to access the store.", [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Sign out', style: 'destructive', onPress: () => void signOut() },
            ])
          }
          accessibilityLabel="Sign out"
          accessibilityHint="Removes the session from this device"
          style={[styles.rowBetween, { paddingVertical: 10 }]}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Feather name="log-out" size={18} color={colors.danger} />
            <Text style={{ color: colors.danger, fontWeight: '600', fontSize: 14 }}>Sign out</Text>
          </View>
        </Press>
      ))}

      {isDevTools ? (
        profileSection('Developer', (
          profileRow('tool', 'Developer tools', 'Demo scenarios, session, modules', () => setMoreView('devtools'))
        ))
      ) : null}
    </ScrollView>
  );

  const renderEditProfile = () => {
    const nameError = editName.length > 60 ? 'Name must be 60 characters or fewer' : '';
    const emailError =
      editEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(editEmail) ? 'Enter a valid email address' : '';
    const canSave = !nameError && !emailError && (editName !== (me?.name ?? '') || editEmail !== (me?.email ?? ''));
    return (
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: space.md, gap: space.md }}>
        <Card>
          <Text style={{ color: colors.text, fontWeight: '700', fontSize: 16, marginBottom: space.sm }}>Edit profile</Text>
          <Text style={{ color: colors.textMuted, fontSize: 12, marginBottom: 4 }}>Name</Text>
          <TextInput
            style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
            value={editName}
            editable={!editSaving}
            onChangeText={setEditName}
            placeholder="Your name"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="Name"
            maxLength={80}
          />
          {nameError ? <Text style={{ color: colors.danger, fontSize: 12, marginTop: 2 }}>{nameError}</Text> : null}
          <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: space.sm, marginBottom: 4 }}>Email</Text>
          <TextInput
            style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
            value={editEmail}
            editable={!editSaving}
            onChangeText={setEditEmail}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            placeholder="you@store.com"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="Email"
          />
          {emailError ? <Text style={{ color: colors.danger, fontSize: 12, marginTop: 2 }}>{emailError}</Text> : null}
          <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: space.sm }}>
            Phone {me?.phone ? `· ${me.phone}` : 'not set'} — contact support to change it.
          </Text>
          <View style={{ marginTop: space.md }}>
            <Btn
              title={editSaving ? 'Saving…' : 'Save'}
              disabled={!canSave || editSaving || notifSaving || Boolean(switchingStore)}
              onPress={() => void saveProfile()}
            />
          </View>
        </Card>
      </ScrollView>
    );
  };

  const renderNotifPrefs = () => {
    if (notifPrefs === null) {
      return (
        <View style={{ padding: space.md }}>
          {notifLoading ? <SkeletonList rows={3} /> : (
            <View style={{ gap: space.xs }}>
              {notifError ? <Text accessibilityLiveRegion="polite" style={{ color: colors.statusError }}>{t(locale, 'notifPrefsFailed')}</Text> : null}
              <Btn title={t(locale, 'retry')} variant="soft" compact onPress={() => void loadNotifPrefs()} />
            </View>
          )}
        </View>
      );
    }
    const row = (key: 'push' | 'sms' | 'email', label: string, hint: string) => (
      <View style={[styles.rowBetween, { paddingVertical: 6 }]}>
        <View style={{ flex: 1, paddingRight: 8 }}>
          <Text style={{ color: colors.text, fontWeight: '600', fontSize: 14 }}>{label}</Text>
          <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 1 }}>{hint}</Text>
        </View>
        <Switch
          value={notifPrefs[key]}
          disabled={notifSaving || editSaving || Boolean(switchingStore)}
          onValueChange={(v) => void saveNotifPreference(key, v)}
          trackColor={{ false: colors.borderStrong, true: colors.accent }}
          thumbColor={colors.surface}
          accessibilityLabel={`${label} notifications, ${notifPrefs[key] ? 'on' : 'off'}`}
        />
      </View>
    );
    return (
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: space.md }}>
        <Card>
          <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15, marginBottom: space.xs }}>Channels</Text>
          {row('push', 'Push notifications', 'New orders and status changes on this device')}
          {row('sms', 'SMS alerts', 'Critical order alerts by text message')}
          {row('email', 'Email alerts', 'Daily summaries and settlement notices')}
        </Card>
      </ScrollView>
    );
  };

  const FAQ: { q: string; a: string }[] = [
    { q: 'How do I accept an order?', a: 'Open the Orders tab. New paid orders appear at the top — tap Accept. Managers and admins can accept store orders; the server remains authoritative.' },
    { q: 'How do I pick and pack?', a: 'The dedicated Picker app starts the pick and records each item. A packer completes the pack step. This console shows progress but does not edit floor work.' },
    { q: 'How do I hand off to a rider?', a: 'After the picker/packer marks the order packed, open More → Dispatch to offer it to a rider or use auto-assign.' },
    { q: 'How do I update stock?', a: 'Open the Inventory tab. Use +10 or +50 to restock, or turn on Count mode to correct a count.' },
    { q: 'How do settlements work?', a: 'Open More → Earnings. Each weekly cycle appears as a statement you can review.' },
  ];

  const renderHelp = () => (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: space.md, gap: space.md }}>
      <Card>
        <Text style={{ color: colors.text, fontWeight: '700', fontSize: 16, marginBottom: space.sm }}>Popular questions</Text>
        {FAQ.map((f) => (
          <View key={f.q} style={{ marginBottom: space.sm }}>
            <Text style={{ color: colors.text, fontWeight: '600', fontSize: 14 }}>{f.q}</Text>
            <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 2, lineHeight: 18 }}>{f.a}</Text>
          </View>
        ))}
      </Card>
      <Card>
        <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15, marginBottom: 4 }}>Still stuck?</Text>
        <Text style={{ color: colors.textMuted, fontSize: 13, marginBottom: space.sm }}>We usually reply within one business day.</Text>
        <Btn title="Email support" variant="soft" onPress={() => void Linking.openURL('mailto:support@faltu.app?subject=Faltu%20partner%20support')} />
      </Card>
    </ScrollView>
  );

  const renderDevTools = () => (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: space.md, gap: space.md }}>
      {__DEV__ && typeof process !== 'undefined' && process.env.EXPO_PUBLIC_USE_MOCK === 'true' ? (
        <Card>
          <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15, marginBottom: space.xs }}>Demo scenario</Text>
          <Text style={{ color: colors.textMuted, fontSize: 12, marginBottom: space.sm }}>Switches mock data across Home, Orders and Inventory.</Text>
          <View style={{ flexDirection: 'row', gap: space.xs, flexWrap: 'wrap' }}>
            {(['normal', 'quiet', 'busy', 'high-pressure', 'no-orders-today', 'offline', 'error'] as const).map((k) => (
              <Btn key={k} title={k} compact variant={mockScenario === k ? 'primary' : 'ghost'} onPress={() => setMockScenario(k)} />
            ))}
          </View>
        </Card>
      ) : null}
      <Card>
        <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15, marginBottom: space.xs }}>Session</Text>
        <Text style={{ color: colors.textMuted, fontSize: 12, marginBottom: space.xs }}>
          Paste a different JWT to switch store, or sign out to clear it from this device.
        </Text>
        <TextInput
          style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
          multiline
          autoCapitalize="none"
          autoCorrect={false}
          value={tokenDraft}
          onChangeText={setTokenDraft}
          placeholder="eyJ…"
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="Partner JWT token"
          testID="dev-jwt"
        />
        <View style={{ flexDirection: 'row', gap: space.xs, marginTop: space.sm }}>
          <Btn title="Use token" variant="soft" onPress={() => void signIn(tokenDraft)} style={{ flex: 1 }} />
          <Btn
            title="Sign out"
            variant="danger"
            onPress={() =>
              Alert.alert('Sign out?', 'The stored token is removed from this device.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Sign out', style: 'destructive', onPress: () => void signOut() },
              ])
            }
            style={{ flex: 1 }}
          />
        </View>
      </Card>
      <Card>
        <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15, marginBottom: space.xs }}>Modules</Text>
        <View style={styles.detailRow}>
          <Text style={{ color: colors.text }}>Supply orders</Text>
          <Text style={{ color: colors.textMuted, fontSize: 12 }}>
            {supplyAvailable === null ? 'checking…' : supplyAvailable ? 'available' : 'not on this backend'}
          </Text>
        </View>
        <View style={styles.detailRow}>
          <Text style={{ color: colors.text }}>Settlements</Text>
          <Text style={{ color: colors.textMuted, fontSize: 12 }}>
            {statementsAvailable === null ? 'checking…' : statementsAvailable ? 'available' : 'not on this backend'}
          </Text>
        </View>
        <View style={styles.detailRow}>
          <Text style={{ color: colors.text }}>API</Text>
          <Text style={{ color: colors.textMuted, fontSize: 12, fontFamily: 'monospace' }}>{API_BASE}</Text>
        </View>
        <View style={styles.detailRow}>
          <Text style={{ color: colors.text }}>Account</Text>
          <Text style={{ color: colors.textMuted, fontSize: 12, fontFamily: 'monospace' }}>{me ? short(me.sub) : '—'}… · {roleLabel}</Text>
        </View>
      </Card>
    </ScrollView>
  );

  const moreRow = (
    icon: React.ComponentProps<typeof Feather>['name'],
    label: string,
    hint: string,
    onPress: () => void,
    badge?: number,
  ) => (
    <Press
      onPress={onPress}
      accessibilityLabel={badge ? `${label}, ${badge} unread, ${hint}` : `${label}, ${hint}`}
      accessibilityHint={`Opens ${label}`}
      style={[styles.rowBetween, { paddingVertical: 10, paddingHorizontal: space.md }]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
        <Feather name={icon} size={18} color={colors.textMuted} />
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontWeight: '600', fontSize: 14 }}>{label}</Text>
          <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 1 }}>{hint}</Text>
        </View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {badge ? <Pill label={badge > 99 ? '99+' : String(badge)} tone="error" /> : null}
        <Feather name="chevron-right" size={16} color={colors.textMuted} />
      </View>
    </Press>
  );

  const moreGroup = (label: string) => (
    <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase', marginTop: space.md, marginBottom: space.xs, paddingHorizontal: space.md }}>
      {label}
    </Text>
  );

  const moreSection = (label: string, children: ReactNode) => (
    <View>
      {moreGroup(label)}
      <Card style={{ marginHorizontal: space.md, marginBottom: space.xs }}>{children}</Card>
    </View>
  );

  const renderMore = () => (
    <ScrollView style={{ flex: 1 }} refreshControl={refreshControl} contentContainerStyle={{ paddingBottom: space.xl }}>
      <View style={{ paddingHorizontal: space.md, paddingTop: space.sm, paddingBottom: space.xs, gap: 2 }}>
        <Text style={{ color: colors.text, fontSize: 22, fontWeight: '800', letterSpacing: -0.4 }} accessibilityRole="header">
          More
        </Text>
        <Text style={{ color: colors.textMuted, fontSize: 12 }}>
          {storeLabel}
          {store?.location ? ` · ${store.location}` : ''}
        </Text>
      </View>

      {moreSection('Operations', (
        <>
          {moreRow('truck', 'Dispatch', 'Rider queue, offers, auto-assign', () => setMoreView('dispatch'))}
          {moreRow('box', 'Supply', 'Replenishment and stock', () => setMoreView('supply'))}
        </>
      ))}
      {moreSection('Business', (
        moreRow('file-text', 'Earnings', 'Settlement and payout history', () => setMoreView('statements'))
      ))}
      {moreSection('Communication', (
        moreRow('bell', 'Notifications', 'Order and system alerts', () => setMoreView('alerts'), unread || undefined)
      ))}
      {moreSection('Account', (
        <>
          {moreRow('user', 'Profile', 'Personal details and preferences', () => setMoreView('profile'))}
          {isDevTools ? moreRow('tool', 'Developer tools', 'Demo scenarios and diagnostics', () => setMoreView('devtools')) : null}
        </>
      ))}
      {moreSection('Support', (
        moreRow('help-circle', 'Help & Support', 'Guides and contact', () => setMoreView('help'))
      ))}
    </ScrollView>
  );

  const moreBack = (title: string, body: ReactNode) => (
    <View style={styles.flex}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.md, paddingTop: space.sm }}>
        <Press
          onPress={() => setMoreView(null)}
          accessibilityLabel="Back to More"
          testID="more-back"
          style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 6, paddingRight: 8 }}
        >
          <Feather name="chevron-left" size={18} color={colors.accent} />
          <Text style={{ color: colors.accent, fontWeight: '600', fontSize: 13 }}>More</Text>
        </Press>
        <Text style={{ color: colors.textMuted, fontSize: 13 }}>· {title}</Text>
      </View>
      {body}
    </View>
  );

  const content = () => {
    if (tab === 'orders' && selected) return renderOrderDetail();
    switch (tab) {
      case 'dashboard':
        return renderDashboard();
      case 'orders':
        return renderOrders();
      case 'inventory':
        return renderInventory();
      case 'catalog':
        return renderCatalog();
      case 'more':
        if (moreView === 'dispatch') return moreBack('Dispatch', renderDispatch());
        if (moreView === 'supply') return moreBack('Supply', renderSupply());
        if (moreView === 'alerts') return moreBack('Notifications', renderAlerts());
        if (moreView === 'profile') return moreBack('Profile', renderProfile());
        if (moreView === 'edit-profile') return moreBack('Edit profile', renderEditProfile());
        if (moreView === 'notif-prefs') return moreBack('Notification preferences', renderNotifPrefs());
        if (moreView === 'help') return moreBack('Help & Support', renderHelp());
        if (moreView === 'devtools') return moreBack('Developer tools', renderDevTools());
        if (moreView === 'statements') return moreBack('Earnings', renderStatements());
        return renderMore();
    }
  };

  const storeStatus = store === null
    ? opsReadAvailability.store === 'unavailable' ? 'Unknown' : '…'
    : store.intakeMode === 'SCHEDULED'
      ? ((store.intakeResumeAt && Date.parse(String(store.intakeResumeAt)) > now) ? 'Scheduled' : 'Open')
    : store.intakeMode && store.intakeMode !== 'OPEN'
      ? store.intakeMode === 'BUSY' ? 'Busy' : store.intakeMode === 'PAUSED' ? 'Paused' : 'Closed'
      : store.isOpen === false || store.openNow === false
        ? 'Closed'
        : 'Open';
  const openIntake = () => {
    if (!storeId || degraded || opsReadAvailability.store !== 'available') return;
    const pick = (mode: 'OPEN' | 'BUSY' | 'PAUSED', label: string) => ({
      text: label,
      onPress: () => void run('store-pause', async (current) => {
        const updated = await api.setStoreIntake(storeId, mode);
        if (!current()) return '';
        setStore(updated);
        return `Intake ${mode.toLowerCase()}`;
      }, 'store'),
    });
    Alert.alert('Intake mode', 'Busy and paused both stop new orders.', [
      { text: 'Cancel', style: 'cancel' },
      pick('OPEN', 'Open'),
      pick('BUSY', 'Busy'),
      pick('PAUSED', 'Paused'),
      { text: 'Schedule pause 30 min', onPress: () => void run('store-pause', async (current) => {
        const updated = await api.setStoreIntake(storeId, 'SCHEDULED', new Date(Date.now() + 30 * 60_000).toISOString());
        if (!current()) return '';
        setStore(updated);
        return 'Intake scheduled';
      }, 'store') },
    ]);
  };
  const confirmStoreOpen = () => {
    if (!storeId || degraded || opsReadAvailability.store !== 'available') return;
    const next = store?.isOpen === false;
    Alert.alert(
      next ? t(locale, 'reopenStore') : t(locale, 'closeStore'),
      next ? 'New orders can arrive again.' : 'Stops new orders. This is closed, not a timed pause.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: next ? t(locale, 'reopenStore') : t(locale, 'closeStore'),
          style: next ? 'default' : 'destructive',
          onPress: () => void run('store-open', async (current) => {
            const updated = await api.setStoreOpen(storeId, next);
            if (!current()) return '';
            setStore(updated);
            return next ? 'Store open' : 'Store closed';
          }, 'store'),
        },
      ],
    );
  };

  const badges: Partial<Record<Tab, number>> = {
    orders: summary.unaccepted || 0,
    inventory: stock.known ? (stock.lowCount + stock.outCount + stock.unknownCount || 0) : 0,
    more: unread || 0,
  };

  return (
    <View style={[styles.flex, { backgroundColor: colors.bg }, safePad]}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View style={{ paddingHorizontal: space.md, paddingTop: space.sm, paddingBottom: space.xs, gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' }}>
          <View style={{ flex: 1, paddingRight: 8 }}>
            <Text style={{ color: colors.text, fontSize: 22, fontWeight: '800', letterSpacing: -0.4 }} numberOfLines={1} accessibilityRole="header">
              {storeLabel}
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }} accessibilityLabel={`Active store ${storeLabel}`}>
              {store?.location ?? (me ? me.role : API_BASE)}
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 6 }}>
            {live === false || degraded ? (
              <Text style={{ color: colors.statusWarning, fontWeight: '700', fontSize: 12 }}>{degraded ? 'OFFLINE' : 'SYNCING'}</Text>
            ) : null}
            <Press onPress={() => { setTab('more'); setMoreView('alerts'); }} accessibilityLabel={unread ? `${unread} notifications` : 'Notifications'} style={{ minHeight: 48, justifyContent: 'center' }}>
            <View>
              <Feather name="bell" size={18} color={unread ? colors.statusError : colors.textMuted} />
              {unread ? (
                <View style={{ position: 'absolute', top: -6, right: -8, minWidth: 16, height: 16, borderRadius: 8, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3, borderWidth: 1.5, borderColor: colors.surface }}>
                  <Text style={{ color: colors.textOnError, fontSize: 9, fontWeight: '800' }}>{unread > 99 ? '99+' : unread}</Text>
                </View>
              ) : null}
            </View>
            </Press>
            <Press onPress={() => setTab('more')} accessibilityLabel="Profile" accessibilityHint="Opens the More tab with profile" style={{ minHeight: 48, justifyContent: 'center', paddingLeft: 8 }}>
              <Feather name="user" size={18} color={colors.textMuted} />
            </Press>
          </View>
        </View>
      </View>

      {!degraded && ordersReadAvailability === 'unavailable' ? (
        <View accessibilityRole="alert" style={{ marginHorizontal: space.md, marginTop: space.xs, padding: space.xs, borderRadius: radius.md, backgroundColor: colors.statusWarningSurface }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={{ flex: 1, color: colors.statusWarning, fontWeight: '600' }}>{lastSyncAt ? `Orders unavailable. Showing last confirmed data from ${relativeTime(lastSyncAt.toISOString(), now)}.` : 'Orders unavailable. No confirmed order list is loaded.'}</Text>
            <Btn title="Retry" variant="soft" compact onPress={onRefresh} accessibilityLabel="Retry orders refresh" />
          </View>
        </View>
      ) : null}
      {degraded ? (
        <View accessibilityRole="alert" style={{ marginHorizontal: space.md, marginTop: space.xs, padding: space.xs, borderRadius: radius.md, backgroundColor: colors.statusWarningSurface }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={{ flex: 1, color: colors.statusWarning, fontWeight: '600' }}>
              {t(locale, 'refreshFailed')}
              {lastSyncAt ? ` Showing data from ${relativeTime(lastSyncAt.toISOString(), now)}.` : ''}
            </Text>
            <Btn title="Retry" variant="soft" compact onPress={onRefresh} accessibilityLabel="Retry refresh" />
          </View>
        </View>
      ) : null}

      <View style={styles.flex}>{content()}</View>

      <View
        style={[styles.tabBar, { backgroundColor: colors.surface, borderTopColor: colors.border }]}
        accessibilityRole="tablist"
      >
        {visibleTabs.map((item) => {
          const active = tab === item.key;
          const badge = active ? undefined : badges[item.key];
          const label = t(locale, item.label);
          return (
            <View key={item.key} style={styles.tab}>
              <Press
                onPress={() => {
                  closeOrderDetail();
                  setSearch('');
                  if (item.key === 'more') setMoreView(null);
                  setTab(item.key);
                }}
                accessibilityRole="tab"
                accessibilityLabel={
                  badge
                    ? `${label}, ${badge} ${item.key === 'orders' ? 'orders needing action' : item.key === 'inventory' ? 'stock alerts' : 'unread'}`
                    : label
                }
                accessibilityState={{ selected: active }}
                testID={`tab-${item.key}`}
                style={{
                  alignItems: 'center',
                  gap: 2,
                  alignSelf: 'stretch',
                  flex: 1,
                  borderRadius: 14,
                  backgroundColor: active ? (isDark ? colors.accentDeep : colors.accentPale) : 'transparent',
                  marginHorizontal: 4,
                  paddingVertical: 4,
                }}
              >
              <View>
                <Feather name={item.icon} size={20} color={active ? colors.accent : colors.textMuted} />
                {badge ? (
                  <View style={[styles.badge, { backgroundColor: colors.danger, borderColor: colors.surface }]}>
                    <Text style={[styles.badgeText, { color: colors.textOnError }]}>{badge > 99 ? '99+' : badge}</Text>
                  </View>
                ) : null}
              </View>
              <Text
                style={{ fontSize: 10, fontWeight: '600', color: active ? colors.accent : colors.textMuted }}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.7}
              >
                {label}
              </Text>
            </Press>
            </View>
          );
        })}
      </View>

      <Toast message={toast.msg} tone={toast.tone} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  kpiGrid: { flexDirection: 'row', gap: 8 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, gap: 8 },
  input: { borderWidth: 1, paddingHorizontal: 10, paddingVertical: 8, minHeight: 48, fontSize: 12 },
  tabBar: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, height: 64, flexShrink: 0 },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 8, gap: 2, minHeight: 48 },
  badge: {
    position: 'absolute',
    top: -5,
    right: -10,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  badgeText: { fontSize: 9, fontWeight: '700' },
});
