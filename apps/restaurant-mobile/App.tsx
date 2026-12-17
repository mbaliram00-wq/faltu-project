/**
 * Faltu Partner — partner/manager surface (not kitchen staff).
 *
 * Home (attention + priority CTA) · Orders (search/filter + detail) ·
 * Menu (price / add / 86) · More. Live via ws-gateway + 60s poll.
 *
 * Run: pnpm --filter @faltu/restaurant-mobile start
 * Token: session token from `pnpm mint-token partner` scoped to a cuisine storeId.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Alert,
  AppState,
  FlatList,
  Image,
  SectionList,
  Modal,
  RefreshControl,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Feather } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import * as Clipboard from 'expo-clipboard';
import {
  createApiClient,
  type Addon,
  type AdCampaign,
  type AuthUser,
  type BusinessReport,
  type CategoryConfig,
  type LeaveSchedule,
  type Notification,
  type Order,
  type PayoutSettlement,
  type Staff,
  type Store,
  type StoreProduct,
  type StoreReport,
  type SupportCase,
  type MetricsResult,
} from '@faltu/api-client';
import { connectOpsSocket } from '@faltu/utils/ws';
import {
  PARTNER_SUPPORT_TOPICS,
  formatPartnerSupportMessage,
  formatPartnerSupportSubject,
  getPartnerSupportTopic,
} from '@faltu/utils/partner-support';
import { EXPO_PUBLIC_API_URL, EXPO_PUBLIC_WS_URL } from './src/env';
import { statusLabel } from '@faltu/utils/ops';
import { paisa } from '@faltu/utils/ui';
import { sortForKitchen } from '@faltu/utils/kds';
import {
  Btn,
  Card,
  Empty,
  Kpi,
  LiveDot,
  Pill,
  Press,
  SectionTitle,
  SkeletonList,
  ThemeProvider,
  Toast,
  useOpsTheme,
  type Tone,
} from './src/ui';
import {
  bucketOf,
  canReject,
  ctaTimer,
  customerOrderCounts,
  delayTag,
  intakeAction,
  billRows,
  isLargeOrder,
  parsePaisaInput,
  pickPriority,
  primaryCta,
  REJECT_REASONS,
  restockIds,
  riderStatusLabel,
  storeStatusLabel,
  toPhoneE164,
  type MerchantRejectCode,
  type OrderBucket,
} from './src/labels';
import { awaitingIds, unacknowledgedIds, shouldRing, eventKey, freshEventKeys } from './src/alerts';
import { isCurrentStoreWrite, restockMenuBatch, retireStoreWrite, type StoreWriteOwner } from './src/menu-write';
import { createForegroundReadGate } from './src/refresh-policy';
import { readScopedRider, riderOrderKey, type RiderReadState } from './src/rider-read';
import { AuthScreen } from './src/auth-screen';
import {
  BUSINESS_TABS,
  FEATURE_TILES,
  RATING_RANGES,
  ratingsInRange,
  splitDishRatings,
  type BusinessTab,
  type RatingRange,
  type TileId,
} from './src/partner-ia';
import {
  outletAddressLine,
  outletApprovalLabel,
  outletScopeStatus,
  outletScopeTitle,
  scopedOutletIds,
} from './src/partner-scope';
import { funnelPct, barScaleMax, HUB_TABS, type HubTab, staffCreateInput, canReactivateStaff, runScopedReportReads } from './src/owner-hub';
import { ring, silence } from './src/ringer';
import {
  registerForPush,
  refreshPushRegistration,
  subscribeToPushTokenChanges,
  initialOrderPush,
  subscribeToOrderPush,
  queuePendingPartnerLogout,
  flushPendingPartnerLogouts,
  type PushSetup,
} from './src/push';
import { ticketHtml } from './src/ticket-format';
import { assertPartnerSettlementOwnership, payoutStatusKey, settlementOrderCount, settlementStatementHtml, settlementStatusKey } from './src/finance-statement';
import { printTicket, sharePdf, shareTicket } from './src/ticket';
import {
  codOutstandingPaisa,
  orderBoardEmptyState,
  orderSlaMinutes,
  handoverCodeDisplay,
  handoverEligible,
  activeHandoverCode,
  restaurantHandoverFlagEnabled,
  type HandoverDisplayCode,
  imagePreviewUri,
  inLane,
  laneOf,
  orderSupportDraft,
  parsePrepMinutes,
  paymentSummary,
  prepDeadline,
  settlementLines,
  type OrderLane,
} from './src/order-ops';
import {
  billLabelText,
  ctaLateText,
  ctaText,
  hubTabLabel,
  isLang,
  LANGS,
  laneText,
  orderStatusText,
  relativeTimeText,
  t,
  tileLabel,
  type Lang,
  type MessageKey,
} from './src/i18n';

// Env URLs come from src/env.js (plain JS) so Expo's babel env inliner sees the
// exact static path process.env.EXPO_PUBLIC_* — TS casts/assertions break it.
const API_BASE = EXPO_PUBLIC_API_URL || 'http://localhost:3000';
const WS_URL = EXPO_PUBLIC_WS_URL || 'ws://localhost:3001';

/**
 * Dev-login card gate. Metro sets `__DEV__` false in release bundles, so the
 * card is already absent from the shipped APK. The durable guard is server-side
 * (`/auth/dev-login` returns 404 unless NODE_ENV !== production &&
 * AUTH_DEV_LOGIN=1 in packages/utils/env.ts), so a bundle that somehow kept
 * `__DEV__` true would still 404. This constant makes the intent explicit.
 */
const DEV_LOGIN_ENABLED = __DEV__;

const TOKEN_KEY = 'faltu_restaurant_token';
const THEME_KEY = 'faltu_restaurant_theme';
const ALERTS_KEY = 'faltu_restaurant_alerts';
const LANG_KEY = 'faltu_restaurant_lang';

/** More-tab wording for the push registration state. */
const PUSH_LABEL: Record<PushSetup | 'pending', string> = {
  pending: '—',
  registered: 'Registered',
  denied: 'Permission denied',
  unavailable: 'Unavailable on this device',
  error: 'Not configured',
};

type Tab = 'home' | 'orders' | 'menu' | 'more' | 'ratings';
type OrderFilter =
  | 'all'
  | 'action'
  | 'new'
  | 'accepted'
  | 'preparing'
  | 'ready'
  | 'picked'
  | 'cancelled'
  | 'done'
  | 'delayed';

/**
 * Faltu restaurant navigation prioritises frequent operator tasks: Orders,
 * business overview, Menu and Ratings. Less-frequent owner workflows stay in
 * More to preserve thumb reach and avoid crowding the primary navigation.
 */
const TABS: { key: Tab; labelKey: MessageKey; icon: React.ComponentProps<typeof Feather>['name'] }[] = [
  { key: 'orders', labelKey: 'tabs.orders', icon: 'clipboard' },
  { key: 'home', labelKey: 'tabs.business', icon: 'trending-up' },
  { key: 'menu', labelKey: 'tabs.menu', icon: 'book' },
  { key: 'ratings', labelKey: 'tabs.ratings', icon: 'star' },
  { key: 'more', labelKey: 'tabs.more', icon: 'more-horizontal' },
];

const LIVE_BUCKETS: OrderBucket[] = ['NEW', 'ACCEPTED', 'PREPARING', 'READY', 'UNKNOWN'];
const NEEDS_ACTION: OrderBucket[] = ['NEW', 'ACCEPTED', 'PREPARING'];

/** Roles this app drives; anyone else gets a notice instead of a board of their own orders. */
const RESTAURANT_ROLES = new Set(['kitchen', 'partner', 'manager', 'admin']);
/** Owner-ish menu/intake/report reads — kitchen 403s them. */
const OWNER_ROLES = new Set(['partner', 'manager', 'admin']);

/** Payout settlement week labels/tones (mirror payout-settlement statuses). */
const SETTLEMENT_TONE: Record<PayoutSettlement['status'], Tone> = {
  CALCULATING: 'neutral',
  READY: 'info',
  PAYOUT_CREATED: 'info',
  FAILED: 'error',
};
const PAYOUT_TONE: Record<NonNullable<PayoutSettlement['payout']>['status'], Tone> = {
  PENDING: 'neutral',
  PROCESSING: 'info',
  SUCCESS: 'success',
  FAILED: 'error',
  REVERSED: 'error',
};

function short(id: string): string {
  return id.slice(0, 8);
}

function isStale(e: unknown): boolean {
  const err = e as { code?: string; details?: { code?: string } } | null;
  if (err?.code === 'STALE_ORDER_VERSION' || err?.details?.code === 'STALE_ORDER_VERSION') return true;
  return e instanceof Error && /stale order version/i.test(e.message);
}

function friendlyError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (isStale(e)) return 'Order was updated elsewhere — refreshing';
  if (/403|forbidden/i.test(msg)) return 'Not allowed for this action — check your store token';
  if (/401|unauthor/i.test(msg)) return 'Session expired — sign in again';
  if (/404/.test(msg)) return 'Not available on this backend version';
  return msg;
}

function bucketTone(b: OrderBucket): Tone {
  switch (b) {
    case 'NEW':
      return 'warning';
    case 'ACCEPTED':
    case 'PREPARING':
      return 'info';
    case 'READY':
      return 'success';
    case 'CANCELLED':
      return 'error';
    default:
      return 'neutral';
  }
}

/** Suggestion chips (shot-8): one tap → ask. Mirrors the web console's list. */
const SPARK_SUGGESTIONS = [
  'How were sales this week?',
  'What is my best seller?',
  'How are my ratings?',
  'Were there many cancellations?',
];

function useNow(intervalMs: number, enabled: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    // Resume from wall-clock truth, not from a paused countdown.
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs, enabled]);
  return now;
}

export default function App() {
  const [dark, setDark] = useState(true);
  useEffect(() => {
    void AsyncStorage.getItem(THEME_KEY).then((v) => {
      if (v === 'light') setDark(false);
    });
  }, []);
  const toggleTheme = useCallback((toDark: boolean) => {
    setDark(toDark);
    void AsyncStorage.setItem(THEME_KEY, toDark ? 'dark' : 'light');
  }, []);
  return (
    <SafeAreaProvider>
      <ThemeProvider dark={dark}>
        <RestaurantShell dark={dark} onToggleTheme={toggleTheme} />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

function RestaurantShell({ dark, onToggleTheme }: { dark: boolean; onToggleTheme: (d: boolean) => void }) {
  const theme = useOpsTheme();
  const { colors, space, radius, isDark } = theme;
  const insets = useSafeAreaInsets();
  const safePad = { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right };

  const [token, setToken] = useState('');
  const [tokenDraft, setTokenDraft] = useState('');
  /** Partner phone + SMS OTP login (reuses /auth/otp/*). */
  const [authPhone, setAuthPhone] = useState('');
  const [authOtp, setAuthOtp] = useState('');
  const [authStage, setAuthStage] = useState<'phone' | 'otp'>('phone');
  const [otpBusy, setOtpBusy] = useState(false);
  /** Inline error on the sign-in card (Swiggy shows it under the field). */
  const [authError, setAuthError] = useState('');
  /** Server-driven OTP policy (length, expiry, attempts left). */
  const [authPolicy, setAuthPolicy] = useState<{
    otpLength: number;
    expiresIn: number;
    resendAfter?: number;
    remainingAttempts: number;
  } | null>(null);
  const [booting, setBooting] = useState(true);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [live, setLive] = useState(false);
  const [toast, setToast] = useState<{ msg: string; tone: Tone }>({ msg: '', tone: 'neutral' });
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [lang, setLang] = useState<Lang>('en');
  useEffect(() => {
    void AsyncStorage.getItem(LANG_KEY).then((v) => {
      if (isLang(v)) setLang(v);
    });
  }, []);
  const changeLang = useCallback((next: Lang) => {
    setLang(next);
    void AsyncStorage.setItem(LANG_KEY, next);
  }, []);
  /** Persistent sync failure: a toast disappears, the banner must not. */
  const [syncIssue, setSyncIssue] = useState('');
  const [lastLoadedAt, setLastLoadedAt] = useState(0);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifBusy, setNotifBusy] = useState(false);
  const [notifError, setNotifError] = useState('');
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  /** Dispatch assignment per order: read-only rider truth, 404 = none yet. */
  const [riderInfo, setRiderInfo] = useState<Record<string, RiderReadState>>({});
  const riderReadId = useRef(0);
  const retireRiderRead = useCallback(() => {
    riderReadId.current += 1;
    setRiderInfo({});
  }, []);
  /** Accept prompt: prep minutes are declared on STORE_ACCEPTED (server 1–180). */
  const [acceptFor, setAcceptFor] = useState('');
  const [prepDraft, setPrepDraft] = useState('');
  /** Pickup handover code issued for the currently expanded order (in-memory only). */
  const [handoverCode, setHandoverCode] = useState<Record<string, HandoverDisplayCode>>({});
  const [handoverBusy, setHandoverBusy] = useState('');
  const [handoverEnabled, setHandoverEnabled] = useState(false);
  const handoverFlight = useRef<object | null>(null);
  const handoverDetailVersion = useRef(0);
  const handoverFlagVersion = useRef(0);
  const clearHandover = useCallback(() => {
    handoverDetailVersion.current += 1;
    setHandoverCode({});
  }, []);
  const inFlight = useRef<Set<string>>(new Set());

  const [me, setMe] = useState<AuthUser | null>(null);
  const [storeId, setStoreId] = useState('');
  const [store, setStore] = useState<Store | null>(null);
  const storeReadId = useRef(0);
  const intakeFlight = useRef<StoreWriteOwner | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const menuReadId = useRef(0);
  const menuFlight = useRef<StoreWriteOwner | null>(null);
  const [menuConfirmed, setMenuConfirmed] = useState(false);
  const menuConfirmedRef = useRef(false);
  const confirmMenu = useCallback((confirmed: boolean) => {
    menuConfirmedRef.current = confirmed;
    setMenuConfirmed(confirmed);
  }, []);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const productsScopeRef = useRef('');
  const [settlements, setSettlements] = useState<PayoutSettlement[]>([]);
  const [settlementsLoadState, setSettlementsLoadState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const settlementFlight = useRef<{ generation: number } | null>(null);
  const [exportingStatements, setExportingStatements] = useState(false);
  const [feedback, setFeedback] = useState<
    {
      orderId: string;
      stars: number;
      comment: string | null;
      createdAt: string;
      reply?: string | null;
      repliedAt?: string | null;
    }[]
  >([]);
  /** P2 feedback filters (Zomato Owner's Hub reviews); reply drafts live in ownerForm. */
  const [feedbackQ, setFeedbackQ] = useState('');
  /** Swiggy's Business card segmented control (Sales | Feedback | Customers). */
  const [businessTab, setBusinessTab] = useState<BusinessTab>('sales');
  /** Swiggy's Ratings screen range (This week / Last week / This month). */
  const [ratingRange, setRatingRange] = useState<RatingRange>('week');
  /** More-tab section anchors so a home tile can land on the right section. */
  const moreAnchors = useRef<Record<string, number>>({});
  const moreScrollRef = useRef<ScrollViewInstance | null>(null);
  const [feedbackStars, setFeedbackStars] = useState(0);
  /** Zomato shot-6 dish drill: per-dish avg stars over recent rated orders. */
  const [dishRatings, setDishRatings] = useState<
    { productId: string; name: string | null; avg: number; orders: number }[]
  >([]);
  /** Zomato Grow (shot-5): this store's ad campaigns (partner/admin). */
  const [adCampaigns, setAdCampaigns] = useState<AdCampaign[]>([]);
  const [myStores, setMyStores] = useState<
    {
      id: string;
      name: string;
      isOpen: boolean;
      intakeMode: string;
      /** Admin approval stamp — null while a new restaurant waits for approval. */
      approvedAt: string | null;
      location: string | null;
    }[]
  >([]);
  const [report, setReport] = useState<StoreReport | null>(null);
  /** Swiggy "All Outlets" business card: one report across the selected outlets. */
  const [business, setBusiness] = useState<BusinessReport | null>(null);
  const [metrics, setMetrics] = useState<MetricsResult | null>(null);
  const [realCounts, setRealCounts] = useState<Record<string, number> | null>(null);
  const [sparkAnswer, setSparkAnswer] = useState('');
  /** Owner's Hub range: 1 / 7 / 30 days (server clamps 1–30). */
  const [reportDays, setReportDays] = useState(7);
  const reportDaysRef = useRef(7);
  const reportRangeVersion = useRef(0);
  const reportRequestIds = useRef({ business: 0, store: 0, metrics: 0 });
  const reportFlight = useRef<{ key: string } | null>(null);
  const [reportRangeLoading, setReportRangeLoading] = useState(false);
  /** Owner's Hub tab (Overview/Sales/Funnel/Dishes). */
  const [hubTab, setHubTab] = useState<HubTab>('overview');
  const [timeline, setTimeline] = useState<{ id: string; toStatus: string; createdAt: string }[]>([]);
  const [timelineFor, setTimelineFor] = useState('');
  const [timelineLoadState, setTimelineLoadState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const timelineRequestId = useRef(0);
  const clearTimeline = useCallback(() => {
    timelineRequestId.current += 1;
    setTimelineFor('');
    setTimeline([]);
    setTimelineLoadState('idle');
  }, []);
  const [tab, setTab] = useState<Tab>('home');
  const [busy, setBusy] = useState('');
  const retireMenu = useCallback((resetScope = false) => {
    menuReadId.current += 1;
    const retired = retireStoreWrite(menuFlight, resetScope);
    confirmMenu(false);
    if (retired) setBusy((value) => value === retired.key ? '' : value);
  }, [confirmMenu]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const expandedRef = useRef<string | null>(null);
  const [outletPicker, setOutletPicker] = useState(false);
  /** Board scope (Swiggy "All Outlets"): the outlets whose orders are shown. Empty = all. */
  const [outletSelection, setOutletSelection] = useState<string[]>([]);
  const outletSelectionRef = useRef<string[]>([]);
  const boardVersionRef = useRef(0);
  const boardReadRevision = useRef(0);
  const boardRowsRef = useRef<Order[]>([]);
  const kitchenFlight = useRef<object | null>(null);
  const [boardReadState, setBoardReadState] = useState<'unknown' | 'confirmed' | 'unavailable'>('unknown');
  const boardReadStateRef = useRef<typeof boardReadState>('unknown');
  const publishBoardState = useCallback((state: typeof boardReadState) => {
    boardReadStateRef.current = state;
    if (state !== 'confirmed') retireRiderRead();
    if (state !== 'confirmed') clearHandover();
    setBoardReadState(state);
  }, [retireRiderRead, clearHandover]);
  const publishBoardRows = useCallback((rows: Order[]) => {
    const selected = expandedRef.current;
    const nextKey = riderOrderKey(rows, selected);
    if (selected && (!nextKey || nextKey !== riderOrderKey(boardRowsRef.current, selected))) {
      retireRiderRead();
      if (!nextKey) {
        expandedRef.current = null;
        setExpanded(null);
      }
    }
    boardRowsRef.current = rows;
    setOrders(rows);
    setHandoverCode((previous) => Object.fromEntries(
      Object.entries(previous).filter(([id, value]) =>
        activeHandoverCode(value) && rows.some((row) => String(row.id) === id && handoverEligible(row.status))),
    ));
  }, [retireRiderRead]);
  /** Add-outlet form (Swiggy owner app: register another restaurant). */
  const [addOutletOpen, setAddOutletOpen] = useState(false);
  const [addOutletName, setAddOutletName] = useState('');
  const [addOutletRestaurant, setAddOutletRestaurant] = useState('');
  const [addOutletLocation, setAddOutletLocation] = useState('');
  const [addOutletCuisine, setAddOutletCuisine] = useState('');
  const [search, setSearch] = useState('');
  const [orderFilter, setOrderFilter] = useState<OrderFilter>('all');
  const [catFilter, setCatFilter] = useState('');
  const [showAddDish, setShowAddDish] = useState(false);
  const [newDishName, setNewDishName] = useState('');
  const [newDishPrice, setNewDishPrice] = useState('');
  const [editPriceFor, setEditPriceFor] = useState('');
  const [editPriceValue, setEditPriceValue] = useState('');
  const [editDescriptionValue, setEditDescriptionValue] = useState('');
  /** Phase 3 dish detail drafts for the open editor (kcal/protein/carbs/fat/gst/serving/spice/meat). */
  const [detailFields, setDetailFields] = useState<Record<string, string>>({});
  const [productAddons, setProductAddons] = useState<Addon[]>([]);
  const [addonsLoadState, setAddonsLoadState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const dishEditorRef = useRef<{ generation: number; storeId: string; pid: string } | null>(null);
  const addonReadId = useRef(0);
  const addonFlight = useRef<StoreWriteOwner | null>(null);
  const addonConfirmedOwner = useRef<object | null>(null);
  const closeDishEditor = useCallback(() => {
    dishEditorRef.current = null;
    addonConfirmedOwner.current = null;
    addonReadId.current += 1;
    setEditPriceFor('');
    setProductAddons([]);
    setAddonsLoadState('idle');
  }, []);
  /** Owner's Hub store mgmt: staff, leaves, support inbox, category configs. */
  const [storeStaff, setStoreStaff] = useState<Staff[]>([]);
  const [storeLeaves, setStoreLeaves] = useState<LeaveSchedule[]>([]);
  const [storeCases, setStoreCases] = useState<SupportCase[]>([]);
  const [storeCasesLoadError, setStoreCasesLoadError] = useState('');
  const storeCasesScopeRef = useRef('');
  const supportReadId = useRef(0);
  const supportFlight = useRef<{ key: string } | null>(null);
  const supportConfirmedRef = useRef(false);
  const [supportConfirmed, setSupportConfirmed] = useState(false);
  const [supportBusy, setSupportBusy] = useState('');
  // In-memory recovery only. A missing acknowledgement does not prove failure.
  const supportRetryRef = useRef<'refresh' | 'review' | null>(null);
  const [supportRetry, setSupportRetry] = useState<'refresh' | 'review' | null>(null);
  const confirmSupport = useCallback((confirmed: boolean) => {
    supportConfirmedRef.current = confirmed;
    setSupportConfirmed(confirmed);
  }, []);
  const publishSupportRetry = useCallback((next: 'refresh' | 'review' | null) => {
    supportRetryRef.current = next;
    setSupportRetry(next);
  }, []);
  const retireSupport = useCallback(() => {
    supportReadId.current += 1;
    confirmSupport(false);
    setStoreCases([]);
    // Keep a same-scope write locked until it settles. A temporary board
    // retirement must not permit an inbox read to overtake that write.
  }, [confirmSupport]);
  const resetSupportScope = useCallback(() => {
    retireSupport();
    supportFlight.current = null;
    setSupportBusy('');
    publishSupportRetry(null);
    storeCasesScopeRef.current = '';
    setStoreCasesLoadError('');
  }, [retireSupport, publishSupportRetry]);
  const [supportCaseFilter, setSupportCaseFilter] = useState<'all' | 'OPEN' | 'RESOLVED' | 'CLOSED'>('all');
  const [supportCaseSearch, setSupportCaseSearch] = useState('');
  const [categoryConfigs, setCategoryConfigs] = useState<CategoryConfig[]>([]);
  const categoryReadId = useRef(0);
  const categoryFlight = useRef<StoreWriteOwner | null>(null);
  const categoryConfirmedRef = useRef(false);
  const [categoryConfirmed, setCategoryConfirmed] = useState(false);
  const confirmCategories = useCallback((confirmed: boolean) => {
    categoryConfirmedRef.current = confirmed;
    setCategoryConfirmed(confirmed);
  }, []);
  /** Small keyed form store for the owner screens (staff/leaves/cases/timings). */
  const [ownerForm, setOwnerForm] = useState<Record<string, string>>({});
  /** Swiggy's menu screen tabs: Menu Items | Add-ons. */
  const [menuTab, setMenuTab] = useState<'items' | 'addons'>('items');
  /** "+ Create Category" (Swiggy's menu header). */
  const [showCreateCategory, setShowCreateCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const retireCategory = useCallback((resetScope = false) => {
    categoryReadId.current += 1;
    const retired = retireStoreWrite(categoryFlight, resetScope);
    confirmCategories(false);
    setCategoryConfigs([]);
    if (resetScope) {
      setOwnerForm((form) => Object.fromEntries(Object.entries(form).filter(([key]) => !key.startsWith('cat-from:') && !key.startsWith('cat-to:'))));
      setNewCategoryName('');
      setShowCreateCategory(false);
    }
    if (retired) setBusy((value) => value === retired.key ? '' : value);
  }, [confirmCategories]);
  const retireStoreControls = useCallback((resetScope = false) => {
    storeReadId.current += 1;
    const intake = retireStoreWrite(intakeFlight, resetScope);
    const addon = retireStoreWrite(addonFlight, resetScope);
    setStore(null);
    closeDishEditor();
    retireCategory(resetScope);
    retireSupport();
    setBusy((value) => (intake && value === intake.key) || (addon && value === addon.key) ? '' : value);
  }, [closeDishEditor, retireCategory, retireSupport]);
  /** The store's add-on groups (the "Add-ons" tab). */
  const [storeAddons, setStoreAddons] = useState<{ name: string; count: number; pricePaisa: number; products: number }[]>([]);
  const [editImageUrlValue, setEditImageUrlValue] = useState('');
  const [devBusy, setDevBusy] = useState(false);
  const [muted, setMuted] = useState(false);
  const [pushSetup, setPushSetup] = useState<PushSetup | 'pending'>('pending');
  const [appActive, setAppActive] = useState(true);
  /** Bumped on silence so the ringer effect re-evaluates acked ids. */
  const [ackEpoch, setAckEpoch] = useState(0);
  /** Card whose merchant-refusal panel is open; IOOS picks productIds to 86. */
  const [rejectFor, setRejectFor] = useState<string | null>(null);
  const [rejectPicked, setRejectPicked] = useState<Set<string>>(new Set());
  const [rejectPicker, setRejectPicker] = useState(false);
  const ackedRef = useRef<Set<string>>(new Set());
  const seenEventsRef = useRef<Set<string>>(new Set());
  /** One-shot guard: the cold-start tap is read at most once per app session. */
  const coldStartRef = useRef<boolean>(false);
  const firstLoad = useRef(true);
  /** Invalidate async reads when auth changes; a prior session token must not repopulate a new session. */
  const authGenerationRef = useRef(0);
  const pendingLoadRef = useRef(false);
  const loadRef = useRef<((opts?: { quiet?: boolean }) => Promise<void>) | null>(null);

  const hasHandoverCode = Object.keys(handoverCode).length > 0;
  const fastClock = hasHandoverCode || orders.some((o) => primaryCta(String(o.status)) !== null);
  // No UI countdown work while signed out or backgrounded. Server polling,
  // sockets and notification registration have their own independent lifecycles.
  const now = useNow(fastClock ? 1_000 : 30_000, Boolean(token) && appActive);
  useEffect(() => {
    if (!hasHandoverCode) return;
    const clock = Math.max(now, Date.now());
    setHandoverCode((previous) => {
      const valid = Object.entries(previous).filter(([, value]) => activeHandoverCode(value, clock));
      // Keep the same object when nothing changed; don't extend fast ticks
      // merely because an expired code remains in the in-memory map.
      return valid.length === Object.keys(previous).length ? previous : Object.fromEntries(valid);
    });
  }, [now, hasHandoverCode, appActive]);

  const say = useCallback((msg: string, tone: Tone = 'neutral') => {
    setToast({ msg, tone });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast({ msg: '', tone: 'neutral' }), 4200);
    AccessibilityInfo.announceForAccessibility(msg);
  }, []);

  /** Clear all account-owned data before a session token change or session expiry. */
  const clearAccountSessionData = useCallback(() => {
    setMe(null);
    setStoreId('');
    setStore(null);
    storeReadId.current += 1;
    menuReadId.current += 1;
    intakeFlight.current = null;
    menuFlight.current = null;
    addonFlight.current = null;
    categoryReadId.current += 1;
    categoryFlight.current = null;
    confirmCategories(false);
    settlementFlight.current = null;
    confirmMenu(false);
    boardReadRevision.current += 1;
    kitchenFlight.current = null;
    publishBoardRows([]);
    publishBoardState('unknown');
    retireMenu(true);
    retireStoreControls(true);
    setProducts([]);
    productsScopeRef.current = '';
    resetSupportScope();
    setSettlements([]);
    setSettlementsLoadState('idle');
    setExportingStatements(false);
    setFeedback([]);
    setFeedbackQ('');
    setAuthPhone('');
    setAuthOtp('');
    setAuthStage('phone');
    setAuthError('');
    setAuthPolicy(null);
    setFeedbackStars(0);
    setDishRatings([]);
    setAdCampaigns([]);
    setMyStores([]);
    reportRangeVersion.current += 1;
    reportFlight.current = null;
    setReportRangeLoading(false);
    setReport(null);
    setBusiness(null);
    setMetrics(null);
    clearTimeline();
    setRealCounts(null);
    setSparkAnswer('');
    setNotifications([]);
    setUnreadCount(0);
    setNotifOpen(false);
    setNotifBusy(false);
    setNotifError('');
    setRiderInfo({});
    setAcceptFor('');
    setPrepDraft('');
    handoverDetailVersion.current += 1;
    handoverFlagVersion.current += 1;
    handoverFlight.current = null;
    expandedRef.current = null;
    setHandoverCode({});
    setHandoverEnabled(false);
    setHandoverBusy('');
    ackedRef.current.clear();
    seenEventsRef.current.clear();
    coldStartRef.current = false;
    setOutletSelection([]);
    outletSelectionRef.current = [];
    boardVersionRef.current += 1;
    setOutletPicker(false);
    setAddOutletOpen(false);
    setAddOutletName('');
    setAddOutletRestaurant('');
    setAddOutletLocation('');
    setAddOutletCuisine('');
    setSearch('');
    setOrderFilter('all');
    setCatFilter('');
    setShowAddDish(false);
    setNewDishName('');
    setNewDishPrice('');
    closeDishEditor();
    setEditPriceValue('');
    setEditDescriptionValue('');
    setDetailFields({});
    setStoreStaff([]);
    setStoreLeaves([]);
    setStoreCases([]);
    storeCasesScopeRef.current = '';
    setCategoryConfigs([]);
    setOwnerForm({});
    setStoreAddons([]);
    setMenuTab('items');
    setShowCreateCategory(false);
    setNewCategoryName('');
    setEditImageUrlValue('');
    setHubTab('overview');
    setBusinessTab('sales');
    setRatingRange('week');
    setExpanded(null);
    setRejectFor(null);
    setRejectPicked(new Set());
    setRejectPicker(false);
    setTab('home');
    setBusy('');
    setSyncIssue('');
    setLastLoadedAt(0);
    setLoading(false);
    setRefreshing(false);
    setLive(false);
  }, [clearTimeline, closeDishEditor, publishBoardRows, publishBoardState, retireMenu, retireStoreControls, resetSupportScope]);

  const api = useMemo(
    () =>
      createApiClient({
        baseUrl: API_BASE,
        getToken: () => token || null,
        getSessionGeneration: () => authGenerationRef.current,
        getSupportActor: () => storeCasesScopeRef.current || null,
        supportRetryStore: async () => SecureStore,
        onUnauthorized: () => {
          if (token) {
            void queuePendingPartnerLogout(token)
              .then(() => flushPendingPartnerLogouts(API_BASE))
              .catch(() => {});
          }
          authGenerationRef.current += 1;
          pendingLoadRef.current = false;
          void SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => {});
          setToken('');
          setTokenDraft('');
          clearAccountSessionData();
          say('Session expired — sign in again', 'warning');
        },
      }),
    [token, say, clearAccountSessionData],
  );

  useEffect(() => {
    void (async () => {
      // A previous offline sign-out is retried before restoring/registering
      // another account on this installation.
      await flushPendingPartnerLogouts(API_BASE);
      const legacy = await AsyncStorage.getItem(TOKEN_KEY).catch(() => null);
      if (legacy) {
        try {
          await SecureStore.setItemAsync(TOKEN_KEY, legacy);
          const verified = await SecureStore.getItemAsync(TOKEN_KEY);
          if (verified === legacy) await AsyncStorage.removeItem(TOKEN_KEY);
        } catch {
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

  const signIn = useCallback(
    async (raw: string) => {
      const t = raw.trim();
      if (!t) {
        say('Paste a partner session token first', 'warning');
        return;
      }
      // Revoke the previous login and release its push mapping before switching
      // accounts. If offline, queue the old credential in SecureStore for <=24h.
      if (token && token !== t) {
        await queuePendingPartnerLogout(token).catch(() => {});
      }
      await flushPendingPartnerLogouts(API_BASE);
      // Invalidate all reads made with the previous session token and clear account-owned UI immediately.
      authGenerationRef.current += 1;
      clearAccountSessionData();
      setToken(t);
      setTokenDraft(t);
      await SecureStore.setItemAsync(TOKEN_KEY, t);
    },
    [say, clearAccountSessionData, token],
  );

  const devLogin = useCallback(
    async (userId: string, role: string, storeId?: string) => {
      setDevBusy(true);
      try {
        const r = await fetch(`${API_BASE}/auth/dev-login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId, role, storeId }),
        });
        const j = (await r.json()) as { token?: string; message?: string };
        if (!r.ok || !j.token) throw new Error(j.message ?? `HTTP ${r.status}`);
        await signIn(j.token);
      } catch (e) {
        say(friendlyError(e), 'error');
      } finally {
        setDevBusy(false);
      }
    },
    [signIn, say],
  );

  /** POST /auth/otp/send — phone-only step. */
  const requestOtp = useCallback(
    async () => {
      const phone = toPhoneE164(authPhone);
      if (!phone) {
        setAuthError('Enter a valid 10-digit phone');
        return;
      }
      setOtpBusy(true);
      setAuthError('');
      try {
        const r = await fetch(`${API_BASE}/auth/otp/send`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone, role: 'partner' }),
        });
        const j = (await r.json()) as {
          ok?: boolean;
          message?: string;
          error?: { message?: string };
          otpLength?: number;
          expiresIn?: number;
          resendAfter?: number;
          remainingAttempts?: number;
        };
        if (!r.ok || !j.ok) throw new Error(j.error?.message ?? j.message ?? `HTTP ${r.status}`);
        if (j.otpLength && j.expiresIn && j.remainingAttempts !== undefined) {
          setAuthPolicy({
            otpLength: j.otpLength,
            expiresIn: j.expiresIn,
            resendAfter: j.resendAfter,
            remainingAttempts: j.remainingAttempts,
          });
        }
        setAuthStage('otp');
        say(`OTP sent to ${phone}`, 'info');
      } catch (e) {
        const msg = friendlyError(e);
        setAuthError(msg);
        say(msg, 'error');
      } finally {
        setOtpBusy(false);
      }
    },
    [authPhone, say],
  );

  /** POST /auth/otp/verify (role=partner matches the DB user) — then signIn token. */
  const verifyOtp = useCallback(
    async () => {
      const phone = toPhoneE164(authPhone);
      const code = authOtp.trim();
      if (!phone || code.length !== 6) {
        say('Enter the 6-digit OTP', 'warning');
        return;
      }
      setOtpBusy(true);
      try {
        const r = await fetch(`${API_BASE}/auth/otp/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone, code, role: 'partner' }),
        });
        const j = (await r.json()) as { token?: string; message?: string; error?: { message?: string } };
        if (!r.ok || !j.token) throw new Error(j.error?.message ?? j.message ?? `HTTP ${r.status}`);
        await signIn(j.token);
        setAuthStage('phone');
        setAuthOtp('');
        setAuthError('');
        setAuthPolicy(null);
      } catch (e) {
        const msg = friendlyError(e);
        setAuthError(msg);
        say(msg, 'error');
      } finally {
        setOtpBusy(false);
      }
    },
    [authPhone, authOtp, signIn, say],
  );

  const signOut = useCallback(async () => {
    // Queue the server revocation before clearing local credentials. The retry
    // record contains the old bearer only in SecureStore and expires after 24h.
    if (token) await queuePendingPartnerLogout(token).catch(() => {});
    authGenerationRef.current += 1;
    pendingLoadRef.current = false;
    // Clear the previous account from the UI before the network retry yields.
    setToken('');
    setTokenDraft('');
    clearAccountSessionData();
    await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => {});
    void flushPendingPartnerLogouts(API_BASE);
    say('Signed out');
  }, [say, clearAccountSessionData, token]);

  const loadInFlight = useRef(false);
  // Capture the generation with this token-bound API client. A delayed callback
  // from an old socket/render must not start a request using the old session token.
  const loadGeneration = authGenerationRef.current;
  const load = useCallback(
    async (opts: { quiet?: boolean } = {}) => {
      const generation = loadGeneration;
      const boardVersion = boardVersionRef.current;
      const boardRevision = boardReadRevision.current;
      const rangeVersion = reportRangeVersion.current;
      const days = reportDaysRef.current;
      const isCurrentSession = () => generation === authGenerationRef.current && boardVersion === boardVersionRef.current;
      const currentRange = () => isCurrentSession() && rangeVersion === reportRangeVersion.current;
      const currentBoard = () => isCurrentSession() && boardRevision === boardReadRevision.current && !kitchenFlight.current;
      let boardPublished = false;
      if (!isCurrentSession()) return;
      if (loadInFlight.current) {
        pendingLoadRef.current = true;
        return;
      }
      loadInFlight.current = true;
      if (!opts.quiet) setLoading(true);
      try {
        const u = await api.me();
        if (!isCurrentSession()) return;
        setMe(u);
        const sid = (u.storeId as string | undefined) || '';
        const productsScope = `${String(u.sub ?? '')}|${String(u.role ?? '')}|${sid}`;
        if (productsScopeRef.current !== productsScope) {
          // Never display a prior account/outlet catalog while a new scope loads.
          productsScopeRef.current = productsScope;
          setLastLoadedAt(0);
          retireMenu(true);
          retireStoreControls(true);
          retireRiderRead();
          expandedRef.current = null;
          setExpanded(null);
          resetSupportScope();
          reportFlight.current = null;
          reportRequestIds.current.business += 1;
          reportRequestIds.current.store += 1;
          reportRequestIds.current.metrics += 1;
          setReportRangeLoading(false);
          setBusiness(null);
          setReport(null);
          setMetrics(null);
          closeDishEditor();
          menuReadId.current += 1;
          storeReadId.current += 1;
          categoryReadId.current += 1;
          confirmCategories(false);
          setCategoryConfigs([]);
          confirmMenu(false);
          setProducts([]);
          setStore(null);
        }
        setStoreId(sid);

        let menuReadFailed = false;
        if (sid) {
          const request = intakeFlight.current ? null : ++storeReadId.current;
          const current = () => isCurrentSession() && request !== null && request === storeReadId.current && !intakeFlight.current;
          try {
            const result = request === null ? null : await api.getStore(sid);
            if (!isCurrentSession()) return;
            if (result && current()) setStore(result);
          } catch {
            if (!isCurrentSession()) return;
            if (current()) setStore(null);
          }
        } else {
          setStore(null);
        }

        // Outlets first: the board scope decides which stores' orders we pull.
        let outlets: { id: string; name: string; isOpen: boolean; intakeMode: string; approvedAt: string | null; location: string | null }[] = [];
        try {
          const response = await api.listMyStores();
          if (!isCurrentSession()) return;
          outlets = response.stores ?? [];
          setMyStores(outlets);
        } catch {
          if (!isCurrentSession()) return;
          if (u.role === 'partner') {
            // Fail closed: without a verified outlet list, never query an unscoped partner order board.
            setMyStores([]);
            if (currentBoard()) { publishBoardRows([]); publishBoardState('unavailable'); }
            retireMenu();
            retireStoreControls();
            setProducts([]);
            reportFlight.current = null;
            reportRequestIds.current.business += 1;
            reportRequestIds.current.store += 1;
            reportRequestIds.current.metrics += 1;
            setReportRangeLoading(false);
            setBusiness(null);
            setReport(null);
            setMetrics(null);
            setRealCounts(null);
            setSyncIssue('Outlet access could not be verified. Orders are hidden until outlet access can be refreshed.');
            return;
          }
          outlets = [];
          setMyStores(outlets);
        }

        // Partner order reads are always explicitly limited to currently verified owned outlets.
        // An empty outlet list is not permission to fall back to listOrders(undefined).
        const selectedScope = scopedOutletIds(outlets, outletSelectionRef.current);
        // A persisted selection may reference deleted/transferred outlets; recover to verified owned outlets.
        const scope = selectedScope.length > 0 ? selectedScope : outlets.map((outlet) => outlet.id);
        const boardScope = u.role === 'partner' ? scope : undefined;
        if (u.role === 'partner' && scope.length === 0) {
          if (currentBoard()) { publishBoardRows([]); publishBoardState('unavailable'); }
          retireMenu();
          retireStoreControls();
          setProducts([]);
          reportFlight.current = null;
          reportRequestIds.current.business += 1;
          reportRequestIds.current.store += 1;
          reportRequestIds.current.metrics += 1;
          setReportRangeLoading(false);
          setBusiness(null);
          setReport(null);
          setMetrics(null);
          setRealCounts(null);
          setSyncIssue('No outlets are currently available to this partner account. Verify outlet access before loading orders.');
          return;
        }
        const all = await api.listOrders(boardScope ? { storeIds: boardScope } : undefined);
        if (!isCurrentSession()) return;
        const inRoles = RESTAURANT_ROLES.has(String(u.role));
        if (currentBoard()) {
          publishBoardRows(inRoles ? all : []);
          publishBoardState('confirmed');
          setLastLoadedAt(Date.now());
          boardPublished = true;
        }

        // The order board is time-critical; finance is independent and must not hold its refresh.
        if (u.role === 'partner') {
          setSettlements((rows) => rows.every((row) => row.payeeId === u.sub && row.payeeType === 'partner') ? rows : []);
          if (settlementFlight.current?.generation !== generation) {
            const owner = { generation };
            settlementFlight.current = owner;
            const current = () => generation === authGenerationRef.current && settlementFlight.current === owner;
            setSettlementsLoadState('loading');
            void api.listMySettlements(50).then((response) => {
              if (!current()) return;
              setSettlements([...assertPartnerSettlementOwnership(response, u.sub)]);
              setSettlementsLoadState('ready');
            }).catch(() => {
              if (current()) setSettlementsLoadState('error');
            }).finally(() => {
              if (settlementFlight.current === owner) settlementFlight.current = null;
            });
          }
        } else {
          settlementFlight.current = null;
          setSettlements([]);
          setSettlementsLoadState('idle');
        }

        // Reports are read-only and not a prerequisite for the next board refresh.
        // Keep one sequential batch per verified account/outlet/range; a retired
        // batch cannot publish results or start its next report.
        if (currentRange()) {
          const key = JSON.stringify([generation, boardVersion, rangeVersion, u.sub, u.role, sid, [...(boardScope ?? [])].sort()]);
          if (reportFlight.current?.key !== key) {
            const owner = { key };
            reportFlight.current = owner;
            const batchCurrent = () => currentRange() && reportFlight.current === owner;
            const businessRequest = ++reportRequestIds.current.business;
            const storeRequest = ++reportRequestIds.current.store;
            const metricsRequest = ++reportRequestIds.current.metrics;
            setReportRangeLoading(Boolean(sid));
            if (u.role !== 'partner' || !boardScope) setBusiness(null);
            if (!sid) {
              setReport(null);
              setMetrics(null);
            }
            void runScopedReportReads(batchCurrent, [
              async () => {
                if (u.role !== 'partner' || !boardScope) return;
                const current = () => batchCurrent() && businessRequest === reportRequestIds.current.business;
                try {
                  const result = await api.getBusinessReport({ days, storeIds: boardScope });
                  if (current()) setBusiness(result);
                } catch {
                  if (current()) setBusiness(null);
                }
              },
              async () => {
                if (!sid) return;
                const current = () => batchCurrent() && storeRequest === reportRequestIds.current.store;
                try {
                  const result = await api.getStoreReport(sid, days);
                  if (current()) setReport(result);
                } catch {
                  if (current()) setReport(null);
                } finally {
                  if (current()) setReportRangeLoading(false);
                }
              },
              async () => {
                if (!sid) return;
                const current = () => batchCurrent() && metricsRequest === reportRequestIds.current.metrics;
                try {
                  const result = await api.getStoreMetrics(sid, days);
                  if (current()) setMetrics(result);
                } catch {
                  if (current()) setMetrics(null);
                }
              },
            ]).finally(() => {
              if (reportFlight.current === owner) {
                if (batchCurrent()) setReportRangeLoading(false);
                reportFlight.current = null;
              }
            });
          }
        }

        // Ordinal counts: retain the loaded-window fallback if the count endpoint is unavailable.
        if (inRoles && sid) {
          const buyerIds = [...new Set(all.map((o) => String(o.buyerId ?? '')).filter(Boolean))];
          if (buyerIds.length) {
            const counts = await api.customerOrderCounts(sid, buyerIds).catch(() => null);
            if (!isCurrentSession()) return;
            setRealCounts(counts);
          } else {
            setRealCounts(null);
          }
        } else {
          setRealCounts(null);
        }

        if (sid) {
          const menuRequest = menuFlight.current ? null : ++menuReadId.current;
          const currentMenu = () => isCurrentSession() && menuRequest !== null && menuRequest === menuReadId.current && !menuFlight.current;
          try {
            const result = menuRequest === null ? null : await api.listStoreProducts(sid, { includeUnlisted: true });
            if (!isCurrentSession()) return;
            if (result !== null && currentMenu()) {
              setProducts(result);
              confirmMenu(true);
            }
          } catch (e) {
            if (!isCurrentSession()) return;
            // Preserve the last confirmed catalog for this authenticated account/outlet.
            if (currentMenu()) {
              menuReadFailed = true;
              confirmMenu(false);
              setSyncIssue((current) => current || `Menu unavailable: ${friendlyError(e)}`);
            }
          }
          try {
            const result = await api.listStoreRatings(sid, 10);
            if (!isCurrentSession()) return;
            setFeedback(result.items);
          } catch {
            if (!isCurrentSession()) return;
            setFeedback([]);
          }
          // Dish ratings inherit stars of the rated orders they shipped in.
          try {
            const result = await api.dishRatings(sid, 8);
            if (!isCurrentSession()) return;
            setDishRatings(result);
          } catch {
            if (!isCurrentSession()) return;
            setDishRatings([]);
          }
          try {
            const result = await api.listStoreAddons(sid);
            if (!isCurrentSession()) return;
            setStoreAddons(result.addons ?? []);
          } catch {
            if (!isCurrentSession()) return;
            setStoreAddons([]);
          }
          // Partner-only campaign read: 403 denies access; an empty list means no campaigns.
          if (u.role === 'partner' || u.role === 'admin') {
            try {
              const result = await api.listAdCampaigns(sid);
              if (!isCurrentSession()) return;
              setAdCampaigns(result);
            } catch {
              if (!isCurrentSession()) return;
              setAdCampaigns([]);
            }
          } else {
            setAdCampaigns([]);
          }
          if (OWNER_ROLES.has(String(u.role))) {
            const supportScopeKey = `${String(u.sub ?? '')}|${String(u.role ?? '')}|${sid}`;
            if (storeCasesScopeRef.current !== supportScopeKey) {
              resetSupportScope();
              storeCasesScopeRef.current = supportScopeKey;
              setStoreCases([]);
              setStoreCasesLoadError('');
              setSupportCaseFilter('all');
              setSupportCaseSearch('');
              setOwnerForm((form) => Object.fromEntries(
                Object.entries(form).filter(([key]) => !key.startsWith('case-')),
              ));
            }
            try {
              const result = await api.getStoreStaff(sid);
              if (!isCurrentSession()) return;
              setStoreStaff(result);
            } catch {
              if (!isCurrentSession()) return;
              setStoreStaff([]);
            }
            try {
              const result = await api.getStoreLeaves(sid);
              if (!isCurrentSession()) return;
              setStoreLeaves(result);
            } catch {
              if (!isCurrentSession()) return;
              setStoreLeaves([]);
            }
            const supportRequest = supportFlight.current ? null : ++supportReadId.current;
            const retrySnapshot = supportRetryRef.current;
            const currentSupport = () => isCurrentSession() && storeCasesScopeRef.current === supportScopeKey &&
              productsScopeRef.current === supportScopeKey && supportRequest !== null &&
              supportRequest === supportReadId.current && !supportFlight.current;
            try {
              const result = supportRequest === null ? null : await api.getStoreSupportCases(sid);
              if (!isCurrentSession()) return;
              if (result !== null && currentSupport()) {
                setStoreCases(result);
                setStoreCasesLoadError('');
                confirmSupport(true);
                if (retrySnapshot && supportRetryRef.current === retrySnapshot) publishSupportRetry('review');
              }
            } catch {
              if (!isCurrentSession()) return;
              if (currentSupport()) {
                confirmSupport(false);
                setStoreCasesLoadError('Support cases could not be refreshed. Pull down to retry; showing the last confirmed cases.');
              }
            }
            const categoryRequest = categoryFlight.current ? null : ++categoryReadId.current;
            const currentCategory = () => isCurrentSession() && categoryRequest !== null &&
              categoryRequest === categoryReadId.current && !categoryFlight.current;
            try {
              const result = categoryRequest === null ? null : await api.getStoreCategories(sid);
              if (!isCurrentSession()) return;
              if (result !== null && currentCategory()) {
                setCategoryConfigs(result);
                confirmCategories(true);
              }
            } catch {
              if (!isCurrentSession()) return;
              if (currentCategory()) confirmCategories(false);
            }
          } else {
            setStoreStaff([]);
            setStoreLeaves([]);
            setStoreCases([]);
            setStoreCasesLoadError('');
            resetSupportScope();
            setSupportCaseFilter('all');
            setSupportCaseSearch('');
            setOwnerForm((form) => Object.fromEntries(
              Object.entries(form).filter(([key]) => !key.startsWith('case-')),
            ));
            retireCategory(true);
          }
        } else {
          setProducts([]);
          confirmMenu(false);
          setFeedback([]);
          setDishRatings([]);
          setStoreAddons([]);
          setAdCampaigns([]);
          setStoreStaff([]);
          setStoreLeaves([]);
          setStoreCases([]);
          setStoreCasesLoadError('');
          resetSupportScope();
          setSupportCaseFilter('all');
          setSupportCaseSearch('');
          setOwnerForm((form) => Object.fromEntries(
            Object.entries(form).filter(([key]) => !key.startsWith('case-')),
          ));
          retireCategory(true);
        }

        if (!isCurrentSession()) return;
        // Only a current authoritative board and confirmed menu can clear this warning.
        if (boardPublished && currentBoard() && !menuReadFailed && (!sid || menuConfirmedRef.current)) setSyncIssue('');
      } catch (e) {
        if (!isCurrentSession()) return;
        if (currentBoard() && !boardPublished) publishBoardState('unavailable');
        const msg = friendlyError(e);
        setSyncIssue(msg);
        say(msg, 'error');
      } finally {
        if (isCurrentSession()) setLoading(false);
        loadInFlight.current = false;
        if (pendingLoadRef.current) {
          pendingLoadRef.current = false;
          void loadRef.current?.({ quiet: true });
        } else if (isCurrentSession()) {
          setRefreshing(false);
        }
      }
    },
    [api, say, loadGeneration, closeDishEditor, publishBoardRows, publishBoardState, confirmMenu, retireMenu, confirmCategories, retireStoreControls, retireCategory, confirmSupport, publishSupportRetry, resetSupportScope, retireRiderRead],
  );
  loadRef.current = load;

  // Rollout truth is re-checked on every account/store/app-active change.
  useEffect(() => {
    const version = ++handoverFlagVersion.current;
    let active = true;
    setHandoverEnabled(false);
    clearHandover();
    if (token && me && appActive && RESTAURANT_ROLES.has(String(me.role))) {
      void api.getFlag('pickup_handover_verification').then((flag) => {
        if (active && version === handoverFlagVersion.current && loadGeneration === authGenerationRef.current) {
          setHandoverEnabled(restaurantHandoverFlagEnabled(flag));
        }
      }).catch(() => {
        if (active && version === handoverFlagVersion.current) setHandoverEnabled(false);
      });
    }
    return () => { active = false; };
  }, [api, token, me?.sub, me?.role, storeId, appActive, loadGeneration, clearHandover]);

  useEffect(() => {
    if (!booting && token) void load();
  }, [booting, token, load]);

  const liveRef = useRef(false);

  useEffect(() => {
    if (!token) return;
    const socketGeneration = loadGeneration;
    let disposed = false;
    const isCurrentSocket = () => !disposed && socketGeneration === authGenerationRef.current;
    const foreground = AppState.currentState === 'active' || AppState.currentState == null;
    setAppActive(foreground);
    const gate = createForegroundReadGate(foreground, () => {
      if (isCurrentSocket()) void load({ quiet: true });
    });
    const sock = connectOpsSocket({
      url: WS_URL,
      getToken: () => (isCurrentSocket() ? token : null),
      onEvent: () => gate.signal(),
      onStatus: (s) => {
        if (!isCurrentSocket()) return;
        const open = s === 'open';
        if (open && !liveRef.current) {
          AccessibilityInfo.announceForAccessibility('Live updates connected');
          // Transport connectivity is not proof that the board is synchronized.
          gate.signal();
        }
        liveRef.current = open;
        setLive(open);
      },
    });
    const poll = setInterval(() => gate.signal(), 60_000);
    const sub = AppState.addEventListener('change', (s) => {
      if (!isCurrentSocket()) return;
      const foreground = s === 'active';
      setAppActive(foreground);
      if (!foreground) clearHandover();
      gate.setActive(s === 'active');
    });
    return () => {
      disposed = true;
      gate.stop();
      sock.close();
      clearInterval(poll);
      sub.remove();
      liveRef.current = false;
      setLive(false);
    };
  }, [token, load, loadGeneration]);

  useEffect(() => {
    void AsyncStorage.getItem(ALERTS_KEY).then((v) => {
      if (v === 'off') setMuted(true);
    });
  }, []);

  // Keep the OS device token in sync. Retry on foreground after transient
  // network failures; native token rotation is persisted immediately.
  useEffect(() => {
    if (!token) {
      setPushSetup('pending');
      return;
    }

    let active = true;
    const generation = loadGeneration;
    const current = () => active && generation === authGenerationRef.current;
    let registering = false;
    let refreshQueued = false;
    let latestRotatedToken = '';
    // All token writers share one queue. If the initial token read resolves
    // after an OS rotation, persist the newer rotated token, never the stale read.
    let registrationQueue: Promise<unknown> = Promise.resolve();
    const register = (deviceToken: string, platform?: string) => {
      const write = registrationQueue.then(() => {
        if (!current()) throw new Error('Push registration session changed');
        return api.registerDeviceToken(latestRotatedToken || deviceToken, platform);
      });
      registrationQueue = write.then(() => undefined, () => undefined);
      return write;
    };

    const stopTokenListener = subscribeToPushTokenChanges(
      register,
      (status) => {
        if (active) setPushSetup(status);
      },
      (rotatedToken) => {
        latestRotatedToken = rotatedToken;
      },
    );

    const syncRegistration = async (requestPermission: boolean) => {
      if (!current()) return;
      if (registering) {
        refreshQueued = true;
        return;
      }
      registering = true;
      try {
        // Do not let a stale account registration race ahead of a queued logout.
        const previousAccountRevoked = await flushPendingPartnerLogouts(API_BASE);
        if (!current()) return;
        if (!previousAccountRevoked) {
          if (current()) setPushSetup('error');
          return;
        }
        const status = requestPermission
          ? await registerForPush(register)
          : await refreshPushRegistration(register);
        if (current()) setPushSetup(status);
      } finally {
        registering = false;
        if (current() && refreshQueued) {
          refreshQueued = false;
          void syncRegistration(false);
        }
      }
    };

    void syncRegistration(true);
    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void flushPendingPartnerLogouts(API_BASE);
        void syncRegistration(false);
      }
    });

    return () => {
      active = false;
      stopTokenListener();
      appStateSubscription.remove();
    };
  }, [token, api, loadGeneration]);

  // Push arrivals/taps: dedupe by order, then reconcile the board. A tap also
  // jumps to the Orders tab with the search focused on that order.
  useEffect(() => {
    if (!token) return;
    const subscriptionGeneration = loadGeneration;
    const isCurrentSubscription = () => subscriptionGeneration === authGenerationRef.current;
    return subscribeToOrderPush((e) => {
      if (!isCurrentSubscription()) return;
      const key = eventKey(e);
      if (key) {
        if (freshEventKeys(seenEventsRef.current, [key]).length === 0) return;
        seenEventsRef.current.add(key);
      }
      if (e.source === 'tapped' && e.orderId) {
        setTab('orders');
        setSearch(e.orderId);
      }
      void load({ quiet: true });
    });
  }, [token, load, loadGeneration]);

  // Cold start (app terminated): the tap that launched us is never delivered to
  // the response listener — read it once, after auth is present.
  useEffect(() => {
    if (!token || coldStartRef.current) return;
    const coldStartGeneration = loadGeneration;
    const isCurrentColdStart = () => coldStartGeneration === authGenerationRef.current;
    coldStartRef.current = true;
    void initialOrderPush().then((e) => {
      if (!isCurrentColdStart() || !e?.orderId) return;
      setTab('orders');
      setSearch(e.orderId);
      void load({ quiet: true });
    });
  }, [token, load, loadGeneration]);

  const onRefresh = useCallback(() => {
    if (loadGeneration !== authGenerationRef.current) return;
    setRefreshing(true);
    // The real loader clears the spinner only after draining a queued read.
    void load({ quiet: true });
  }, [load, loadGeneration]);

  const run = useCallback(
    async (key: string, fn: () => Promise<string>) => {
      const generation = loadGeneration;
      if (generation !== authGenerationRef.current) return;
      // Scope duplicate-submit locks to the current account. An old request's
      // finally block must never release a new account's same-named action.
      const flightKey = `${generation}:${key}`;
      if (inFlight.current.has(flightKey)) return;
      inFlight.current.add(flightKey);
      setBusy(key);
      try {
        const message = await fn();
        if (generation === authGenerationRef.current && message) say(message, 'success');
      } catch (e) {
        if (generation === authGenerationRef.current) {
          say(friendlyError(e), 'error');
          if (isStale(e)) void load({ quiet: true });
        }
      } finally {
        inFlight.current.delete(flightKey);
        if (generation === authGenerationRef.current) setBusy('');
      }
    },
    [say, load, loadGeneration],
  );

  // Capture the render's board scope. Old confirmations cannot act on a newly
  // selected outlet or a superseded order snapshot.
  const actionBoardVersion = boardVersionRef.current;
  const canActOnBoard = (o: Order) =>
    loadGeneration === authGenerationRef.current && actionBoardVersion === boardVersionRef.current &&
    boardReadStateRef.current === 'confirmed' && !kitchenFlight.current && boardRowsRef.current.includes(o);
  const runKitchen = async (o: Order, key: string, write: () => Promise<unknown>, message: string) => {
    if (!canActOnBoard(o)) {
      if (loadGeneration === authGenerationRef.current && actionBoardVersion === boardVersionRef.current)
        say(t(lang, 'orders.syncUnknownSub'), 'warning');
      return;
    }
    const flight = {};
    kitchenFlight.current = flight;
    boardReadRevision.current += 1;
    publishBoardState('unknown');
    setBusy(key);
    const sameSession = () => loadGeneration === authGenerationRef.current;
    const current = () => sameSession() && actionBoardVersion === boardVersionRef.current && kitchenFlight.current === flight;
    try {
      await write();
      if (current()) say(message, 'success');
    } catch (e) {
      if (current()) {
        // An HTTP/transport failure may be a lost acknowledgement.
        // Keep the board unconfirmed until a fresh read, never replay the write.
        say(t(lang, 'orders.actionUnconfirmed'), 'warning');
      }
    } finally {
      if (sameSession() && kitchenFlight.current === flight) {
        kitchenFlight.current = null;
        boardReadRevision.current += 1;
        setBusy(cur => cur === key ? '' : cur);
        // load coalesces with an existing read; its trailing read must confirm
        // the new revision before any further kitchen action can start.
        void loadRef.current?.({ quiet: true });
      }
    }
  };
  const advance = (o: Order, to: string, opts?: { prepMinutes?: number }) =>
    runKitchen(o, `${o.id}:${to}`, () => api.transitionOrderStatus(String(o.id), to, opts),
      `${to} · ${short(String(o.id))}`);

  /** NEW → Accept asks for prep minutes first; blank means "not declared". */
  const startAccept = (o: Order) => {
    if (!canActOnBoard(o)) return;
    setAcceptFor(String(o.id));
    setPrepDraft(String(o.storeId) === storeId && store?.prepMinutes ? String(store.prepMinutes) : '');
  };

  const confirmAccept = (o: Order) => {
    if (!canActOnBoard(o)) return;
    const parsed = parsePrepMinutes(prepDraft);
    if (parsed.error) {
      say(parsed.error, 'warning');
      return;
    }
    setAcceptFor('');
    void advance(o, 'STORE_ACCEPTED', parsed.minutes ? { prepMinutes: parsed.minutes } : undefined);
  };

  /** Read-only assignment details belong to a confirmed, currently expanded row. */
  const loadRider = useCallback(
    async (orderId: string) => {
      const generation = loadGeneration;
      const boardVersion = boardVersionRef.current;
      const scope = productsScopeRef.current;
      const key = riderOrderKey(boardRowsRef.current, orderId);
      if (!appActive || !key || generation !== authGenerationRef.current ||
          boardReadStateRef.current !== 'confirmed' || expandedRef.current !== orderId) return;
      const request = ++riderReadId.current;
      const current = () => generation === authGenerationRef.current && boardVersion === boardVersionRef.current &&
        scope === productsScopeRef.current && request === riderReadId.current && expandedRef.current === orderId &&
        boardReadStateRef.current === 'confirmed' && key === riderOrderKey(boardRowsRef.current, orderId);
      await readScopedRider(orderId, current, () => api.getDispatchAssignment(orderId), (value) => {
        setRiderInfo({ [orderId]: value });
      });
    },
    [api, appActive, loadGeneration],
  );
  const expandedRiderKey = useMemo(() => riderOrderKey(orders, expanded), [orders, expanded]);
  useEffect(() => {
    if (!token || !appActive || tab !== 'orders' || boardReadState !== 'confirmed' || !expanded || !expandedRiderKey) return;
    void loadRider(expanded);
    return () => { riderReadId.current += 1; };
  }, [token, appActive, tab, boardReadState, expanded, expandedRiderKey, loadRider]);

  /** MAC confirm is destructive: the buyer's order is cancelled. */
  const confirmMac = (o: Order) => {
    Alert.alert(t(lang, 'mac.title'), t(lang, 'mac.body'), [
      { text: t(lang, 'mac.deny'), style: 'cancel' },
      {
        text: t(lang, 'mac.confirm'),
        style: 'destructive',
        onPress: () =>
          void runKitchen(o, `mac:${String(o.id)}:confirm`, () => api.decideMerchantCancel(String(o.id), 'confirm'), 'Cancellation approved'),
      },
    ]);
  };

  const denyMac = (o: Order) =>
    runKitchen(o, `mac:${String(o.id)}:deny`, () => api.decideMerchantCancel(String(o.id), 'deny'), 'Order kept');

  /** Prefill a store support case and land on its form; the partner submits it. */
  const escalateOrder = (o: Order) => {
    const draft = orderSupportDraft(o);
    setOwnerForm((f) => ({
      ...f,
      'case-topic': 'orders',
      'case-subject': draft.subject,
      'case-body': draft.message,
    }));
    setTab('more');
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        moreScrollRef.current?.scrollTo({ y: moreAnchors.current['support'] ?? 0, animated: true }),
      ),
    );
    say('Support case prefilled — review and submit');
  };

  const notificationReadId = useRef(0);
  const notificationCountId = useRef(0);
  const notificationWrite = useRef<{ generation: number } | null>(null);

  const openNotifications = useCallback(async (show = true) => {
    const generation = loadGeneration;
    if (generation !== authGenerationRef.current) return;
    if (show) setNotifOpen(true);
    if (notificationWrite.current?.generation === generation) return;
    const requestId = ++notificationReadId.current;
    const countId = ++notificationCountId.current;
    const isCurrentSession = () => generation === authGenerationRef.current && requestId === notificationReadId.current;
    setNotifBusy(true);
    setNotifError('');
    try {
      const rows = await api.listNotifications({ limit: 30 });
      if (!isCurrentSession()) return;
      setNotifications(rows);
      const unread = await api.getNotificationUnreadCount().catch(() => null);
      if (isCurrentSession() && countId === notificationCountId.current && unread) setUnreadCount(unread.unread);
    } catch (e) {
      if (!isCurrentSession()) return;
      setNotifError(friendlyError(e));
    } finally {
      if (isCurrentSession()) setNotifBusy(false);
    }
  }, [api, loadGeneration]);

  // Read mutations are serialized per UI session. An older read or badge
  // response cannot overwrite a confirmed mutation. Reconcile from the server
  // instead of decrementing a capped-list count or assuming all unread are gone.
  const mutateNotificationRead = useCallback(async (id?: string) => {
    const generation = loadGeneration;
    if (generation !== authGenerationRef.current || notificationWrite.current?.generation === generation) return;
    const owner = { generation };
    notificationWrite.current = owner;
    notificationReadId.current += 1;
    notificationCountId.current += 1;
    setNotifBusy(true);
    setNotifError('');
    const isCurrent = () => generation === authGenerationRef.current && notificationWrite.current === owner;
    try {
      if (id === undefined) {
        await api.markAllNotificationsRead();
        if (!isCurrent()) return;
        setNotifications((rows) => rows.map((n) => ({ ...n, read: true })));
        say('Notifications marked read');
      } else {
        const updated = await api.markNotificationRead(id);
        if (!isCurrent()) return;
        setNotifications((rows) => rows.map((row) => row.id === id ? updated : row));
      }
    } catch (e) {
      if (isCurrent()) say(friendlyError(e), 'error');
    } finally {
      if (notificationWrite.current === owner) {
        notificationWrite.current = null;
        if (generation === authGenerationRef.current) await openNotifications(false);
      }
    }
  }, [api, say, loadGeneration, openNotifications]);

  const markAllNotificationsRead = useCallback(() => mutateNotificationRead(), [mutateNotificationRead]);
  const readNotification = useCallback(
    (n: Notification) => n.read ? Promise.resolve() : mutateNotificationRead(n.id),
    [mutateNotificationRead],
  );

  useEffect(() => {
    if (!token) {
      setUnreadCount(0);
      return;
    }
    const generation = loadGeneration;
    if (notificationWrite.current?.generation === generation) return;
    const countId = ++notificationCountId.current;
    let stale = false;
    void api
      .getNotificationUnreadCount()
      .then((r) => {
        if (!stale && generation === authGenerationRef.current && countId === notificationCountId.current) setUnreadCount(r.unread);
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [token, api, loadGeneration]);

  const canIssueHandover = (orderId: string) => {
    const row = boardRowsRef.current.find((o) => String(o.id) === orderId);
    return !!row && handoverEligible(row.status) && !!me &&
      RESTAURANT_ROLES.has(String(me.role)) &&
      (me.role === 'admin' || (!!storeId && String(row.storeId) === storeId)) &&
      loadGeneration === authGenerationRef.current &&
      boardReadStateRef.current === 'confirmed' &&
      !kitchenFlight.current &&
      expandedRef.current === orderId &&
      appActive;
  };

  /** Issue a pickup handover code (explicit user action only). */
  const issueHandover = async (orderId: string) => {
    if (!handoverEnabled || handoverFlight.current || !canIssueHandover(orderId)) return;
    const flight = {};
    handoverFlight.current = flight;
    const detail = handoverDetailVersion.current;
    const flagVersion = ++handoverFlagVersion.current;
    const boardVersion = boardVersionRef.current;
    const current = () =>
      handoverFlight.current === flight &&
      detail === handoverDetailVersion.current &&
      boardVersion === boardVersionRef.current &&
      canIssueHandover(orderId);
    setHandoverBusy(orderId);
    setHandoverCode({});
    let issuedRequest = false;
    try {
      const flag = await api.getFlag('pickup_handover_verification');
      if (!current() || flagVersion !== handoverFlagVersion.current) return;
      if (!restaurantHandoverFlagEnabled(flag)) {
        setHandoverEnabled(false);
        return;
      }
      issuedRequest = true;
      const result = await api.issuePickupHandover(orderId);
      if (!current()) return;
      const value: HandoverDisplayCode = { code: String(result.handoverCode ?? ''), expiresAt: result.expiresAt };
      if (String(result.orderId) !== orderId || !activeHandoverCode(value)) {
        throw new Error('Invalid or expired pickup code');
      }
      setHandoverCode({ [orderId]: value });
      say(t(lang, 'handover.issued'));
    } catch {
      if (current()) {
        if (!issuedRequest) setHandoverEnabled(false);
        say(t(lang, 'orders.actionUnconfirmed'), 'warning');
      }
      if (issuedRequest && loadGeneration === authGenerationRef.current && boardVersion === boardVersionRef.current) {
        boardReadRevision.current += 1;
        publishBoardState('unknown');
        void loadRef.current?.({ quiet: true });
      }
    } finally {
      if (handoverFlight.current === flight) {
        handoverFlight.current = null;
        if (loadGeneration === authGenerationRef.current) setHandoverBusy('');
      }
    }
  };

  /** Open the merchant refusal panel (reason codes; IOOS picks items to 86). */
  const openReject = (o: Order) => {
    if (!canActOnBoard(o)) return;
    setRejectFor(String(o.id));
    setRejectPicked(new Set());
    setRejectPicker(false);
  };

  const toggleRejectPick = (productId: string) => {
    setRejectPicked((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) next.delete(productId);
      else next.add(productId);
      return next;
    });
  };

  /** Merchant refusal with the Zomato reason set; IOOS unlists (86) the items server-side. */
  const rejectOrder = (o: Order, code: MerchantRejectCode) => {
    if (!canActOnBoard(o)) return;
    const productIds = code === 'IOOS' ? [...rejectPicked] : undefined;
    setRejectFor(null);
    setRejectPicker(false);
    return runKitchen(o, `reject:${String(o.id)}:${code}`, () => api.merchantRejectOrder(String(o.id), {
      code,
      ...(productIds && productIds.length ? { productIds } : {}),
    }), `Refused · ${short(String(o.id))}`);
  };

  /** Owner's Hub range shortcut — refetches only the report. */
  const pickReportDays = (d: number) => {
    const generation = loadGeneration;
    if (generation !== authGenerationRef.current) return;
    const rangeVersion = ++reportRangeVersion.current;
    reportFlight.current = null;
    const boardVersion = boardVersionRef.current;
    const currentRange = () => generation === authGenerationRef.current &&
      boardVersion === boardVersionRef.current && rangeVersion === reportRangeVersion.current;
    reportDaysRef.current = d;
    setReportDays(d);
    setBusiness(null);
    setReport(null);
    setMetrics(null);
    setReportRangeLoading(Boolean(storeId));
    // Business card follows the same range (one window for the scope).
    const scope = scopedOutletIds(myStores, outletSelectionRef.current);
    if (me?.role === 'partner' && scope.length > 0) {
      const request = ++reportRequestIds.current.business;
      const currentBusiness = () => currentRange() && request === reportRequestIds.current.business;
      void api
        .getBusinessReport({ days: d, storeIds: scope })
        .then((result) => {
          if (currentBusiness()) setBusiness(result);
        })
        .catch(() => {
          if (currentBusiness()) setBusiness(null);
        });
    }
    if (!storeId) return;
    const storeRequest = ++reportRequestIds.current.store;
    const currentStore = () => currentRange() && storeRequest === reportRequestIds.current.store;
    void api
      .getStoreReport(storeId, d)
      .then((result) => {
        if (currentStore()) setReport(result);
      })
      .catch(() => {
        if (currentStore()) setReport(null);
      })
      .finally(() => {
        if (currentStore()) setReportRangeLoading(false);
      });
    const metricsRequest = ++reportRequestIds.current.metrics;
    const currentMetrics = () => currentRange() && metricsRequest === reportRequestIds.current.metrics;
    void api
      .getStoreMetrics(storeId, d)
      .then((result) => {
        if (currentMetrics()) setMetrics(result);
      })
      .catch(() => {
        if (currentMetrics()) setMetrics(null);
      });
  };

  // Availability changes share a single flight. A partial batch or lost acknowledgement
  // requires a fresh server read before another menu availability mutation.
  const reloadProducts = async () => {
    const generation = loadGeneration;
    const scope = productsScopeRef.current;
    if (generation !== authGenerationRef.current || actionBoardVersion !== boardVersionRef.current || !storeId || !scope.endsWith(`|${storeId}`)) return;
    const request = ++menuReadId.current;
    const current = () => generation === authGenerationRef.current && actionBoardVersion === boardVersionRef.current && scope === productsScopeRef.current &&
      request === menuReadId.current;
    try {
      const result = await api.listStoreProducts(storeId, { includeUnlisted: true });
      if (current()) {
        setProducts(result);
        confirmMenu(true);
      }
    } catch (e) {
      if (current()) {
        confirmMenu(false);
        setSyncIssue(`Menu unavailable: ${friendlyError(e)}`);
      }
      throw e;
    }
  };

  const runAvailability = async (key: string, write: (current: () => boolean) => Promise<string>) => {
    const generation = loadGeneration;
    const scope = productsScopeRef.current;
    if (generation !== authGenerationRef.current || actionBoardVersion !== boardVersionRef.current || !storeId || !scope.endsWith(`|${storeId}`) ||
        menuFlight.current || !menuConfirmedRef.current) return;
    const owner: StoreWriteOwner = { key, retired: false };
    menuFlight.current = owner;
    const current = () => generation === authGenerationRef.current && actionBoardVersion === boardVersionRef.current && scope === productsScopeRef.current &&
      isCurrentStoreWrite(menuFlight, owner);
    menuReadId.current += 1;
    confirmMenu(false);
    setBusy(key);
    try {
      const message = await write(current);
      if (!current()) return;
      await reloadProducts();
      if (current() && menuConfirmedRef.current && message) say(message, 'success');
    } catch {
      if (!current()) return;
      say(t(lang, 'menu.updateUnconfirmed'), 'warning');
      try {
        await reloadProducts();
      } catch {
        // The last catalog remains visible but unavailable for further availability writes.
      }
    } finally {
      if (menuFlight.current === owner) {
        menuFlight.current = null;
        if (generation === authGenerationRef.current) setBusy((value) => value === key ? '' : value);
        if (generation === authGenerationRef.current && scope === productsScopeRef.current && !menuConfirmedRef.current) void loadRef.current?.({ quiet: true });
      }
    }
  };

  /** Put every 86'd dish back on the menu (86 is manual — nothing resets at open). */
  const restockAll = () =>
    runAvailability('restock-all', async (current) => {
      const ids = restockIds(products);
      const completed = await restockMenuBatch(ids, current, (id) => api.patchProduct(id, { listed: true }));
      if (!completed) return '';
      return `Back on menu · ${ids.length} ${ids.length === 1 ? 'dish' : 'dishes'}`;
    });

  const toggleIntake = async () => {
    const action = store ? intakeAction(store.intakeMode) : null;
    const generation = loadGeneration;
    const scope = productsScopeRef.current;
    if (!action || !storeId || store?.id !== storeId || !scope.endsWith(`|${storeId}`) ||
        generation !== authGenerationRef.current || actionBoardVersion !== boardVersionRef.current || intakeFlight.current) return;
    const owner: StoreWriteOwner = { key: 'intake', retired: false };
    intakeFlight.current = owner;
    const current = () => generation === authGenerationRef.current && actionBoardVersion === boardVersionRef.current &&
      scope === productsScopeRef.current && isCurrentStoreWrite(intakeFlight, owner);
    storeReadId.current += 1;
    setBusy('intake');
    try {
      const next = await api.setStoreIntake(storeId, action.to);
      if (!current()) return;
      if (next.id !== storeId) throw new Error('Intake response outlet mismatch');
      setStore(next);
      say(`${action.label} · ${storeStatusLabel(next.intakeMode, next.isOpen)}`, 'success');
    } catch {
      if (current()) {
        setStore(null);
        say(t(lang, 'menu.updateUnconfirmed'), 'warning');
      }
    } finally {
      if (intakeFlight.current === owner) {
        intakeFlight.current = null;
        storeReadId.current += 1;
        setBusy((value) => value === 'intake' ? '' : value);
        if (generation === authGenerationRef.current && scope === productsScopeRef.current) void loadRef.current?.({ quiet: true });
      }
    }
  };

  /** 86 toggle — listed is the restaurant menu availability switch, not grocery stock. */
  const toggleListed = (p: StoreProduct) =>
    runAvailability(`listed:${String(p.id)}`, async (current) => {
      if (!current()) return '';
      const toListed = p.listed === false;
      await api.patchProduct(String(p.id), { listed: toListed });
      return toListed ? `Back on menu · ${p.name}` : `86 · ${p.name}`;
    });

  const updateDish = (p: StoreProduct) =>
    runAvailability(`edit:${String(p.id)}`, async (current) => {
      const owner = dishEditorRef.current;
      if (!owner || owner.pid !== String(p.id) || owner.storeId !== storeId ||
          owner.generation !== loadGeneration || loadGeneration !== authGenerationRef.current) throw new Error('Editor changed. Reopen the dish and retry.');
      const paisaVal = parsePaisaInput(editPriceValue);
      if (paisaVal == null) { say('Enter whole rupees (≥ ₹1)', 'warning'); return ''; }
      const description = editDescriptionValue.trim();
      const imageUrl = editImageUrlValue.trim();
      // Phase 3 dish detail: nutrition, GST, spice, meat, serving.
      const nutrition: Record<string, number> = {};
      for (const [field, key] of [['kcal', 'calories'], ['protein', 'protein'], ['carbs', 'carbohydrates'], ['fat', 'fat']] as const) {
        const raw = detailFields[field]?.trim() ?? '';
        if (!raw) continue;
        const n = Number(raw);
        if (!Number.isFinite(n) || n < 0) { say(`${key} must be a number ≥ 0`, 'warning'); return ''; }
        nutrition[key] = n;
      }
      const gstRaw = detailFields.gst?.trim() ?? '';
      let gstRate: number | null = null;
      if (gstRaw) {
        const n = Number(gstRaw);
        if (!Number.isInteger(n) || n < 0 || n > 100) { say('GST % must be a whole number 0–100', 'warning'); return ''; }
        gstRate = n;
      }
      await api.patchProduct(String(p.id), {
        pricePaisa: paisaVal,
        description: description ? description : null,
        imageUrl: imageUrl ? imageUrl : null,
        nutritionalInfo: Object.keys(nutrition).length > 0 ? nutrition : null,
        gstRate,
        servingInfo: detailFields.serving?.trim() || null,
        spiceLevel: detailFields.spice || null,
        meatType: detailFields.meat || null,
        veg: detailFields.veg === 'veg' ? true : detailFields.veg === 'nonveg' ? false : null,
      });
      if (current() && dishEditorRef.current === owner && owner.generation === authGenerationRef.current) closeDishEditor();
      return `Saved · ${p.name}`;
    });

  /** Load the open dish's add-on list (Phase 3 Zomato add-ons). */
  const fetchAddons = async (pid: string, mutationOwner?: StoreWriteOwner): Promise<boolean> => {
    const owner = dishEditorRef.current;
    if (!owner || !storeId || owner.pid !== pid || owner.storeId !== storeId ||
        owner.generation !== loadGeneration || loadGeneration !== authGenerationRef.current || actionBoardVersion !== boardVersionRef.current) return false;
    addonConfirmedOwner.current = null;
    if ((mutationOwner && !isCurrentStoreWrite(addonFlight, mutationOwner)) ||
        (addonFlight.current && addonFlight.current !== mutationOwner)) {
      setProductAddons([]);
      setAddonsLoadState('error');
      return false;
    }
    const request = ++addonReadId.current;
    const current = () => dishEditorRef.current === owner &&
      owner.generation === authGenerationRef.current && actionBoardVersion === boardVersionRef.current && request === addonReadId.current &&
      (!mutationOwner || isCurrentStoreWrite(addonFlight, mutationOwner));
    setProductAddons([]);
    setAddonsLoadState('loading');
    try {
      const rows = await api.listProductAddons(storeId, pid);
      if (!current()) return false;
      addonConfirmedOwner.current = owner;
      setProductAddons(rows);
      setAddonsLoadState('ready');
      return true;
    } catch {
      if (!current()) return false;
      setProductAddons([]);
      setAddonsLoadState('error');
      return false;
    }
  };

  // A dish editor can only mutate its latest confirmed add-on list. Reconcile
  // after uncertain writes, and never submit a second write while one is pending.
  const runAddonMutation = (pid: string, key: string, write: (current: () => boolean) => Promise<string>) =>
    (async () => {
      const owner = dishEditorRef.current;
      if (!owner || owner.pid !== pid || owner.storeId !== storeId ||
          owner.generation !== authGenerationRef.current || owner.generation !== loadGeneration ||
          actionBoardVersion !== boardVersionRef.current || !productsScopeRef.current.endsWith(`|${storeId}`) ||
          addonFlight.current || addonConfirmedOwner.current !== owner) return '';
      const scope = productsScopeRef.current;
      const flight: StoreWriteOwner = { key, retired: false };
      addonFlight.current = flight;
      setBusy(key);
      addonConfirmedOwner.current = null;
      addonReadId.current += 1;
      const current = () => dishEditorRef.current === owner && owner.generation === authGenerationRef.current &&
        actionBoardVersion === boardVersionRef.current && scope === productsScopeRef.current &&
        isCurrentStoreWrite(addonFlight, flight);
      setAddonsLoadState('loading');
      try {
        const message = await write(current);
        if (!current()) return '';
        const confirmed = await fetchAddons(pid, flight);
        if (!confirmed && current()) say(t(lang, 'menu.updateUnconfirmed'), 'warning');
        if (current() && confirmed && message) say(message, 'success');
        return '';
      } catch {
        if (current()) {
          say(t(lang, 'menu.updateUnconfirmed'), 'warning');
          await fetchAddons(pid, flight);
        }
        return '';
      } finally {
        if (addonFlight.current === flight) {
          addonFlight.current = null;
          setBusy((value) => value === key ? '' : value);
        }
      }
    })();

  const addAddon = (p: StoreProduct) => {
    const name = (detailFields['addon-name'] ?? '').trim();
    const priceRaw = (detailFields['addon-price'] ?? '').trim();
    const rupees = Number(priceRaw);
    if (!name || !priceRaw || !Number.isFinite(rupees) || rupees < 0) {
      say('Enter an add-on name and valid price', 'warning');
      return;
    }
    return runAddonMutation(String(p.id), `addon-add:${String(p.id)}`, async (current) => {
      await api.createProductAddon(storeId, String(p.id), { name, pricePaisa: Math.round(rupees * 100) });
      if (current()) {
        setDetailFields((v) => v['addon-name'] === detailFields['addon-name'] && v['addon-price'] === detailFields['addon-price']
          ? { ...v, 'addon-name': '', 'addon-price': '' } : v);
      }
      return `Add-on · ${name}`;
    });
  };

  const deleteProductAddon = (a: Addon) => {
    if (a.storeId !== storeId) return;
    return runAddonMutation(a.productId, `addon-del:${a.id}`, async () => {
      await api.deleteAddon(a.id);
      return 'Add-on deleted';
    });
  };

  /** Zomato variants: sibling price line grouped under this dish (variantGroupId). */
  const addVariant = (p: StoreProduct) =>
    runAvailability(`variant-add:${String(p.id)}`, async (current) => {
      const owner = dishEditorRef.current;
      if (!owner || !storeId || owner.pid !== String(p.id) || owner.storeId !== storeId ||
          owner.generation !== loadGeneration || loadGeneration !== authGenerationRef.current) throw new Error('Editor changed. Reopen the dish and retry.');
      const name = (detailFields['v-name'] ?? '').trim();
      if (!name) { say('Variant name required', 'warning'); return ''; }
      const priceRaw = (detailFields['v-price'] ?? '').trim();
      const rupees = Number(priceRaw);
      if (!priceRaw || !Number.isFinite(rupees) || rupees < 0) { say('Variant price in ₹ required', 'warning'); return ''; }
      await api.createProductVariant(storeId, String(p.id), {
        name,
        pricePaisa: Math.round(rupees * 100),
        variantLabel: (detailFields['v-label'] ?? '').trim() || undefined,
      });
      if (current() && dishEditorRef.current === owner && owner.generation === authGenerationRef.current) {
        setDetailFields((v) => ({ ...v, 'v-name': '', 'v-label': '', 'v-price': '' }));
      }
      return `Variant · ${name}`;
    });

  const switchOutlet = (id: string) =>
    run(`switch:${id}`, async () => {
      const r = await api.switchStore(id);
      if (r.token) await signIn(r.token);
      await loadRef.current?.({ quiet: true });
      return `Switched · ${r.storeName}`;
    });

  /** Zomato parity — More-tab store management (owner/manager). */
  const addStaff = () =>
    run('staff-add', async () => {
      const name = (ownerForm['staff-name'] ?? '').trim();
      if (!name) return 'Staff name required';
      if (!storeId) return 'No store';
      await api.postStoreStaff(storeId, staffCreateInput(String(me?.role ?? ''), {
        name,
        phone: ownerForm['staff-phone'],
        role: ownerForm['staff-role'],
      }));
      setOwnerForm((f) => ({ ...f, 'staff-name': '', 'staff-phone': '', 'staff-role': '' }));
      await load({ quiet: true });
      return `Staff added · ${name}`;
    });

  const toggleStaff = (s: Staff) =>
    run(`staff-toggle:${s.id}`, async () => {
      await api.patchStoreStaff(storeId, s.id, { active: !s.active });
      await load({ quiet: true });
      return s.active ? 'Staff paused' : 'Staff active';
    });

  const deleteStaff = (s: Staff) =>
    run(`staff-del:${s.id}`, async () => {
      await api.deleteStoreStaff(storeId, s.id);
      await load({ quiet: true });
      return 'Staff removed';
    });

  const confirmDeleteStaff = (s: Staff) => {
    Alert.alert(t(lang, 'staff.removeTitle'), t(lang, 'staff.removeBody'), [
      { text: t(lang, 'common.close'), style: 'cancel' },
      { text: t(lang, 'staff.removeConfirm'), style: 'destructive', onPress: () => void deleteStaff(s) },
    ]);
  };

  const addLeave = () =>
    run('leave-add', async () => {
      const label = (ownerForm['leave-label'] ?? '').trim();
      const start = (ownerForm['leave-start'] ?? '').trim();
      const end = (ownerForm['leave-end'] ?? '').trim();
      if (!label || !start || !end) return 'Label + dates required (YYYY-MM-DD)';
      if (!storeId) return 'No store';
      await api.postStoreLeave(storeId, { label, startDate: start, endDate: end, reason: ownerForm['leave-reason']?.trim() || undefined });
      setOwnerForm((f) => ({ ...f, 'leave-label': '', 'leave-start': '', 'leave-end': '', 'leave-reason': '' }));
      await load({ quiet: true });
      return `Leave saved · ${label}`;
    });

  const deleteLeave = (l: LeaveSchedule) =>
    run(`leave-del:${l.id}`, async () => {
      await api.deleteStoreLeave(storeId, l.id);
      await load({ quiet: true });
      return 'Leave removed';
    });

  const runCategoryMutation = (key: string, write: (current: () => boolean) => Promise<string>) =>
    (async () => {
      const generation = loadGeneration;
      const scope = productsScopeRef.current;
      if (!storeId || !scope.endsWith(`|${storeId}`) || generation !== authGenerationRef.current || actionBoardVersion !== boardVersionRef.current ||
          categoryFlight.current || !categoryConfirmedRef.current) return '';
      const owner: StoreWriteOwner = { key, retired: false };
      categoryFlight.current = owner;
      setBusy(key);
      categoryReadId.current += 1;
      confirmCategories(false);
      const current = () => generation === authGenerationRef.current && actionBoardVersion === boardVersionRef.current && scope === productsScopeRef.current &&
        isCurrentStoreWrite(categoryFlight, owner);
      const reconcile = async () => {
        const rows = await api.getStoreCategories(storeId);
        if (!current()) return false;
        setCategoryConfigs(rows);
        confirmCategories(true);
        return true;
      };
      try {
        const message = await write(current);
        if (!current()) return '';
        const confirmed = await reconcile();
        if (confirmed && current() && message) say(message, 'success');
        return '';
      } catch {
        if (current()) {
          say(t(lang, 'menu.updateUnconfirmed'), 'warning');
          try { await reconcile(); } catch { /* remain unconfirmed */ }
        }
        return '';
      } finally {
        if (categoryFlight.current === owner) {
          categoryFlight.current = null;
          setBusy((value) => value === key ? '' : value);
          if (generation === authGenerationRef.current && scope === productsScopeRef.current && !categoryConfirmedRef.current) {
            void loadRef.current?.({ quiet: true });
          }
        }
      }
    })();

  const saveCategoryTimings = (name: string) =>
    runCategoryMutation(`cat-timing:${name}`, async () => {
      const cfg = categoryConfigs.find((c) => c.name === name);
      const timings = (cfg?.timings ?? {}) as Record<string, unknown>;
      // Saving one edited endpoint must preserve the other displayed server value.
      // An explicitly cleared draft is different from an untouched input.
      const from = (ownerForm[`cat-from:${name}`] ?? (typeof timings.from === 'string' ? timings.from : '')).trim();
      const to = (ownerForm[`cat-to:${name}`] ?? (typeof timings.to === 'string' ? timings.to : '')).trim();
      await api.putStoreCategoryConfig(storeId, name, { listed: cfg?.listed ?? true, sortOrder: cfg?.sortOrder ?? 0, timings: from || to ? { from: from || null, to: to || null } : null });
      return t(lang, 'menu.timingSaved', { name });
    });

  const supportScopeCurrent = () => loadGeneration === authGenerationRef.current &&
    actionBoardVersion === boardVersionRef.current && !!storeId &&
    productsScopeRef.current.endsWith(`|${storeId}`) &&
    storeCasesScopeRef.current === productsScopeRef.current;

  const acknowledgeSupportRetry = () => {
    if (!supportScopeCurrent() || !supportConfirmedRef.current || supportFlight.current ||
        supportRetryRef.current !== 'review') return;
    publishSupportRetry(null);
  };

  // Serialize all inbox writes. Never automatically repeat an uncertain request.
  const runSupportMutation = async (key: string, write: () => Promise<unknown>, confirmed: () => void, message: string) => {
    if (!supportScopeCurrent() || !supportConfirmedRef.current || supportRetryRef.current || supportFlight.current) return;
    const scope = productsScopeRef.current;
    const owner = { key };
    supportFlight.current = owner;
    const writeRevision = ++supportReadId.current;
    confirmSupport(false);
    publishSupportRetry('refresh');
    setSupportBusy(key);
    const current = () => supportScopeCurrent() && productsScopeRef.current === scope &&
      supportReadId.current === writeRevision && supportFlight.current === owner;
    try {
      await write();
      if (!current()) return;
      confirmed();
      publishSupportRetry(null);
      say(message, 'success');
    } catch {
      if (current()) {
        setSupportCaseFilter('all');
        setSupportCaseSearch('');
        say(t(lang, 'support.sendUnconfirmed'), 'warning');
      }
    } finally {
      if (supportFlight.current === owner) {
        supportFlight.current = null;
        setSupportBusy('');
        // A board-filter change retires publication, not the current outlet's
        // pending write. Reconcile it once settled using the latest loader.
        if (loadGeneration === authGenerationRef.current && productsScopeRef.current === scope &&
            storeCasesScopeRef.current === scope) void loadRef.current?.({ quiet: true });
      }
    }
  };

  const openSupportCase = () => {
    const submitted = ownerForm;
    const topicId = submitted['case-topic'] ?? 'orders';
    const topic = getPartnerSupportTopic(topicId);
    const subject = formatPartnerSupportSubject(topicId, submitted['case-subject'] ?? '', lang);
    const bodyMsg = formatPartnerSupportMessage(topicId, submitted['case-body'] ?? '', lang);
    if (!topic || !subject || !bodyMsg) { say(t(lang, 'support.subjectRequired'), 'warning'); return; }
    return runSupportMutation('case-open', () => api.createStoreSupportCase(storeId, { subject, message: bodyMsg }), () => {
      setOwnerForm((f) => f['case-topic'] === submitted['case-topic'] && f['case-subject'] === submitted['case-subject'] &&
        f['case-body'] === submitted['case-body'] ? { ...f, 'case-topic': 'orders', 'case-subject': '', 'case-body': '' } : f);
      setSupportCaseFilter('all');
      setSupportCaseSearch('');
    }, t(lang, 'support.caseOpened'));
  };

  const closeSupportCase = (c: SupportCase) =>
    runSupportMutation(`case-close:${c.id}`, () => api.patchStoreSupportCase(storeId, c.id, { status: 'RESOLVED' }), () => {}, t(lang, 'support.caseResolved'));

  const replySupportCase = (c: SupportCase) => {
    const key = `case-reply:${c.id}`;
    const submitted = ownerForm[key];
    const bodyMsg = (submitted ?? '').trim();
    if (!bodyMsg) { say(t(lang, 'support.replyRequired'), 'warning'); return; }
    return runSupportMutation(key, () => api.replyStoreSupportCase(storeId, c.id, { body: bodyMsg }), () => {
      setOwnerForm((f) => f[key] === submitted ? { ...f, [key]: '' } : f);
    }, t(lang, 'support.replySent'));
  };

  /** P2 Zomato parity: merchant reply to one buyer rating. */
  const replyRating = (f: (typeof feedback)[number]) =>
    run(`rating-reply:${f.orderId}`, async () => {
      const msg = (ownerForm[`rating-reply:${f.orderId}`] ?? '').trim();
      if (!msg) return 'Reply text required';
      if (!storeId) return 'No store';
      const generation = loadGeneration;
      const scope = productsScopeRef.current;
      const key = `rating-reply:${f.orderId}`;
      const submitted = ownerForm[key];
      const updated = await api.replyStoreRating(storeId, f.orderId, msg);
      if (generation !== authGenerationRef.current || scope !== productsScopeRef.current) return '';
      setFeedback((rows) =>
        rows.map((r) =>
          r.orderId === f.orderId ? { ...r, reply: updated.reply ?? msg, repliedAt: updated.repliedAt ?? null } : r,
        ),
      );
      setOwnerForm((form) => form[key] === submitted ? { ...form, [key]: '' } : form);
      return 'Reply posted';
    });

  const addDish = () =>
    runAvailability('add-dish', async (current) => {
      if (!storeId) return 'No store';
      const name = newDishName.trim();
      if (!name) { say('Name required', 'warning'); return ''; }
      const paisaVal = parsePaisaInput(newDishPrice);
      if (paisaVal == null) { say('Enter whole rupees (≥ ₹1)', 'warning'); return ''; }
      await api.createStoreProduct(storeId, { name, pricePaisa: paisaVal, category: catFilter || undefined });
      if (!current()) return '';
      setNewDishName((value) => value === newDishName ? '' : value);
      setNewDishPrice((value) => value === newDishPrice ? '' : value);
      return `Added · ${name}`;
    });

  const loadTimeline = useCallback(
    async (orderId: string) => {
      const generation = loadGeneration;
      if (generation !== authGenerationRef.current) return;
      const request = ++timelineRequestId.current;
      const current = () => generation === authGenerationRef.current && request === timelineRequestId.current;
      setTimelineFor(orderId);
      setTimeline([]);
      setTimelineLoadState('loading');
      try {
        const tl = await api.getOrderTimeline(orderId, { eventsLimit: 20 });
        if (!current()) return;
        setTimeline(tl.events ?? []);
        setTimelineLoadState('ready');
      } catch {
        if (!current()) return;
        setTimeline([]);
        setTimelineLoadState('error');
      }
    },
    [api, loadGeneration],
  );

  const liveOrders = useMemo(() => orders.filter((o) => LIVE_BUCKETS.includes(bucketOf(o.status))), [orders]);

  const buckets = useMemo(() => {
    const c: Record<OrderBucket, number> = {
      NEW: 0, ACCEPTED: 0, PREPARING: 0, READY: 0, HANDED_OFF: 0, COMPLETED: 0, CANCELLED: 0, UNKNOWN: 0,
    };
    for (const o of orders) c[bucketOf(o.status)]++;
    return c;
  }, [orders]);

  // Orders created today (the sales line uses the server report — a refunded
  // order is SETTLED on the wire, so the list alone cannot tell paid from refunded).
  const todayStats = useMemo(() => {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    const startMs = start.getTime();
    let count = 0;
    for (const o of orders) {
      const ts = o.createdAt ? Date.parse(o.createdAt) : NaN;
      if (!Number.isFinite(ts) || ts < startMs) continue;
      const b = bucketOf(o.status);
      if (b === 'COMPLETED' || b === 'READY' || b === 'HANDED_OFF' || b === 'ACCEPTED' || b === 'PREPARING') {
        count++;
      }
    }
    return { count };
  }, [orders, now]);

  const hiddenCount = useMemo(() => products.filter((p) => p.listed === false).length, [products]);
  const visibleStoreCases = useMemo(() => {
    const query = supportCaseSearch.trim().toLowerCase();
    return [...storeCases]
      .filter((item) => supportCaseFilter === 'all' || item.status === supportCaseFilter)
      .filter((item) => {
        if (!query) return true;
        const messageText = (item.messages ?? []).map((message) => message.body).join(' ');
        return [item.subject, item.id, item.intent, messageText]
          .some((value) => String(value ?? '').toLowerCase().includes(query));
      })
      .sort((a, b) => Date.parse(b.updatedAt || b.createdAt) - Date.parse(a.updatedAt || a.createdAt));
  }, [storeCases, supportCaseFilter, supportCaseSearch]);
  const supportCaseCounts = useMemo(() => ({
    all: storeCases.length,
    OPEN: storeCases.filter((item) => item.status === 'OPEN').length,
    RESOLVED: storeCases.filter((item) => item.status === 'RESOLVED').length,
    CLOSED: storeCases.filter((item) => item.status === 'CLOSED').length,
  }), [storeCases]);
  const selectedSupportTopic = getPartnerSupportTopic(ownerForm['case-topic'] ?? 'orders') ?? PARTNER_SUPPORT_TOPICS[0];
  const role = String(me?.role ?? '');
  /** Menu/Pause/report/ratings are partner/manager/admin reads — kitchen 403s them (silently empty). */
  const isOwnerRole = OWNER_ROLES.has(role);
  const isRestaurantRole = RESTAURANT_ROLES.has(role);
  /** /payouts/settlements pays the session token sub — manager 403s, admin 400s without payeeId. */
  const canSeeStatements = role === 'partner';
  /** /me/stores lists partner-owned stores (admin: all). A manager has none to switch. */
  const canSeeOutlets = role === 'partner' || role === 'admin';

  // Only a matching loaded outlet provides a confirmed SLA; delivery ETA is not kitchen SLA.
  const orderSla = useCallback((o: Order) => orderSlaMinutes(o.storeId, storeId, store), [storeId, store]);
  const delayedCount = useMemo(() => {
    return orders.filter((o) => {
      if (bucketOf(o.status) !== 'NEW') return false;
      return delayTag(o.createdAt, orderSla(o), now).kind === 'over';
    }).length;
  }, [orders, orderSla, now]);

  const priority = useMemo(() => pickPriority(liveOrders), [liveOrders]);

  const awaiting = useMemo(() => awaitingIds(orders), [orders]);
  const unacked = useMemo(() => unacknowledgedIds(awaiting, ackedRef.current), [awaiting, ackEpoch]);
  const custCounts = useMemo(() => {
    if (realCounts) return new Map(Object.entries(realCounts));
    return customerOrderCounts(orders);
  }, [realCounts, orders]);

  // Ringer loop: foreground-only, stops on ack/accept/decline/background.
  useEffect(() => {
    if (shouldRing({ unacked: unacked.length, muted, appActive })) void ring();
    else void silence();
  }, [unacked, muted, appActive]);

  const silenceAlerts = useCallback(() => {
    for (const id of unacked) ackedRef.current.add(id);
    setAckEpoch((n) => n + 1);
    say('New-order sound silenced');
  }, [unacked, say]);

  const toggleMute = useCallback(() => {
    const next = !muted;
    setMuted(next);
    void AsyncStorage.setItem(ALERTS_KEY, next ? 'off' : 'on');
    say(next ? 'New-order sound muted' : 'New-order sound on');
  }, [muted, say]);

  // Print / share a kitchen ticket (P3). OS print dialog first; PDF share sheet
  // when the device has no print service. Never touches order state.
  const printOrderTicket = useCallback(
    async (o: Order) => {
      const generation = loadGeneration;
      const boardVersion = actionBoardVersion;
      const scope = productsScopeRef.current;
      const current = () => generation === authGenerationRef.current &&
        boardVersion === boardVersionRef.current && scope === productsScopeRef.current &&
        boardReadStateRef.current === 'confirmed' && boardRowsRef.current.includes(o);
      if (!current()) return;
      // Do not label a different outlet's order with the selected store name.
      const html = ticketHtml(o, { storeName: String(o.storeId) === storeId ? store?.name : undefined });
      const printed = await printTicket(html);
      if (!current()) return;
      if (printed) {
        say('Print dialog opened');
        return;
      }
      const shared = await shareTicket(html, current);
      if (current()) say(shared ? 'Ticket shared as PDF' : 'Printing unavailable on this device');
    },
    [store?.name, storeId, say, loadGeneration, actionBoardVersion],
  );

  /** Export the partner's latest self-scoped settlement snapshot; no money is recalculated here. */
  const exportPartnerStatements = useCallback(async () => {
    const generation = loadGeneration;
    if (generation !== authGenerationRef.current) return;
    const key = `${generation}:statements-export`;
    const payeeId = me?.role === 'partner' ? me.sub : '';
    if (
      inFlight.current.has(key) ||
      !payeeId ||
      settlements.length === 0 ||
      settlementsLoadState === 'loading'
    ) return;
    inFlight.current.add(key);
    setExportingStatements(true);
    try {
      const ownedSettlements = assertPartnerSettlementOwnership(settlements, payeeId);
      const html = settlementStatementHtml(ownedSettlements, {
        partnerName: me?.name ?? 'Partner',
        lang,
        stale: settlementsLoadState === 'error',
      });
      const shared = await sharePdf(html, t(lang, 'more.statementPdfTitle'), () => generation === authGenerationRef.current);
      if (generation !== authGenerationRef.current) return;
      say(
        t(lang, shared ? 'more.statementExportSuccess' : 'more.statementExportUnavailable'),
        shared ? 'success' : 'error',
      );
    } catch {
      if (generation === authGenerationRef.current) {
        say(t(lang, 'more.statementExportUnavailable'), 'error');
      }
    } finally {
      inFlight.current.delete(key);
      if (generation === authGenerationRef.current) setExportingStatements(false);
    }
  }, [lang, loadGeneration, me?.name, me?.sub, say, settlements, settlementsLoadState]);

  const openOutlets = myStores.filter((o) => {
    const mode = String(o.intakeMode || '').toUpperCase();
    return o.isOpen !== false && mode !== 'PAUSED' && mode !== 'CLOSED';
  }).length;
  /** Outlets the board shows: the selection, or every outlet when nothing is picked. */
  const scoped = useMemo(() => scopedOutletIds(myStores, outletSelection), [myStores, outletSelection]);
  /** Product image: relative paths are served by the API host. */
  const imageUri = (path: string): string =>
    /^https?:\/\//.test(path) ? path : `${API_BASE}${path.startsWith('/') ? '' : '/'}${path}`;
  /** Outlet per order — the card names the restaurant it came from (Swiggy). */
  const outletById = useMemo(() => new Map(myStores.map((o) => [o.id, o])), [myStores]);
  const pctDelta = (cur: number, prev: number): string | null =>
    prev > 0 ? `${cur >= prev ? '+' : ''}${Math.round(((cur - prev) / prev) * 100)}%` : null;
  const copyOrderId = async (id: string) => {
    await Clipboard.setStringAsync(id);
    say('Order id copied');
  };

  const filteredOrders = useMemo(() => {
    let list = orders;
    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (o) =>
          String(o.id).toLowerCase().includes(q) ||
          (o.items ?? []).some((it) => (it.name ?? '').toLowerCase().includes(q)),
      );
    }
    const nowMs = now;
    switch (orderFilter) {
      case 'action':
        return sortForKitchen(list.filter((o) => NEEDS_ACTION.includes(bucketOf(o.status))));
      case 'new':
      case 'accepted':
      case 'preparing':
      case 'ready':
      case 'picked':
      case 'cancelled':
        return sortForKitchen(list.filter((o) => inLane(o.status, orderFilter)));
      case 'done':
        return list.filter((o) => {
          const b = bucketOf(o.status);
          return b === 'HANDED_OFF' || b === 'COMPLETED' || b === 'CANCELLED';
        });
      case 'delayed':
        return sortForKitchen(list.filter((o) => bucketOf(o.status) === 'NEW' && delayTag(o.createdAt, orderSla(o), nowMs).kind === 'over'));
      default:
        return list;
    }
  }, [orders, search, orderFilter, orderSla, now]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) if (p.category) set.add(String(p.category));
    return [...set].sort();
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (q && !p.name.toLowerCase().includes(q)) return false;
      if (catFilter && String(p.category ?? '') !== catFilter) return false;
      return true;
    });
  }, [products, search, catFilter]);

  /** Menu grouped by category — Swiggy's menu screen (sections, not a flat list). */
  /** Swiggy's "Add-ons" tab: one section listing the store's add-on groups. */
  const addonSections = useMemo(
    () => (storeAddons.length ? [{ title: 'Add-ons', data: storeAddons }] : []),
    [storeAddons],
  );

  const menuSections = useMemo(() => {
    const byCategory = new Map<string, StoreProduct[]>();
    for (const p of filteredProducts) {
      const key = (p.category || '').trim() || 'Other';
      const bucket = byCategory.get(key);
      if (bucket) bucket.push(p);
      else byCategory.set(key, [p]);
    }
    return [...byCategory.entries()].map(([title, data]) => ({ title, data }));
  }, [filteredProducts]);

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
        {/* Faltu-branded phone-first sign-in with server-driven OTP policy.
            The dev token card remains a separate development-only fallback. */}
        <AuthScreen
          apiBase={API_BASE}
          stage={authStage}
          phone={authPhone}
          code={authOtp}
          busy={otpBusy}
          error={authError}
          policy={authPolicy}
          onPhone={setAuthPhone}
          onCode={setAuthOtp}
          onContinue={() => void requestOtp()}
          onVerify={() => void verifyOtp()}
          onResend={() => void requestOtp()}
          onChangeNumber={() => {
            setAuthStage('phone');
            setAuthOtp('');
          }}
        >
          <Card>
            <Text style={{ color: colors.textSecondary, fontWeight: '600' }}>Sign in with token (dev)</Text>
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 4 }}>
              Mint with <Text style={{ fontFamily: 'monospace' }}>pnpm mint-token partner</Text> scoped to your cuisine
              store. Stored on device only.
            </Text>
            <TextInput
              style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md, marginTop: space.xs }]}
              multiline
              autoCapitalize="none"
              autoCorrect={false}
              value={tokenDraft}
              onChangeText={setTokenDraft}
              placeholder="Paste opaque session token"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel="Partner session token"
            />
            <View style={{ marginTop: space.sm, gap: space.xs }}>
              <Btn title="Sign in" onPress={() => void signIn(tokenDraft)} accessibilityHint="Validates the token and loads the console" />
              {DEV_LOGIN_ENABLED ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                  <Btn title="Dev: kitchen" variant="soft" loading={devBusy} onPress={() => void devLogin('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'kitchen', '22222222-2222-4222-8222-222222222222')} accessibilityLabel="Dev login kitchen" />
                  <Btn title="Dev: partner" variant="soft" loading={devBusy} onPress={() => void devLogin('88888888-8888-4888-8888-888888888888', 'partner', '22222222-2222-4222-8222-222222222222')} accessibilityLabel="Dev login partner" />
                  <Btn title="Dev: manager" variant="soft" loading={devBusy} onPress={() => void devLogin('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'manager', '22222222-2222-4222-8222-222222222222')} accessibilityLabel="Dev login manager" />
                  <Btn title="Dev: admin" variant="soft" loading={devBusy} onPress={() => void devLogin('99999999-9999-4999-8999-999999999999', 'admin')} accessibilityLabel="Dev login admin" />
                </View>
              ) : null}
            </View>
          </Card>
        </AuthScreen>
        <Toast message={toast.msg} tone={toast.tone} />
      </View>
    );
  }

  const refreshControl = <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />;

  const renderOrderCard = (o: Order) => {
    const st = String(o.status);
    const id = String(o.id);
    const b = bucketOf(st);
    const cta = primaryCta(st);
    const sla = orderSla(o);
    const delay = b === 'NEW' ? delayTag(o.createdAt, sla, now) : { kind: 'none' as const, label: '' };
    const cd = cta ? ctaLateText(lang, ctaTimer(o, sla, now)) : '';
    const isExpanded = expanded === id;
    const modCount = (o.items ?? []).reduce((n, it) => n + (it.customizations?.length ?? 0), 0);
    const big = isLargeOrder(o);
    const riderLine = riderStatusLabel(st);
    const riderText = riderLine
      ? lang === 'hi'
        ? st === 'PACKED'
          ? t(lang, 'card.riderWaiting')
          : st === 'ASSIGNED'
            ? t(lang, 'card.riderAssigned')
            : st === 'PICKED_UP'
              ? t(lang, 'card.riderPicked')
              : t(lang, 'card.onTheWay')
        : riderLine
      : null;
    const pay = paymentSummary(o);
    const payLabel =
      pay.label === 'Cash collected'
        ? t(lang, 'card.cashCollected')
        : pay.label === 'Cash partially collected'
          ? t(lang, 'card.codPartial')
          : pay.label === 'COD needs reconciliation'
            ? t(lang, 'card.codReconcile')
            : pay.label === 'COD collection failed'
              ? t(lang, 'card.codFailed')
              : pay.label === 'Cash on delivery'
                ? t(lang, 'card.cod')
                : t(lang, 'card.prepaid');
    const codOutstanding = codOutstandingPaisa(o);
    const prep = prepDeadline(o, now);
    const prepLabel =
      prep.kind === 'ok'
        ? t(lang, 'card.prepIn', { n: prep.minutes })
        : prep.kind === 'over'
          ? t(lang, 'card.prepLate', { n: prep.minutes })
          : '';
    const ctaLabel = ctaText(lang, st) ?? cta?.label ?? '';
    const ordN = typeof o.buyerId === 'string' ? (custCounts.get(String(o.buyerId)) ?? 0) : 0;
    const note = typeof o.deliveryNote === 'string' ? o.deliveryNote : '';
    // Swiggy names the outlet on every card once the board spans outlets.
    const orderOutlet = outletById.get(String(o.storeId ?? ''));
    const outletLine = myStores.length > 1 ? outletAddressLine(orderOutlet) : '';
    const outletPending = Boolean(orderOutlet) && !orderOutlet?.approvedAt;
    return (
      <Card key={id} style={{ marginTop: space.xs }}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <Press
              onPress={() => {
                if (loadGeneration !== authGenerationRef.current || actionBoardVersion !== boardVersionRef.current) return;
                const next = expandedRef.current === id ? null : id;
                retireRiderRead();
                expandedRef.current = next;
                setExpanded(next);
                if (!next) {
                  clearTimeline();
                  handoverDetailVersion.current += 1;
                  setHandoverCode({});
                } else {
                  void loadTimeline(id);
                }
              }}
              accessibilityLabel={`Order ${short(id)}, status ${orderStatusText(lang, st)}`}
              accessibilityHint={isExpanded ? 'Collapses details' : 'Expands details and timeline'}
              accessibilityState={{ expanded: isExpanded } as never}
            >
              <View style={{ gap: 4 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={{ color: colors.text, fontFamily: 'monospace', fontWeight: '600' }}>
                    {short(id)} {isExpanded ? '▾' : '▸'}
                  </Text>
                  <Press
                    onPress={() => void copyOrderId(id)}
                    accessibilityLabel={`Copy order id ${short(id)}`}
                    style={{ padding: 4 }}
                  >
                    <Feather name="copy" size={13} color={colors.textMuted} />
                  </Press>
                </View>
                <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <Pill label={orderStatusText(lang, st)} tone={bucketTone(b)} />
                  <Pill label={pay.detail ? `${payLabel} · ${pay.detail}` : payLabel} tone={pay.tone} />
                  {prep.kind !== 'none' ? (
                    <Pill label={prepLabel} tone={prep.kind === 'over' ? 'error' : 'info'} />
                  ) : null}
                  {delay.kind !== 'none' ? (
                    <Pill label={delay.label} tone={delay.kind === 'over' ? 'error' : 'warning'} />
                  ) : null}
                  {modCount > 0 ? <Pill label={`${modCount} mod`} tone="warning" /> : null}
                  {big ? <Pill label={t(lang, 'card.largeOrder')} tone="warning" /> : null}
                  {ordN > 1 ? <Pill label={`Order #${ordN}`} tone="warning" /> : null}
                  <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13 }}>{paisa(o.totalPaisa ?? 0)}</Text>
                  {(o.items ?? []).length > 0 ? (
                    <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                      {(o.items ?? []).length}{' '}
                      {t(lang, (o.items ?? []).length === 1 ? 'card.item' : 'card.items')}
                    </Text>
                  ) : null}
                </View>
                {note ? (
                  <View
                    style={{
                      borderLeftWidth: 3,
                      borderLeftColor: colors.statusWarning,
                      backgroundColor: colors.statusWarningSurface,
                      borderRadius: radius.sm,
                      paddingVertical: 4,
                      paddingHorizontal: 6,
                    }}
                  >
                    <Text style={{ color: colors.statusWarning, fontSize: 12, fontWeight: '600' }}>
                      {t(lang, 'card.note')}: {note}
                    </Text>
                  </View>
                ) : null}
                {(typeof o.noCutlery === 'boolean' && o.noCutlery) || o.cookingInstructions ? (
                  <View
                    style={{
                      borderLeftWidth: 3,
                      borderLeftColor: colors.statusInfo,
                      backgroundColor: colors.statusInfoSurface,
                      borderRadius: radius.sm,
                      paddingVertical: 4,
                      paddingHorizontal: 6,
                    }}
                  >
                    <Text style={{ color: colors.statusInfo, fontSize: 12, fontWeight: '600' }}>
                      {[o.noCutlery ? t(lang, 'card.noCutlery') : '', typeof o.cookingInstructions === 'string' && o.cookingInstructions ? t(lang, 'card.cooking') + ': ' + o.cookingInstructions : ''].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                ) : null}
                {riderText ? (
                  <Text style={{ color: colors.textMuted, fontSize: 11 }}>{riderText}</Text>
                ) : null}
                {outletLine ? (
                  <Text style={{ color: colors.textMuted, fontSize: 11, letterSpacing: 0.4 }}>{outletLine}</Text>
                ) : null}
                {outletPending ? (
                  <Pill label="Outlet pending approval" tone="warning" />
                ) : null}
              </View>
            </Press>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 6 }}>
            {cta ? (
              <Btn
                title={cd ? `${ctaLabel} (${cd})` : ctaLabel}
                compact
                loading={busy === `${id}:${cta.to}`}
                disabled={boardReadState !== 'confirmed'}
                onPress={() => (cta.to === 'STORE_ACCEPTED' ? startAccept(o) : advance(o, cta.to))}
                accessibilityLabel={`${ctaLabel} order ${short(id)}`}
              />
            ) : null}
            {canReject(st) ? (
              <Btn
                title={t(lang, 'cta.decline')}
                compact
                variant="danger"
                disabled={boardReadState !== 'confirmed'}
                onPress={() => openReject(o)}
                accessibilityLabel={`${t(lang, 'cta.decline')} order ${short(id)}`}
                accessibilityHint="Choose a refusal reason; item-unavailable also hides the dish"
              />
            ) : null}
            {b === 'READY' ? <Pill label={t(lang, 'card.readyPickup')} tone="success" /> : null}
          </View>
        </View>
        {acceptFor === id ? (
          <View
            style={{
              marginTop: space.sm,
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopColor: colors.border,
              paddingTop: space.xs,
              gap: space.xs,
            }}
          >
            <Text style={{ color: colors.text, fontWeight: '600' }}>{t(lang, 'card.prepTime')}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {[10, 15, 20, 30].map((m) => {
                const on = prepDraft === String(m);
                return (
                  <Press
                    key={m}
                    onPress={() => setPrepDraft(String(m))}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={t(lang, 'card.prepPreset', { n: m })}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                      minHeight: 48,
                      minWidth: 48,
                      justifyContent: 'center',
                      alignItems: 'center',
                      borderRadius: radius.full,
                      backgroundColor: on ? colors.accent : colors.surfaceHigh,
                      borderWidth: 1,
                      borderColor: on ? colors.accent : colors.border,
                    }}
                  >
                    <Text style={{ color: on ? colors.textOnAccentPrimary : colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
                      {m}m
                    </Text>
                  </Press>
                );
              })}
            </View>
            <TextInput
              style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
              value={prepDraft}
              onChangeText={setPrepDraft}
              placeholder={t(lang, 'card.prepOptional')}
              keyboardType="number-pad"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel={t(lang, 'card.prepTime')}
            />
            <View style={{ flexDirection: 'row', gap: space.xs }}>
              <Btn
                title={t(lang, 'cta.accept')}
                loading={busy === `${id}:STORE_ACCEPTED`}
                disabled={boardReadState !== 'confirmed'}
                onPress={() => confirmAccept(o)}
                style={{ flex: 1 }}
                accessibilityLabel={`${t(lang, 'cta.accept')} order ${short(id)}`}
              />
              <Btn
                title={t(lang, 'common.close')}
                variant="ghost"
                onPress={() => setAcceptFor('')}
                accessibilityLabel={t(lang, 'card.prepClose')}
              />
            </View>
          </View>
        ) : null}
        {rejectFor === id ? (
          <View
            style={{
              marginTop: space.sm,
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopColor: colors.border,
              paddingTop: space.xs,
            }}
          >
            <Text style={{ color: colors.text, fontWeight: '600' }}>Refuse this order — why?</Text>
            {REJECT_REASONS.map((r) => (
              <View key={r.code} style={{ marginTop: 4 }}>
                {r.needsItems ? (
                  <Btn
                    title={r.label}
                    compact
                    variant="soft"
                    onPress={() => setRejectPicker((v) => !v)}
                    accessibilityLabel={`Refuse order ${short(id)} — ${r.label}`}
                    accessibilityHint="Pick which dishes are unavailable; they go off the menu"
                  />
                ) : (
                  <Btn
                    title={r.label}
                    compact
                    variant="soft"
                    loading={busy === `reject:${id}:${r.code}`}
                disabled={boardReadState !== 'confirmed'}
                    onPress={() => void rejectOrder(o, r.code)}
                    accessibilityLabel={`Refuse order ${short(id)} — ${r.label}`}
                  />
                )}
              </View>
            ))}
            {rejectPicker ? (
              <View style={{ marginTop: 4 }}>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                  Pick what you cannot cook — it goes off the menu (86).
                </Text>
                {(o.items ?? []).map((it, i) => {
                  const pid = String(it.productId);
                  const on = rejectPicked.has(pid);
                  return (
                    <Press
                      key={`${pid}:${i}`}
                      onPress={() => toggleRejectPick(pid)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                      accessibilityLabel={`${on ? 'Selected' : 'Off the menu'}: ${it.name ?? short(pid)}`}
                      style={{ paddingVertical: 6 }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Feather name={on ? 'check-square' : 'square'} size={14} color={on ? colors.accent : colors.textMuted} />
                        <Text style={{ color: colors.text, flex: 1 }}>
                          {it.name ?? short(pid)} × {it.quantity}
                        </Text>
                      </View>
                    </Press>
                  );
                })}
                <View style={{ marginTop: 4 }}>
                  <Btn
                    title={`Refuse & 86 selected${rejectPicked.size ? ` (${rejectPicked.size})` : ''}`}
                    compact
                    variant="danger"
                    disabled={rejectPicked.size === 0 || boardReadState !== 'confirmed'}
                    loading={busy === `reject:${id}:IOOS`}
                    onPress={() => void rejectOrder(o, 'IOOS')}
                    accessibilityLabel={`Refuse order ${short(id)} and hide the selected dishes`}
                  />
                </View>
              </View>
            ) : null}
            <View style={{ marginTop: 4 }}>
              <Btn
                title="Keep order"
                compact
                variant="ghost"
                onPress={() => setRejectFor(null)}
                accessibilityLabel="Close the refusal panel"
              />
            </View>
          </View>
        ) : null}
        {isExpanded ? (
          <View style={{ marginTop: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: space.xs }}>
            {(o.items ?? []).map((it, i) => {
              const mods = it.customizations ?? [];
              return (
                <View key={i} style={[styles.detailRow, { alignItems: 'center' }]}>
                  {it.veg === true || it.veg === false ? (
                    <View
                      style={{
                        width: 12,
                        height: 12,
                        borderRadius: 3,
                        borderWidth: 1.5,
                        borderColor: it.veg ? colors.statusSuccess : colors.statusError,
                        alignItems: 'center',
                        justifyContent: 'center',
                        marginRight: 6,
                      }}
                    >
                      <View
                        style={{
                          width: 5,
                          height: 5,
                          borderRadius: 3,
                          backgroundColor: it.veg ? colors.statusSuccess : colors.statusError,
                        }}
                      />
                    </View>
                  ) : null}
                  <Text style={{ color: colors.text, flex: 1 }}>
                    {it.quantity}× {it.name ?? short(it.productId)}
                  </Text>
                  <Text style={{ color: colors.textSecondary }}>{paisa((it.unitPricePaisa ?? 0) * it.quantity)}</Text>
                </View>
              );
            })}
            {modCount > 0 ? (
              <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 4 }}>
                {t(lang, 'card.modifiers')}: {(o.items ?? [])
                  .flatMap((it) => (it.customizations ?? []).map((c) => {
                    const base = c.name && c.value ? `${c.name}: ${c.value}` : c.name || c.value || '';
                    return `${base}${!c.value && c.pricePaisa ? ` +${paisa(c.pricePaisa)}` : ''}`;
                  }))
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            ) : null}
            <View style={{ marginTop: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: 4 }}>
              {billRows(o).map((r, i) => {
                const total = r.label === 'Order Total';
                return (
                  <View key={`${r.label}:${i}`} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={{ color: total ? colors.text : colors.textMuted, fontSize: 11, fontWeight: total ? '600' : '400' }}>{billLabelText(lang, r.label)}</Text>
                    <Text style={{ color: total ? colors.text : colors.textMuted, fontSize: 11, fontWeight: total ? '600' : '400' }}>{paisa(r.paisa)}</Text>
                  </View>
                );
              })}
            </View>
            <View style={{ marginTop: 6, gap: 3 }}>
              <Text style={{ color: colors.textMuted, fontSize: 11 }}>
                {t(lang, 'card.payment')}: {payLabel}
                {pay.detail ? ` · ${pay.detail}` : ''}
              </Text>
              {prepLabel ? <Text style={{ color: colors.textMuted, fontSize: 11 }}>{prepLabel}</Text> : null}
              {codOutstanding > 0 ? (
                <Text style={{ color: colors.statusWarning, fontSize: 11 }}>
                  {t(lang, 'card.codOutstanding', { amount: paisa(codOutstanding) })}
                </Text>
              ) : null}
              {handoverEnabled && handoverEligible(st) && boardReadState === 'confirmed' && appActive && (me?.role === 'admin' || (!!storeId && String(o.storeId) === storeId)) ? (
                <View style={{ marginTop: 6, gap: 4 }}>
                  {activeHandoverCode(handoverCode[id], Math.max(now, Date.now())) ? (
                    <>
                      <Text style={{ color: colors.text, fontSize: 14, fontWeight: '700', letterSpacing: 2 }}>
                        {handoverCodeDisplay(handoverCode[id]?.code)}
                      </Text>
                      <Text style={{ color: colors.textMuted, fontSize: 11 }}>
                        {t(lang, 'handover.instruction')}
                      </Text>
                    </>
                  ) : (
                    <Btn
                      title={t(lang, 'handover.generate')}
                      compact
                      loading={handoverBusy === id}
                      disabled={!!handoverBusy}
                      onPress={() => void issueHandover(id)}
                      accessibilityLabel={t(lang, 'handover.generate')}
                    />
                  )}
                </View>
              ) : null}
              <Text style={{ color: colors.textMuted, fontSize: 11 }}>
                {t(lang, 'card.rider')}:{' '}
                {(() => {
                  if (boardReadState !== 'confirmed') return t(lang, 'card.riderUnavailable');
                  const ri = riderInfo[id];
                  if (ri === 'loading') return t(lang, 'common.loading');
                  if (ri === 'error' || !ri) return t(lang, 'card.riderUnavailable');
                  if (ri) {
                    return `${orderStatusText(lang, ri.status)}${ri.riderId ? ` · ${short(ri.riderId)}` : ''}`;
                  }
                  return t(lang, 'card.riderUnavailable');
                })()}
              </Text>
              {boardReadState === 'confirmed' ? (
                <Btn title={t(lang, 'common.retry')} compact variant="soft"
                  loading={riderInfo[id] === 'loading'} onPress={() => void loadRider(id)}
                  accessibilityLabel={`${t(lang, 'card.rider')}: ${t(lang, 'common.retry')}`} />
              ) : null}
            </View>
            {o.mac === 'PENDING' ? (
              <View
                style={{
                  marginTop: space.xs,
                  borderWidth: 1,
                  borderColor: colors.statusWarning,
                  backgroundColor: colors.statusWarningSurface,
                  borderRadius: radius.sm,
                  padding: space.xs,
                  gap: 4,
                }}
              >
                <Text style={{ color: colors.statusWarning, fontWeight: '700', fontSize: 12 }}>
                  {t(lang, 'mac.title')}
                </Text>
                <Text style={{ color: colors.textSecondary, fontSize: 11 }}>{t(lang, 'mac.body')}</Text>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <Btn
                    title={t(lang, 'mac.confirm')}
                    compact
                    variant="danger"
                    loading={busy === `mac:${id}:confirm`}
                disabled={boardReadState !== 'confirmed'}
                    onPress={() => confirmMac(o)}
                    accessibilityLabel={`${t(lang, 'mac.confirm')} order ${short(id)}`}
                    accessibilityHint="Asks for confirmation; cancelling cannot be undone"
                  />
                  <Btn
                    title={t(lang, 'mac.deny')}
                    compact
                    variant="soft"
                    loading={busy === `mac:${id}:deny`}
                disabled={boardReadState !== 'confirmed'}
                    onPress={() => void denyMac(o)}
                    accessibilityLabel={`${t(lang, 'mac.deny')} order ${short(id)}`}
                  />
                </View>
              </View>
            ) : null}
            <SectionTitle>{t(lang, 'card.timeline')}</SectionTitle>
            {timelineFor === id ? (
              timelineLoadState === 'loading' ? (
                <Text accessibilityLiveRegion="polite" style={{ color: colors.textMuted, fontSize: 12 }}>{t(lang, 'common.loading')}</Text>
              ) : timelineLoadState === 'error' ? (
                <View accessibilityRole="alert" style={{ gap: space.xs }}>
                  <Text style={{ color: colors.textMuted, fontSize: 12 }}>{t(lang, 'card.timelineFailed')}</Text>
                  <Btn title={t(lang, 'common.retry')} compact variant="soft" onPress={() => void loadTimeline(id)} />
                </View>
              ) : timelineLoadState === 'ready' && timeline.length === 0 ? (
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>{t(lang, 'card.noEvents')}</Text>
              ) : (
                timeline.map((ev) => (
                  <Text key={String(ev.id)} style={{ color: colors.textMuted, fontSize: 11, marginTop: 2 }}>
                    {orderStatusText(lang, String(ev.toStatus))} · {relativeTimeText(lang, ev.createdAt)}
                  </Text>
                ))
              )
            ) : (
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>{t(lang, 'card.tapToLoad')}</Text>
            )}
            <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 4 }}>
              {t(lang, 'card.created', { time: relativeTimeText(lang, o.createdAt) })}
            </Text>
            <View style={{ marginTop: space.xs, flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
              <Btn
                title={t(lang, 'card.print')}
                compact
                variant="soft"
                onPress={() => void printOrderTicket(o)}
                accessibilityLabel={`Print ticket for order ${short(id)}`}
                accessibilityHint="Opens the system print dialog; falls back to sharing a PDF"
              />
              {isOwnerRole ? (
                <Btn
                  title={b === 'CANCELLED' ? t(lang, 'support.dispute') : t(lang, 'support.escalate')}
                  compact
                  variant="ghost"
                  onPress={() => escalateOrder(o)}
                  accessibilityLabel={`${b === 'CANCELLED' ? t(lang, 'support.dispute') : t(lang, 'support.escalate')} for order ${short(id)}`}
                  accessibilityHint="Prefills a store support case with this order's details"
                />
              ) : null}
            </View>
          </View>
        ) : null}
      </Card>
    );
  };

  const silenceBanner =
    unacked.length > 0 && !muted ? (
      <Press
        onPress={silenceAlerts}
        accessibilityLabel={`Silence new-order sound, ${unacked.length} waiting`}
        style={{ marginHorizontal: space.md, marginTop: space.sm }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            backgroundColor: colors.statusWarningSurface,
            borderWidth: 1,
            borderColor: colors.statusWarning,
            borderRadius: radius.sm,
            padding: 8,
          }}
        >
          <Feather name="volume-2" size={14} color={colors.statusWarning} />
          <Text style={{ color: colors.statusWarning, fontWeight: '600', fontSize: 12 }}>
            Ringing — {unacked.length} order{unacked.length === 1 ? '' : 's'} waiting. Tap to silence.
          </Text>
        </View>
      </Press>
    ) : null;

  /**
   * Swiggy's Business card: the scope ("All Outlets"), the window, the money
   * pair (Sales / Cancellations) and the way into the details.
   */
  /**
   * Swiggy's Business card: scope + a segmented control (Sales | Feedback |
   * Customers) + the money pair + the way into the details.
   */
  const renderBusinessCard = () => {
    const scopeLabel =
      business!.outlets.length > 1
        ? `${business!.outlets.length} outlets`
        : business!.outlets[0]?.name || 'Outlet';
    const b = business!.window;
    const rating = store?.rating;
    const buyers = custCounts.size;
    return (
      <View style={{ paddingHorizontal: space.md, marginTop: space.xs }}>
        <Card>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontSize: 16, fontWeight: '700' }}>Business</Text>
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>{scopeLabel}</Text>
            </View>
            <Text style={{ color: colors.accent, fontSize: 12, fontWeight: '700' }}>
              {reportDays === 1 ? 'TODAY' : reportDays === 7 ? '7 DAYS' : '30 DAYS'}
            </Text>
          </View>
          {/* Segmented control — the active pill is filled, like Swiggy's. */}
          <View style={{ flexDirection: 'row', gap: 6, marginTop: space.xs }}>
            {BUSINESS_TABS.map((tabDef) => {
              const on = businessTab === tabDef.id;
              const label = tabDef.id === 'sales' ? t(lang, 'biz.sales') : tabDef.id === 'feedback' ? t(lang, 'biz.feedback') : t(lang, 'biz.customers');
              return (
                <Press
                  key={tabDef.id}
                  onPress={() => setBusinessTab(tabDef.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`Business ${label}`}
                  style={{
                    paddingHorizontal: 12,
                    paddingVertical: 6,
                    borderRadius: 999,
                    backgroundColor: on ? colors.text : colors.surfaceHigh,
                    borderWidth: 1,
                    borderColor: on ? colors.text : colors.border,
                  }}
                >
                  <Text style={{ color: on ? colors.surface : colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
                    {label}
                  </Text>
                </Press>
              );
            })}
          </View>
          {businessTab === 'sales' ? (
            <View style={{ flexDirection: 'row', marginTop: space.sm }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>{t(lang, 'biz.sales')}</Text>
                <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700' }}>
                  {paisa(b.salesPaisa)}
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                  {b.orders} {b.orders === 1 ? 'order' : 'orders'}
                </Text>
              </View>
              <View style={{ width: 1, backgroundColor: colors.border, marginHorizontal: space.sm }} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>{t(lang, 'kpi.ordersCancelled')}</Text>
                <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700' }}>{b.cancelled}</Text>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                  {b.cancelled === 1 ? t(lang, 'kpi.orderCancelled') : t(lang, 'kpi.ordersCancelled')}
                </Text>
              </View>
            </View>
          ) : businessTab === 'feedback' ? (
            <View style={{ flexDirection: 'row', marginTop: space.sm }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>Rating</Text>
                <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700' }}>
                  {rating ? `★ ${rating.average.toFixed(1)}` : '—'}
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                  {rating?.count ?? 0} {rating?.count === 1 ? 'rating' : 'ratings'}
                </Text>
              </View>
              <View style={{ width: 1, backgroundColor: colors.border, marginHorizontal: space.sm }} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>Replied</Text>
                <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700' }}>
                  {feedback.filter((f) => f.repliedAt).length}
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>of {feedback.length} ratings</Text>
              </View>
            </View>
          ) : (
            <View style={{ flexDirection: 'row', marginTop: space.sm }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>Customers</Text>
                <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700' }}>{buyers}</Text>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                  {buyers === 1 ? 'buyer' : 'buyers'} in the window
                </Text>
              </View>
              <View style={{ width: 1, backgroundColor: colors.border, marginHorizontal: space.sm }} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>Orders</Text>
                <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700' }}>{b.orders}</Text>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>in the window</Text>
              </View>
            </View>
          )}
          <View style={{ marginTop: space.sm }}>
            <Btn
              title="See business details"
              onPress={() => {
                setHubTab(businessTab === 'feedback' ? 'dishes' : 'overview');
                say('Business details below');
              }}
              accessibilityLabel="See business details"
              accessibilityHint="Opens the Owner's Hub for this scope"
            />
          </View>
        </Card>
      </View>
    );
  };

  /**
   * Which tile leads where. A tile without a surface is not rendered — an
   * empty door is worse than no door (Faltu has no partner discount builder
   * yet, so there is no Discounts tile).
   */
  const tileTargets: Partial<Record<TileId, { tab: Tab; anchor?: string }>> = {
    ratings: { tab: 'ratings' },
    growth: { tab: 'more', anchor: 'spark' },
    ads: { tab: 'more', anchor: 'grow' },
    payouts: { tab: 'more', anchor: 'statements' },
    help: { tab: 'more', anchor: 'support' },
    past: { tab: 'orders' },
  };

  const openTile = (id: TileId) => {
    const target = tileTargets[id];
    if (!target) return;
    if (id === 'past') {
      setTab('orders');
      setOrderFilter('done');
      return;
    }
    setTab(target.tab);
    if (target.anchor) {
      // The More tab is one long scroll: land on the anchored section.
      requestAnimationFrame(() =>
        requestAnimationFrame(() =>
          moreScrollRef.current?.scrollTo({ y: moreAnchors.current[target.anchor!] ?? 0, animated: true }),
        ),
      );
    }
  };

  /**
   * Swiggy's ratings screen: outlet + rating badge, "Your Performance" ranges,
   * the low/top rated items split, then the ratings to answer.
   */
  const renderRatings = () => {
    const rating = store?.rating;
    const { low, top } = splitDishRatings(dishRatings, 3);
    const inRange = ratingsInRange(feedback, ratingRange);
    const avg = inRange.length
      ? inRange.reduce((n, f) => n + f.stars, 0) / inRange.length
      : null;
    return (
      <ScrollView style={{ flex: 1 }} refreshControl={refreshControl} contentContainerStyle={{ padding: space.md, gap: space.md }}>
        {/* Swiggy's ratings screen (a nav destination, not a pushed page). */}
        <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700' }}>Customer Ratings</Text>

        {/* Swiggy's "Need Help?" link. */}
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
          <Press
            onPress={() => {
              setTab('more');
              requestAnimationFrame(() =>
                requestAnimationFrame(() =>
                  moreScrollRef.current?.scrollTo({ y: moreAnchors.current['support'] ?? 0, animated: true }),
                ),
              );
            }}
            accessibilityRole="button"
            accessibilityLabel="Need help"
            style={{ paddingVertical: 4 }}
          >
            <Text style={{ color: colors.text, fontSize: 12, fontWeight: '600' }}>Need Help?</Text>
          </Press>
        </View>

        {/* Outlet + rating badge (Swiggy's header). */}
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700' }} numberOfLines={1}>
              {store?.name || 'Outlet'}
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>
              {myStores.length > 1 ? `${myStores.length} outlets` : 'This outlet'} ·{' '}
              {rating?.count ?? 0} lifetime ratings
            </Text>
          </View>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              backgroundColor: colors.statusSuccessSurface,
              borderRadius: 8,
              paddingHorizontal: 8,
              paddingVertical: 4,
            }}
          >
            <Feather name="star" size={13} color={colors.statusSuccess} />
            <Text style={{ color: colors.statusSuccess, fontWeight: '700' }}>
              {rating ? rating.average.toFixed(1) : '—'}
            </Text>
          </View>
        </View>

        {/* "Your Performance" + the range chips. */}
        <SectionTitle>Your Performance</SectionTitle>
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
          {RATING_RANGES.map((r) => {
            const on = ratingRange === r.id;
            return (
              <Press
                key={r.id}
                onPress={() => setRatingRange(r.id)}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`Rating range ${r.label}`}
                style={{
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                  minHeight: 48,
                  justifyContent: 'center',
                  alignItems: 'center',
                  borderRadius: 999,
                  backgroundColor: on ? colors.text : colors.surfaceHigh,
                  borderWidth: 1,
                  borderColor: on ? colors.text : colors.border,
                }}
              >
                <Text style={{ color: on ? colors.surface : colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
                  {r.label}
                </Text>
              </Press>
            );
          })}
        </View>

        {/* Rating trend (the count + the window average — Faltu has no rating series). */}
        <Card>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontWeight: '600' }}>Rating trend</Text>
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                {inRange.length} new rating{inRange.length === 1 ? '' : 's'}
              </Text>
            </View>
            <Text style={{ color: avg === null ? colors.textMuted : colors.statusSuccess, fontSize: 18, fontWeight: '700' }}>
              {avg === null ? '—' : `★ ${avg.toFixed(1)}`}
            </Text>
          </View>
        </Card>

        {/* Low / top rated items (Swiggy's split). */}
        {low.length || top.length ? (
          <Card>
            <View style={{ flexDirection: 'row', gap: space.md }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontWeight: '600', marginBottom: 4 }}>Low rated items</Text>
                {low.length ? (
                  low.map((d) => (
                    <Text key={d.productId} style={{ color: colors.textSecondary, fontSize: 12 }} numberOfLines={1}>
                      ★ {(d.avg ?? 0).toFixed(1)} {d.name}
                    </Text>
                  ))
                ) : (
                  <Text style={{ color: colors.textMuted, fontSize: 12 }}>Nothing rated yet</Text>
                )}
              </View>
              <View style={{ width: 1, backgroundColor: colors.border }} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontWeight: '600', marginBottom: 4 }}>Top rated items</Text>
                {top.length ? (
                  top.map((d) => (
                    <Text key={d.productId} style={{ color: colors.textSecondary, fontSize: 12 }} numberOfLines={1}>
                      ★ {(d.avg ?? 0).toFixed(1)} {d.name}
                    </Text>
                  ))
                ) : (
                  <Text style={{ color: colors.textMuted, fontSize: 12 }}>Nothing rated yet</Text>
                )}
              </View>
            </View>
          </Card>
        ) : null}

        {/* The ratings to answer. */}
        <SectionTitle>Your Ratings</SectionTitle>
        <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: -space.xs }}>
          Respond to the customers and retain them now!
        </Text>
        {feedback.length ? (
          feedback.map((f) => (
            <Card key={f.orderId}>
              <View style={styles.rowBetween}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    backgroundColor: colors.statusSuccessSurface,
                    borderRadius: 8,
                    paddingHorizontal: 8,
                    paddingVertical: 4,
                  }}
                >
                  <Feather name="star" size={13} color={colors.statusSuccess} />
                  <Text style={{ color: colors.statusSuccess, fontWeight: '700' }}>{f.stars}</Text>
                </View>
                {f.repliedAt ? (
                  <Text style={{ color: colors.statusSuccess, fontSize: 12, fontWeight: '700' }}>RESOLVED ✓</Text>
                ) : (
                  <Press
                    onPress={() => {
                      setTab('more');
                      requestAnimationFrame(() =>
                        requestAnimationFrame(() =>
                          moreScrollRef.current?.scrollTo({ y: moreAnchors.current['feedback'] ?? 0, animated: true }),
                        ),
                      );
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Reply to the ${f.stars} star rating`}
                    style={{ paddingVertical: 4 }}
                  >
                    <Text style={{ color: colors.statusWarning, fontSize: 12, fontWeight: '700' }}>TO REPLY</Text>
                  </Press>
                )}
              </View>
              {f.comment ? (
                <Text style={{ color: colors.textSecondary, fontSize: 12, marginTop: 6 }}>{f.comment}</Text>
              ) : null}
            </Card>
          ))
        ) : (
          <Card>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>No ratings yet</Text>
          </Card>
        )}
      </ScrollView>
    );
  };

  /** Anchors a More-tab section so a home tile can scroll straight to it. */
  const anchor = (key: string, children: React.ReactNode) => (
    <View onLayout={(e) => { moreAnchors.current[key] = e.nativeEvent.layout.y; }}>{children}</View>
  );

  /** "+ Create Category" — the category config upsert (Swiggy's menu header). */
  const createCategory = () =>
    runCategoryMutation('create-category', async (current) => {
      const name = newCategoryName.trim();
      if (!name) {
        say(t(lang, 'menu.categoryRequired'), 'warning');
        return '';
      }
      if (categoryConfigs.some((cfg) => cfg.name === name)) {
        say(t(lang, 'menu.categoryExists'), 'warning');
        return '';
      }
      await api.putStoreCategoryConfig(storeId, name, { listed: true });
      if (!current()) return '';
      setNewCategoryName((value) => value.trim() === name ? '' : value);
      return t(lang, 'menu.categoryCreated', { name });
    });

  /** Faltu business shortcuts — only surfaces backed by real workflows. */
  const renderFeatureTiles = () => (
    <View style={{ paddingHorizontal: space.md, marginTop: space.md }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {FEATURE_TILES.filter((t) => tileTargets[t.id]).map((t) => (
          <Press
            key={t.id}
            onPress={() => openTile(t.id)}
            accessibilityRole="button"
            accessibilityLabel={tileLabel(lang, t.id).replace('\n', ' ')}
            accessibilityHint="Opens this business surface"
            style={{
              width: '23%',
              aspectRatio: 1,
              borderRadius: radius.md,
              backgroundColor: colors.surfaceHigh,
              alignItems: 'center',
              justifyContent: 'center',
              gap: 4,
              padding: 4,
            }}
          >
            <View>
              <Feather name={t.icon as never} size={20} color={colors.accent} />
              {t.badge ? (
                <View
                  style={{
                    position: 'absolute',
                    top: -6,
                    right: -8,
                    backgroundColor: colors.accent,
                    borderRadius: 6,
                    paddingHorizontal: 4,
                    paddingVertical: 1,
                  }}
                >
                  <Text style={{ color: colors.textOnAccent, fontSize: 8, fontWeight: '700' }}>{t.badge}</Text>
                </View>
              ) : null}
            </View>
            <Text style={{ color: colors.textSecondary, fontSize: 10, textAlign: 'center' }}>{tileLabel(lang, t.id)}</Text>
          </Press>
        ))}
      </View>
    </View>
  );

  const renderHome = () => (
    <ScrollView style={{ flex: 1 }} refreshControl={refreshControl} contentContainerStyle={{ paddingBottom: space.xl }}>
      <View style={[styles.rowBetween, { paddingHorizontal: space.md, paddingTop: space.sm }]}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontSize: 20, fontWeight: '700' }} numberOfLines={1}>
            {store?.name || 'Restaurant'}
          </Text>
          <View style={{ flexDirection: 'row', gap: 6, marginTop: 4, alignItems: 'center' }}>
            <Pill
              label={store ? storeStatusLabel(store.intakeMode, store.isOpen) : t(lang, 'home.intakeUnknown')}
              tone={store && storeStatusLabel(store.intakeMode, store.isOpen) === 'Open' ? 'success' : 'warning'}
            />
            {store?.cuisine ? <Text style={{ color: colors.textMuted, fontSize: 12 }}>{store.cuisine}</Text> : null}
            {store?.rating ? (
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                ★ {store.rating.average.toFixed(1)} ({store.rating.count})
              </Text>
            ) : null}
          </View>
        </View>
        {isOwnerRole && !store ? (
          <Btn title={t(lang, 'common.retry')} compact variant="soft" loading={loading || refreshing} onPress={onRefresh} />
        ) : null}
        {isOwnerRole && store && intakeAction(store.intakeMode) ? (
          <Btn
            title={t(lang, intakeAction(store.intakeMode)?.to === 'OPEN' ? 'home.resumeIntake' : 'home.pauseIntake')}
            compact
            variant="soft"
            loading={busy === 'intake'}
            onPress={() => void toggleIntake()}
            accessibilityHint={t(lang, 'home.intakeHint')}
          />
        ) : null}
      </View>
      {silenceBanner}
      <View style={{ paddingHorizontal: space.md }}>
        <SectionTitle>{t(lang, 'home.priority')}</SectionTitle>
        {priority ? (
          (() => {
            const cta = primaryCta(String(priority.status));
            const b = bucketOf(String(priority.status));
            const cd = cta ? ctaLateText(lang, ctaTimer(priority, orderSla(priority), now)) : '';
            return (
              <Card style={{ borderColor: colors.statusWarning }}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.text, fontFamily: 'monospace', fontWeight: '600' }}>{short(String(priority.id))}</Text>
                    <View style={{ flexDirection: 'row', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                      <Pill label={statusLabel(String(priority.status))} tone={bucketTone(b)} />
                      <Text style={{ color: colors.text, fontWeight: '700' }}>{paisa(priority.totalPaisa ?? 0)}</Text>
                    </View>
                    <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 4 }}>{relativeTimeText(lang, priority.createdAt)}</Text>
                  </View>
                  {cta ? (
                    <Btn
                      title={cd ? `${cta.label} (${cd})` : cta.label}
                      compact
                      loading={busy === `${String(priority.id)}:${cta.to}`}
                disabled={boardReadState !== 'confirmed'}
                      onPress={() => {
                        if (cta.to === 'STORE_ACCEPTED') { setTab('orders'); setSearch(''); setOrderFilter('all'); startAccept(priority); }
                        else void advance(priority, cta.to);
                      }}
                      accessibilityLabel={`${cta.label} priority order ${short(String(priority.id))}`}
                    />
                  ) : null}
                </View>
              </Card>
            );
          })()
        ) : (
          <Empty icon="check-circle" title={t(lang, 'home.noLive')} sub={t(lang, 'home.noLiveSub')} />
        )}
        <SectionTitle>{t(lang, 'home.live')}</SectionTitle>
        <View style={styles.kpiGrid}>
          <Kpi value={String(buckets.NEW)} label={t(lang, 'filter.new')} tone={buckets.NEW ? 'warning' : 'neutral'} />
          <Kpi value={String(buckets.ACCEPTED)} label={t(lang, 'filter.accepted')} tone="info" />
          <Kpi value={String(buckets.PREPARING)} label={t(lang, 'filter.preparing')} tone="info" />
          <Kpi value={String(buckets.READY)} label={t(lang, 'filter.ready')} tone="success" />
        </View>
      </View>      {business ? renderBusinessCard() : null}
      {isOwnerRole ? renderFeatureTiles() : null}
      <View style={{ paddingHorizontal: space.md, marginTop: space.xs }}>
        <View style={styles.kpiGrid}>
          <Kpi value={String(buckets.NEW)} label={t(lang, 'kpi.new')} tone={buckets.NEW ? 'warning' : 'neutral'} />
          <Kpi value={String(buckets.PREPARING)} label={t(lang, 'kpi.preparing')} tone="info" />
          <Kpi value={String(buckets.READY)} label={t(lang, 'kpi.ready')} tone="success" />
        </View>
        <View style={[styles.kpiGrid, { marginTop: 8 }]}>
          <Kpi value={String(delayedCount)} label={t(lang, 'kpi.delayed')} tone={delayedCount ? 'error' : 'neutral'} />
          <Kpi
            value={isOwnerRole && storeId ? String(hiddenCount) : '—'}
            label={t(lang, 'kpi.86d')}
            tone={isOwnerRole && storeId && hiddenCount ? 'error' : 'neutral'}
          />
          <Kpi value={String(todayStats.count)} label={t(lang, 'kpi.todayOrders')} tone="neutral" />
        </View>
        <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 8 }}>
          {t(lang, 'kpi.todaySales', { amount: report ? paisa(report.today.salesPaisa) : '—' })}
        </Text>
        {storeId ? (
          <>
            <SectionTitle>{reportDays === 1 ? t(lang, 'hub.title.today') : t(lang, 'hub.title.last', { n: reportDays })}</SectionTitle>
          <View style={{ flexDirection: 'row', gap: 6, marginBottom: space.xs, flexWrap: 'wrap' }}>
            {HUB_TABS.map((tabDef) => (
              <Btn
                key={tabDef.id}
                title={hubTabLabel(lang, tabDef.id)}
                compact
                variant={hubTab === tabDef.id ? 'primary' : 'soft'}
                onPress={() => setHubTab(tabDef.id)}
                accessibilityLabel={`Hub tab ${hubTabLabel(lang, tabDef.id)}`}
                accessibilityState={{ selected: hubTab === tabDef.id }}
              />
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: 6, marginBottom: space.xs }}>
            {[
              { d: 1, label: t(lang, 'range.today') },
              { d: 7, label: t(lang, 'range.7days') },
              { d: 30, label: t(lang, 'range.30days') },
            ].map((o) => (
              <Btn
                key={o.d}
                title={o.label}
                compact
                variant={reportDays === o.d ? 'primary' : 'soft'}
                onPress={() => pickReportDays(o.d)}
                accessibilityLabel={`Report range ${o.label}`}
              />
            ))}
          </View>
            {!report ? (
              <View style={{ gap: space.xs }}>
                <Text accessibilityLiveRegion="polite" style={{ color: colors.textMuted, fontSize: 12 }}>
                  {t(lang, loading || reportRangeLoading ? 'common.loading' : 'hub.reportUnavailable')}
                </Text>
                {!loading && !reportRangeLoading ? <Btn title={t(lang, 'common.retry')} compact variant="soft" onPress={() => pickReportDays(reportDays)} /> : null}
              </View>
            ) : null}
          </>
        ) : null}
        {report
          ? (() => {
              const maxHour = Math.max(...report.byHour, 1);
              const peak = report.byHour.indexOf(maxHour);
              const sparkMax = Math.max(...report.byDay, ...report.prevByDay, 1);
              const rows: { label: string; value: string; delta: string | null; up: boolean }[] = [
                {
                  label: `Sales (${report.windowDays}d)`,
                  value: paisa(report.window.salesPaisa),
                  delta: pctDelta(report.window.salesPaisa, report.prevWindow.salesPaisa),
                  up: report.window.salesPaisa >= report.prevWindow.salesPaisa,
                },
                {
                  label: `Orders (${report.windowDays}d)`,
                  value: String(report.window.orders),
                  delta: pctDelta(report.window.orders, report.prevWindow.orders),
                  up: report.window.orders >= report.prevWindow.orders,
                },
                {
                  label: 'Avg order value',
                  value: report.window.orders
                    ? paisa(Math.round(report.window.salesPaisa / report.window.orders))
                    : '—',
                  delta: null,
                  up: report.window.cancelled === 0,
                },
                {
                  label: 'Cancelled',
                  value: String(report.window.cancelled),
                  delta: null,
                  up: report.window.cancelled === 0,
                },
              ];
              return (
                <>
                  <Card>
                    {hubTab === 'overview' && (
                      <>
                    {rows.map((r) => (
                      <View key={r.label} style={[styles.detailRow, { alignItems: 'center' }]}>
                        <Text style={{ color: colors.textMuted, fontSize: 13 }}>{r.label}</Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Text style={{ color: colors.text, fontSize: 13, fontWeight: '600' }}>
                            {r.value}
                          </Text>
                          {r.delta ? (
                            <Text
                              style={{
                                fontSize: 12,
                                fontWeight: '600',
                                color: r.up ? colors.statusSuccess : colors.statusWarning,
                              }}
                            >
                              {r.up ? '▲' : '▼'} {r.delta}
                            </Text>
                          ) : null}
                        </View>
                      </View>
                    ))}
                      </>
                    )}
                    {hubTab === 'sales' && (
                      <>
                    <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: space.xs }}>
                      Daily sales · this {report.windowDays}d vs previous {report.windowDays}d
                    </Text>
                    <View
                      style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: 44, marginTop: 4 }}
                      accessibilityLabel={`Daily sales. This period ${paisa(report.window.salesPaisa)}, previous ${paisa(report.prevWindow.salesPaisa)}.`}
                    >
                      {report.byDay.map((v, i) => {
                        const pv = report.prevByDay[i] ?? 0;
                        return (
                          <View
                            key={i}
                            style={{ flex: 1, flexDirection: 'row', alignItems: 'flex-end', gap: 1, height: '100%' }}
                          >
                            <View
                              style={{
                                flex: 1,
                                height: Math.max(2, Math.round((pv / sparkMax) * 44)),
                                backgroundColor: pv > 0 ? colors.surfaceHigh : 'transparent',
                                borderRadius: 2,
                              }}
                            />
                            <View
                              style={{
                                flex: 1,
                                height: Math.max(2, Math.round((v / sparkMax) * 44)),
                                backgroundColor: v > 0 ? colors.accent : colors.surfaceHigh,
                                borderRadius: 2,
                              }}
                            />
                          </View>
                        );
                      })}
                    </View>
                    <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: space.xs }}>
                      Today by hour · {paisa(report.today.salesPaisa)}
                    </Text>
                    <View
                      style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 44, marginTop: 4 }}
                      accessibilityLabel={`Today sales by hour. Peak ${peak}:00 with ${paisa(maxHour)}.`}
                    >
                      {report.byHour.map((v, h) => (
                        <View
                          key={h}
                          style={{
                            flex: 1,
                            height: Math.max(2, Math.round((v / maxHour) * 44)),
                            backgroundColor: v > 0 ? colors.accent : colors.surfaceHigh,
                            borderRadius: 2,
                          }}
                        />
                      ))}
                    </View>
                      </>
                    )}
                  </Card>
                </>
              );
            })()
          : null}
        {metrics ? (
          hubTab === 'funnel' ? (
          <Card style={{ marginTop: space.sm }}>
            <SectionTitle>Funnel</SectionTitle>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>
              Buyers {metrics.customerFunnel.uniqueBuyers} · Returning {metrics.customerFunnel.returningBuyers} ({funnelPct(metrics.customerFunnel.uniqueBuyers, metrics.customerFunnel.returningBuyers)}%)
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>
              Bad orders {metrics.badOrders} · Delivered {metrics.deliveredOrders}/{metrics.totalOrders} · AOV {paisa(metrics.aovPaisa)}
            </Text>
          </Card>
          ) : hubTab === 'dishes' && metrics.dishTrends.length ? (
          <Card style={{ marginTop: space.sm }}>
            <SectionTitle>Dishes</SectionTitle>
            {metrics.dishTrends.slice(0, 5).map((d, i) => (
              <View key={`${d.name}:${i}`} style={styles.detailRow}>
                <Text style={{ color: colors.text, fontSize: 12, flex: 1 }} numberOfLines={1}>
                  {d.name}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View
                    style={{
                      width: Math.max(4, Math.round((d.qty / barScaleMax(metrics.dishTrends.map((x) => x.qty))) * 60)),
                      height: 8,
                      borderRadius: 4,
                      backgroundColor: colors.accent,
                    }}
                  />
                  <Text style={{ color: colors.textMuted, fontSize: 12 }}>{d.qty}</Text>
                </View>
              </View>
            ))}
          </Card>
          ): null
        ) : null}
      </View>

    </ScrollView>
  );

  const renderOrders = () => {
    const FILTERS: { key: OrderFilter; label: string }[] = [
      { key: 'all', label: t(lang, 'filter.all') },
      { key: 'action', label: t(lang, 'filter.action') },
      ...(['new', 'accepted', 'preparing', 'ready', 'picked', 'cancelled'] as const).map((l) => ({
        key: l,
        label: laneText(lang, l),
      })),
      { key: 'done', label: t(lang, 'filter.done') },
      { key: 'delayed', label: t(lang, 'filter.delayed') },
    ];
    const emptyState = orderBoardEmptyState(boardReadState, loading || refreshing, Boolean(search.trim()) || orderFilter !== 'all');
    const countFor = (key: OrderFilter): number => {
      switch (key) {
        case 'all':
          return orders.length;
        case 'action':
          return orders.filter((o) => NEEDS_ACTION.includes(bucketOf(o.status))).length;
        case 'new':
        case 'accepted':
        case 'preparing':
        case 'ready':
        case 'picked':
        case 'cancelled':
          return orders.filter((o) => inLane(o.status, key)).length;
        case 'done':
          return buckets.HANDED_OFF + buckets.COMPLETED + buckets.CANCELLED;
        case 'delayed':
          return delayedCount;
        default:
          return 0;
      }
    };
    return (
      <View style={styles.flex}>
        {silenceBanner}
        <View style={{ paddingHorizontal: space.md, paddingTop: space.sm }}>
          <TextInput
            style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
            value={search}
            onChangeText={setSearch}
            placeholder={t(lang, 'orders.search')}
            placeholderTextColor={colors.textMuted}
            autoCapitalize="none"
            accessibilityLabel={t(lang, 'orders.searchLabel')}
            autoCorrect={false}
          />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: space.xs }}>
            {FILTERS.map((f) => {
              const n = countFor(f.key);
              return (
                <Press
                  key={f.key}
                  onPress={() => setOrderFilter(f.key)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: orderFilter === f.key }}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 6,
                    minHeight: 48,
                    justifyContent: 'center',
                    alignItems: 'center',
                    borderRadius: radius.full,
                    backgroundColor: orderFilter === f.key ? colors.accent : colors.surfaceHigh,
                    borderWidth: 1,
                    borderColor: orderFilter === f.key ? colors.accent : colors.border,
                  }}
                >
                  <Text style={{ color: orderFilter === f.key ? colors.textOnAccentPrimary : colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
                    {n > 0 ? `${f.label} (${n})` : f.label}
                  </Text>
                </Press>
              );
            })}
          </View>
        </View>
        <FlatList
          style={{ flex: 1 }}
          data={filteredOrders}
          keyExtractor={(o) => String(o.id)}
          refreshControl={refreshControl}
          contentContainerStyle={{ paddingHorizontal: space.md, paddingBottom: buckets.NEW > 0 && orderFilter !== 'action' ? 64 : space.xl }}
          renderItem={({ item }) => renderOrderCard(item)}
          ListEmptyComponent={
            emptyState === 'loading' ? (
              <SkeletonList rows={4} />
            ) : emptyState === 'unavailable' ? (
              <View style={{ gap: space.xs }}>
                <Empty icon="alert-circle" title={t(lang, 'orders.syncUnknown')} sub={t(lang, 'orders.syncUnknownSub')} />
                <Btn title={t(lang, 'common.retry')} variant="soft" onPress={onRefresh} />
              </View>
            ) : emptyState === 'filtered' ? (
              <View style={{ gap: space.xs }}>
                <Empty icon="clipboard" title={t(lang, 'orders.noMatch')} sub={t(lang, 'orders.noMatchSub')} />
                <Btn title={t(lang, 'orders.clearFilters')} variant="soft" onPress={() => { setSearch(''); setOrderFilter('all'); }} />
              </View>
            ) : (
              <Empty icon="clipboard" title={t(lang, 'orders.noOrders')} sub={t(lang, 'orders.noOrdersSub')} />
            )
          }
        />
        {buckets.NEW > 0 && orderFilter !== 'action' ? (
          <Press
            onPress={() => { setSearch(''); setOrderFilter('action'); }}
            accessibilityRole="button"
            accessibilityLabel={t(lang, 'orders.review', { n: buckets.NEW })}
            accessibilityHint={t(lang, 'orders.reviewHint')}
            style={[styles.newTray, { backgroundColor: colors.statusWarningSurface, borderColor: colors.statusWarning }]}
          >
            <Feather name="bell" size={14} color={colors.statusWarning} />
            <Text style={{ color: colors.statusWarning, fontWeight: '700', fontSize: 13 }}>
              {t(lang, 'orders.review', { n: buckets.NEW })}
            </Text>
          </Press>
        ) : null}
      </View>
    );
  };

  const renderMenu = () => (
    <View style={styles.flex}>
      <View style={{ paddingHorizontal: space.md, paddingTop: space.sm, gap: space.xs }}>
        {syncIssue ? (
          <View
            accessibilityRole="alert"
            style={{
              padding: space.sm,
              borderRadius: radius.md,
              borderWidth: 1,
              borderColor: colors.statusWarning,
              backgroundColor: colors.statusWarningSurface,
              gap: space.xs,
            }}
          >
            <Text style={{ color: colors.statusWarning, fontSize: 13, fontWeight: '600' }}>
              {syncIssue}
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 11 }}>
              {lastLoadedAt ? `Last confirmed order read: ${new Date(lastLoadedAt).toLocaleTimeString()}` : 'No confirmed order read in this scope'}
            </Text>
            <Btn title="Retry sync" compact variant="soft" loading={loading} onPress={() => void load()} accessibilityLabel="Retry partner data sync" />
          </View>
        ) : null}
        {/* Faltu partner menu navigation: items and add-ons remain separate. */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          {(['items', 'addons'] as const).map((t) => {
            const on = menuTab === t;
            return (
              <Press
                key={t}
                onPress={() => setMenuTab(t)}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={t === 'items' ? 'Menu items' : 'Add-ons'}
                style={{
                  paddingHorizontal: 14,
                  paddingVertical: 7,
                  minHeight: 48,
                  justifyContent: 'center',
                  alignItems: 'center',
                  borderRadius: 999,
                  backgroundColor: on ? colors.text : colors.surfaceHigh,
                  borderWidth: 1,
                  borderColor: on ? colors.text : colors.border,
                }}
              >
                <Text style={{ color: on ? colors.surface : colors.textSecondary, fontSize: 13, fontWeight: '600' }}>
                  {t === 'items' ? 'Menu Items' : 'Add-ons'}
                </Text>
              </Press>
            );
          })}
          <View style={{ flex: 1 }} />
          <Press
            onPress={() => setShowCreateCategory((v) => !v)}
            accessibilityRole="button"
            accessibilityLabel={t(lang, 'menu.createCategory')}
            accessibilityState={{ selected: showCreateCategory }}
            style={{ minHeight: 48, justifyContent: 'center', paddingVertical: 6 }}
          >
            <Text style={{ color: colors.accent, fontSize: 13, fontWeight: '700' }}>{t(lang, 'menu.createCategory')}</Text>
          </Press>
        </View>
        {showCreateCategory ? (
          <View style={{ flexDirection: 'row', gap: space.xs, alignItems: 'center' }}>
            <TextInput
              style={[styles.input, { flex: 1, color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
              value={newCategoryName}
              onChangeText={setNewCategoryName}
              placeholder={t(lang, 'menu.categoryName')}
              placeholderTextColor={colors.textMuted}
              accessibilityLabel={t(lang, 'menu.categoryName')}
            />
            <Btn
              title="Create"
              compact
              loading={busy === 'create-category'}
              disabled={!categoryConfirmed}
              onPress={() => void createCategory()}
              accessibilityLabel="Create the category"
            />
            <Btn title="Cancel" compact variant="ghost" onPress={() => setShowCreateCategory(false)} />
          </View>
        ) : null}
        {showCreateCategory && !categoryConfirmed ? (
          <View style={{ gap: space.xs }}>
            <Text accessibilityLiveRegion="polite" style={{ color: colors.statusWarning, fontSize: 12 }}>{t(lang, 'menu.categoryUnknown')}</Text>
            <Btn title={t(lang, 'common.retry')} compact variant="soft" loading={loading || refreshing} onPress={onRefresh} />
          </View>
        ) : null}
        {menuTab === 'items' ? (
        <>
        <View style={{ flexDirection: 'row', gap: space.xs }}>
          <TextInput
            style={[styles.input, { flex: 1, color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
            value={search}
            onChangeText={setSearch}
            placeholder={t(lang, 'menu.searchLabel')}
            placeholderTextColor={colors.textMuted}
            accessibilityLabel={t(lang, 'menu.searchLabel')}
            autoCorrect={false}
          />
          <Btn title={showAddDish ? 'Cancel' : 'Add'} compact variant={showAddDish ? 'ghost' : 'primary'} onPress={() => setShowAddDish((v) => !v)} />
        </View>
        {!menuConfirmed ? (
          <View style={{ gap: space.xs }}>
            <Text accessibilityLiveRegion="polite" style={{ color: colors.statusWarning, fontSize: 12 }}>{t(lang, 'menu.syncUnknownSub')}</Text>
            <Btn title={t(lang, 'common.retry')} compact variant="soft" loading={loading || refreshing} onPress={onRefresh} />
          </View>
        ) : null}
        {hiddenCount > 0 ? (
          <View>
            <Btn
              title={t(lang, 'menu.restoreAll', { n: hiddenCount })}
              compact
              variant="soft"
              loading={busy === 'restock-all'}
              disabled={!menuConfirmed}
              onPress={() => void restockAll()}
              accessibilityLabel={t(lang, 'menu.restoreAllLabel', { n: hiddenCount })}
              accessibilityHint={t(lang, 'menu.restoreHint')}
            />
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 4 }}>
              {t(lang, 'menu.restoreHint')}
            </Text>
          </View>
        ) : null}
        {showAddDish ? (
          <Card style={{ marginTop: space.xs }}>
            <Text style={{ color: colors.text, fontWeight: '600', marginBottom: space.xs }}>New dish</Text>
            <TextInput
              style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
              value={newDishName}
              onChangeText={setNewDishName}
              placeholder="Dish name"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel="Dish name"
            />
            <TextInput
              style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md, marginTop: space.xs }]}
              value={newDishPrice}
              onChangeText={setNewDishPrice}
              placeholder="Price in ₹ (whole rupees)"
              keyboardType="number-pad"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel="Price in rupees"
            />
            <View style={{ marginTop: space.sm }}>
              <Btn title="Save dish" compact loading={busy === 'add-dish'} disabled={!menuConfirmed} onPress={() => void addDish()} />
            </View>
          </Card>
        ) : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {['', ...categories].map((c) => (
            <Press
              key={c || 'all'}
              onPress={() => setCatFilter(c)}
              accessibilityRole="button"
              accessibilityState={{ selected: catFilter === c }}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 6,
                minHeight: 48,
                minWidth: 48,
                justifyContent: 'center',
                alignItems: 'center',
                borderRadius: radius.full,
                backgroundColor: catFilter === c ? colors.accent : colors.surfaceHigh,
                borderWidth: 1,
                borderColor: catFilter === c ? colors.accent : colors.border,
              }}
            >
              <Text style={{ color: catFilter === c ? colors.textOnAccentPrimary : colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
                {c || 'All'}
              </Text>
            </Press>
          ))}
        </View>
        </>
        ) : null}
      </View>
      {menuTab === 'items' ? (
      <SectionList
        style={{ flex: 1 }}
        sections={menuSections}
        keyExtractor={(p) => String(p.id)}
        refreshControl={refreshControl}
        contentContainerStyle={{ paddingHorizontal: space.md, paddingBottom: space.xl }}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: space.md }}>
            <Text style={{ color: colors.text, fontSize: 15, fontWeight: '700' }}>{section.title}</Text>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>{section.data.length}</Text>
          </View>
        )}
        renderItem={({ item: p }) => {
          const hidden = p.listed === false;
          const isEditing = editPriceFor === String(p.id);
          return (
            <Card style={{ marginTop: space.xs }}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1, gap: 4 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    {p.imageUrl ? (
                      <Image
                        source={{ uri: imageUri(p.imageUrl) }}
                        style={{ width: 34, height: 34, borderRadius: radius.sm, backgroundColor: colors.surfaceHigh }}
                        accessibilityIgnoresInvertColors
                      />
                    ) : null}
                    {p.veg === true || p.veg === 'true' ? (
                      <View style={{ width: 14, height: 14, borderRadius: 3, borderWidth: 1.5, borderColor: colors.statusSuccess, alignItems: 'center', justifyContent: 'center' }}>
                        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors.statusSuccess }} />
                      </View>
                    ) : (
                      <View style={{ width: 14, height: 14, borderRadius: 3, borderWidth: 1.5, borderColor: colors.statusError, alignItems: 'center', justifyContent: 'center' }}>
                        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors.statusError }} />
                      </View>
                    )}
                    <Text style={{ color: colors.text, fontWeight: '600', flex: 1, minWidth: 0 }}>
                      {p.name}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                    <Pill label={hidden ? '86 — hidden' : 'On menu'} tone={hidden ? 'error' : 'success'} />
                    {p.category ? <Text style={{ color: colors.textMuted, fontSize: 11 }}>{p.category}</Text> : null}
                    <Text style={{ color: colors.text, fontWeight: '700' }}>{paisa(p.pricePaisa ?? 0)}</Text>
                  </View>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 6 }}>
                  {hidden ? (
                    <Btn title={t(lang, 'menu.restoreDish')} compact variant="soft" loading={busy === `listed:${String(p.id)}`} disabled={!menuConfirmed} onPress={() => toggleListed(p)} accessibilityLabel={t(lang, 'menu.restoreDishLabel', { name: p.name })} />
                  ) : (
                    <Btn title={t(lang, 'menu.hideDish')} compact variant="danger" loading={busy === `listed:${String(p.id)}`} disabled={!menuConfirmed} onPress={() => toggleListed(p)} accessibilityLabel={t(lang, 'menu.hideDishLabel', { name: p.name })} />
                  )}
                  <Btn
                    title="Edit"
                    compact
                    variant="ghost"
                    onPress={() => {
                      if (loadGeneration !== authGenerationRef.current || !storeId) return;
                      closeDishEditor();
                      if (isEditing) return;
                      dishEditorRef.current = { generation: loadGeneration, storeId, pid: String(p.id) };
                      setEditPriceFor(String(p.id));
                      setEditPriceValue(String(Math.round((p.pricePaisa ?? 0) / 100)));
                      setEditDescriptionValue(p.description ?? '');
                      setEditImageUrlValue(p.imageUrl ?? '');
                      const nutrition = (p.nutritionalInfo ?? {}) as Record<string, unknown>;
                      const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
                      // Phase 3 detail drafts die with the editor close.
                      setDetailFields({
                        kcal: num(nutrition.calories),
                        protein: num(nutrition.protein),
                        carbs: num(nutrition.carbohydrates),
                        fat: num(nutrition.fat),
                        gst: p.gstRate != null ? String(p.gstRate) : '',
                        serving: p.servingInfo ?? '',
                        spice: p.spiceLevel ?? '',
                        meat: p.meatType ?? '',
                        veg: p.veg === true ? 'veg' : p.veg === false ? 'nonveg' : '',
                      });
                      void fetchAddons(String(p.id));
                    }}
                    accessibilityLabel={`Edit ${p.name}`}
                  />
                </View>
              </View>
              {isEditing ? (
                <View style={{ gap: space.xs, marginTop: space.sm }}>
                  <TextInput
                    style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
                    value={editPriceValue}
                    onChangeText={setEditPriceValue}
                    placeholder="₹ whole rupees"
                    keyboardType="number-pad"
                    placeholderTextColor={colors.textMuted}
                    accessibilityLabel="New price in rupees"
                  />
                  <TextInput
                    style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
                    value={editDescriptionValue}
                    onChangeText={setEditDescriptionValue}
                    placeholder="Description (optional)"
                    placeholderTextColor={colors.textMuted}
                    accessibilityLabel="Dish description"
                  />
                  <TextInput
                    style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
                    value={editImageUrlValue}
                    onChangeText={setEditImageUrlValue}
                    placeholder="Image URL (optional)"
                    autoCapitalize="none"
                    autoCorrect={false}
                    placeholderTextColor={colors.textMuted}
                    accessibilityLabel="Dish image URL"
                  />
                  {editImageUrlValue.trim() ? (
                    imagePreviewUri(editImageUrlValue) ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <Image
                          source={{ uri: imageUri(imagePreviewUri(editImageUrlValue)!) }}
                          style={{ width: 96, height: 64, borderRadius: radius.sm, backgroundColor: colors.surfaceHigh }}
                          accessibilityLabel={t(lang, 'menu.photoPreview')}
                          accessibilityIgnoresInvertColors
                        />
                        <Text style={{ color: colors.textMuted, fontSize: 11, flex: 1 }}>{t(lang, 'menu.photoPreview')}</Text>
                      </View>
                    ) : (
                      <Text style={{ color: colors.statusWarning, fontSize: 11 }}>{t(lang, 'menu.photoInvalid')}</Text>
                    )
                  ) : null}
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {(['veg', 'nonveg', ''] as const).map((v) => {
                      const on = (detailFields.veg ?? '') === v;
                      return (
                        <Press
                          key={v || 'veg-unset'}
                          onPress={() => setDetailFields((d) => ({ ...d, veg: v }))}
                          accessibilityRole="button"
                          accessibilityState={{ selected: on }}
                          accessibilityLabel={
                            v === 'veg'
                              ? t(lang, 'menu.veg')
                              : v === 'nonveg'
                                ? t(lang, 'menu.nonveg')
                                : t(lang, 'menu.vegUnset')
                          }
                          style={{
                            paddingHorizontal: 10,
                            paddingVertical: 6,
                            borderRadius: radius.full,
                            backgroundColor: on ? colors.accent : colors.surfaceHigh,
                            borderWidth: 1,
                            borderColor: on ? colors.accent : colors.border,
                          }}
                        >
                          <Text style={{ color: on ? colors.textOnAccentPrimary : colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
                            {v === 'veg'
                              ? t(lang, 'menu.veg')
                              : v === 'nonveg'
                                ? t(lang, 'menu.nonveg')
                                : t(lang, 'menu.vegUnset')}
                          </Text>
                        </Press>
                      );
                    })}
                  </View>
                  <View style={{ flexDirection: 'row', gap: space.xs, flexWrap: 'wrap' }}>
                    {(['kcal', 'protein', 'carbs', 'fat'] as const).map((f) => (
                      <TextInput
                        key={f}
                        style={[styles.input, { width: '23%', minWidth: 78, color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
                        value={detailFields[f] ?? ''}
                        onChangeText={(v) => setDetailFields((d) => ({ ...d, [f]: v }))}
                        placeholder={f === 'kcal' ? 'kcal' : `${f} g`}
                        keyboardType="numbers-and-punctuation"
                        placeholderTextColor={colors.textMuted}
                        accessibilityLabel={`Nutrition ${f}`}
                      />
                    ))}
                  </View>
                  <View style={{ flexDirection: 'row', gap: space.xs }}>
                    <TextInput
                      style={[styles.input, { flex: 1, color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
                      value={detailFields.gst ?? ''}
                      onChangeText={(v) => setDetailFields((d) => ({ ...d, gst: v }))}
                      placeholder="GST % (blank = none)"
                      keyboardType="number-pad"
                      placeholderTextColor={colors.textMuted}
                      accessibilityLabel="GST rate percent"
                    />
                    <TextInput
                      style={[styles.input, { flex: 1, color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
                      value={detailFields.serving ?? ''}
                      onChangeText={(v) => setDetailFields((d) => ({ ...d, serving: v }))}
                      placeholder="Serving info (serves 2)"
                      placeholderTextColor={colors.textMuted}
                      accessibilityLabel="Serving info"
                    />
                  </View>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {['', 'mild', 'medium', 'hot', 'extra-hot'].map((s) => (
                      <Press
                        key={s || 'spice-any'}
                        onPress={() => setDetailFields((d) => ({ ...d, spice: s }))}
                        accessibilityRole="button"
                        accessibilityState={{ selected: (detailFields.spice ?? '') === s }}
                        style={{
                          paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.full,
                          backgroundColor: (detailFields.spice ?? '') === s ? colors.accent : colors.surfaceHigh,
                          borderWidth: 1, borderColor: (detailFields.spice ?? '') === s ? colors.accent : colors.border,
                        }}
                      >
                        <Text style={{ color: (detailFields.spice ?? '') === s ? colors.textOnAccent : colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
                          {s ? `🌶 ${s}` : 'Spice: any'}
                        </Text>
                      </Press>
                    ))}
                  </View>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {['', 'chicken', 'mutton', 'fish', 'prawn', 'paneer', 'egg', 'other'].map((m) => (
                      <Press
                        key={m || 'meat-any'}
                        onPress={() => setDetailFields((d) => ({ ...d, meat: m }))}
                        accessibilityRole="button"
                        accessibilityState={{ selected: (detailFields.meat ?? '') === m }}
                        style={{
                          paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.full,
                          backgroundColor: (detailFields.meat ?? '') === m ? colors.accent : colors.surfaceHigh,
                          borderWidth: 1, borderColor: (detailFields.meat ?? '') === m ? colors.accent : colors.border,
                        }}
                      >
                        <Text style={{ color: (detailFields.meat ?? '') === m ? colors.textOnAccent : colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
                          {m || 'Type: any'}
                        </Text>
                      </Press>
                    ))}
                  </View>
                  <View style={{ gap: space.xs, marginTop: space.xs }}>
                    <Text style={{ color: colors.textSecondary, fontWeight: '600' }}>Variants</Text>
                    {products.filter((v) => String(v.variantGroupId ?? '') === String(p.id)).length === 0 ? (
                      <Text style={{ color: colors.textMuted, fontSize: 12 }}>None yet — a variant becomes its own price line.</Text>
                    ) : (
                      products
                        .filter((v) => String(v.variantGroupId ?? '') === String(p.id))
                        .map((v) => (
                          <View key={String(v.id)} style={styles.rowBetween}>
                            <Text style={{ color: colors.text, flexShrink: 1 }}>{v.name}</Text>
                            <Text style={{ color: colors.textMuted }}>{paisa(v.pricePaisa)}</Text>
                            <Text style={{ color: colors.textMuted, fontSize: 11 }}>{String(v.variantLabel ?? '')}</Text>
                          </View>
                        ))
                    )}
                    <View style={{ flexDirection: 'row', gap: space.xs }}>
                      <TextInput
                        style={[styles.input, { flex: 1, color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
                        value={detailFields['v-name'] ?? ''}
                        onChangeText={(v) => setDetailFields((d) => ({ ...d, 'v-name': v }))}
                        placeholder="Variant name"
                        placeholderTextColor={colors.textMuted}
                        accessibilityLabel="Variant name"
                      />
                      <TextInput
                        style={[styles.input, { width: 70, color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
                        value={detailFields['v-label'] ?? ''}
                        onChangeText={(v) => setDetailFields((d) => ({ ...d, 'v-label': v }))}
                        placeholder="500 g"
                        accessibilityLabel="Variant label"
                        placeholderTextColor={colors.textMuted}
                      />
                      <TextInput
                        style={[styles.input, { width: 70, color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
                        value={detailFields['v-price'] ?? ''}
                        onChangeText={(v) => setDetailFields((d) => ({ ...d, 'v-price': v }))}
                        placeholder="₹"
                        keyboardType="number-pad"
                        accessibilityLabel="Variant price in rupees"
                        placeholderTextColor={colors.textMuted}
                      />
                      <Btn title="Add" compact variant="soft" loading={busy === `variant-add:${String(p.id)}`} disabled={!menuConfirmed} onPress={() => void addVariant(p)} accessibilityLabel="Add variant" />
                    </View>
                  </View>
                  <View style={{ gap: space.xs, marginTop: space.xs }}>
                    <Text style={{ color: colors.textSecondary, fontWeight: '600' }}>Add-ons</Text>
                    {addonsLoadState === 'loading' ? (
                      <Text accessibilityLiveRegion="polite" style={{ color: colors.textMuted, fontSize: 12 }}>{t(lang, 'common.loading')}</Text>
                    ) : addonsLoadState === 'error' ? (
                      <View accessibilityRole="alert" style={{ gap: space.xs }}>
                        <Text style={{ color: colors.textMuted, fontSize: 12 }}>{t(lang, 'menu.dishAddonsFailed')}</Text>
                        <Btn title={t(lang, 'common.retry')} compact variant="soft" onPress={() => void fetchAddons(String(p.id))} />
                      </View>
                    ) : addonsLoadState === 'ready' && productAddons.length === 0 ? (
                      <Text style={{ color: colors.textMuted, fontSize: 12 }}>{t(lang, 'menu.addonsEmpty')}</Text>
                    ) : (
                      productAddons.map((a) => (
                        <View key={a.id} style={[styles.rowBetween, { gap: space.xs }]}>
                          <Text style={{ color: colors.text, flexShrink: 1 }}>{a.name}</Text>
                          <Text style={{ color: colors.textMuted }}>{paisa(a.pricePaisa)}</Text>
                          <Btn title="Delete" compact variant="ghost" loading={busy === `addon-del:${a.id}`} disabled={addonsLoadState !== 'ready'} onPress={() => void deleteProductAddon(a)} accessibilityLabel={`Delete add-on ${a.name}`} />
                        </View>
                      ))
                    )}
                    <View style={{ flexDirection: 'row', gap: space.xs }}>
                      <TextInput
                        style={[styles.input, { flex: 1, color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
                        value={detailFields['addon-name'] ?? ''}
                        onChangeText={(v) => setDetailFields((d) => ({ ...d, 'addon-name': v }))}
                        placeholder="Add-on name (Cheese)"
                        placeholderTextColor={colors.textMuted}
                        accessibilityLabel="Add-on name"
                      />
                      <TextInput
                        style={[styles.input, { width: 90, color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
                        value={detailFields['addon-price'] ?? ''}
                        onChangeText={(v) => setDetailFields((d) => ({ ...d, 'addon-price': v }))}
                        placeholder="₹ upcharge"
                        keyboardType="number-pad"
                        placeholderTextColor={colors.textMuted}
                        accessibilityLabel="Add-on price in rupees"
                      />
                      <Btn title="Add" compact variant="soft" loading={busy === `addon-add:${String(p.id)}`} disabled={addonsLoadState !== 'ready'} onPress={() => void addAddon(p)} accessibilityLabel="Add add-on" />
                    </View>
                  </View>
                  <Btn title="Save" compact loading={busy === `edit:${String(p.id)}`} disabled={!menuConfirmed} onPress={() => void updateDish(p)} />
                </View>
              ) : null}
            </Card>
          );
        }}
        ListEmptyComponent={
          loading || refreshing ? (
            <SkeletonList rows={4} />
          ) : storeId && !menuConfirmed ? (
            <Empty icon="alert-circle" title={t(lang, 'menu.syncUnknown')} sub={t(lang, 'menu.syncUnknownSub')} />
          ) : !storeId ? (
            <Empty icon="book" title={t(lang, 'menu.outletMissing')} sub={t(lang, 'menu.outletMissingSub')} />
          ) : search.trim() || catFilter ? (
            <View style={{ gap: space.xs }}>
              <Empty icon="book" title={t(lang, 'menu.noMatch')} sub={t(lang, 'menu.noMatchSub')} />
              <Btn title={t(lang, 'orders.clearFilters')} variant="soft" onPress={() => { setSearch(''); setCatFilter(''); }} />
            </View>
          ) : (
            <Empty icon="book" title={t(lang, 'menu.empty')} sub={t(lang, 'menu.emptySub')} />
          )
        }
      />
      ) : (
          /* Swiggy's "Add-ons" tab: the store's add-on groups. */
          <SectionList
            style={{ flex: 1 }}
            sections={addonSections}
            keyExtractor={(a) => a.name}
            refreshControl={refreshControl}
            contentContainerStyle={{ paddingHorizontal: space.md, paddingBottom: space.xl }}
            stickySectionHeadersEnabled={false}
            renderSectionHeader={({ section }) => (
              <Text style={{ color: colors.text, fontSize: 15, fontWeight: '700', marginTop: space.md }}>
                {section.title}
              </Text>
            )}
            renderItem={({ item }) => (
              <Card style={{ marginTop: space.xs }}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.text, fontWeight: '600' }}>{item.name}</Text>
                    <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                      {item.products} {item.products === 1 ? 'dish' : 'dishes'} · {paisa(item.pricePaisa)}
                    </Text>
                  </View>
                </View>
              </Card>
            )}
            ListEmptyComponent={
              loading || refreshing ? <SkeletonList rows={3} /> : syncIssue ? (
                <Empty icon="alert-circle" title={t(lang, 'menu.syncUnknown')} sub={t(lang, 'menu.syncUnknownSub')} />
              ) : <Empty icon="tag" title={t(lang, 'menu.addonsEmpty')} sub={t(lang, 'menu.addonsEmptySub')} />
            }
          />
        )}
    </View>
  );

  const renderMore = () => (
    <ScrollView
      ref={moreScrollRef}
      style={{ flex: 1 }}
      refreshControl={refreshControl}
      contentContainerStyle={{ padding: space.md, gap: space.md }}
    >
      <SectionTitle>Account</SectionTitle>
      <Card>
        <Text style={{ color: colors.text, fontWeight: '600' }}>{me?.name || me?.sub || 'Partner'}</Text>
        <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
          Role: {me?.role || 'unknown'} · Store {storeId ? short(storeId) : '—'}
        </Text>
        {store ? (
          <>
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
              {store.name} · {storeStatusLabel(store.intakeMode, store.isOpen)}
            </Text>
            {store.cuisine || store.location ? (
              <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
                {[store.cuisine, store.location].filter(Boolean).join(' · ')}
              </Text>
            ) : null}
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
              {t(lang, 'more.hours')}:{' '}
              {store.openLocal && store.closeLocal
                ? `${store.openLocal}–${store.closeLocal}${store.timezone ? ` (${store.timezone})` : ''}`
                : '—'}
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 2 }}>
              {t(lang, 'more.hoursReadOnly')}
            </Text>
          </>
        ) : null}
      </Card>
      <SectionTitle>{t(lang, 'more.language')}</SectionTitle>
      <Card>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {LANGS.map((l) => (
            <Btn
              key={l.id}
              title={l.label}
              compact
              variant={lang === l.id ? 'primary' : 'ghost'}
              onPress={() => changeLang(l.id)}
              accessibilityLabel={`${t(lang, 'more.language')}: ${l.label}`}
              accessibilityState={{ selected: lang === l.id }}
            />
          ))}
        </View>
        <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 6 }}>
          Order board, filters, CTAs and new detail surfaces are translated. Older settings copy stays
          English until it gets message keys.
        </Text>
      </Card>
      {isOwnerRole ? (
        <>
          <SectionTitle>Outlets</SectionTitle>
          <Card>
            {myStores.length === 0 ? (
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>No outlets yet</Text>
            ) : (
              myStores.map((o) => (
                <View key={o.id} style={styles.detailRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.text }} numberOfLines={1}>
                      {o.name}
                    </Text>
                    <Text style={{ color: colors.textMuted, fontSize: 11 }} numberOfLines={1}>
                      {outletAddressLine(o) || '—'} · {outletApprovalLabel(o.approvedAt)}
                    </Text>
                  </View>
                  <Pill
                    label={storeStatusLabel(o.intakeMode, o.isOpen)}
                    tone={storeStatusLabel(o.intakeMode, o.isOpen) === 'Open' ? 'success' : 'warning'}
                  />
                </View>
              ))
            )}
            {me?.role === 'partner' ? (
              addOutletOpen ? (
                <View style={{ marginTop: space.sm, gap: space.xs }}>
                  <TextInput
                    value={addOutletName}
                    onChangeText={setAddOutletName}
                    placeholder="Your name"
                    accessibilityLabel="Your name"
                    style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
                  />
                  <TextInput
                    value={addOutletRestaurant}
                    onChangeText={setAddOutletRestaurant}
                    placeholder="Restaurant name"
                    accessibilityLabel="Restaurant name"
                    style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
                  />
                  <TextInput
                    value={addOutletLocation}
                    onChangeText={setAddOutletLocation}
                    placeholder="Location"
                    accessibilityLabel="Restaurant location"
                    style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
                  />
                  <TextInput
                    value={addOutletCuisine}
                    onChangeText={setAddOutletCuisine}
                    placeholder="Cuisine (e.g. Biryani)"
                    accessibilityLabel="Cuisine"
                    style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
                  />
                  <Text style={{ color: colors.textMuted, fontSize: 11 }}>
                    We text an OTP to your registered number. The new outlet stays closed until an
                    admin approves it.
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Btn
                      title="Send OTP"
                      compact
                      loading={busy === 'addOutlet'}
                      onPress={() => {
                        if (!addOutletName.trim() || !addOutletRestaurant.trim()) {
                          say('Name and restaurant are required', 'warning');
                          return;
                        }
                        setBusy('addOutlet');
                        void api
                          .registerPartner({
                            name: addOutletName.trim(),
                            phone: String(me?.phone ?? ''),
                            restaurantName: addOutletRestaurant.trim(),
                            location: addOutletLocation.trim() || undefined,
                            cuisine: addOutletCuisine.trim() || undefined,
                          })
                          .then((r) => {
                            say(`OTP sent — ${r.otpLength} digits, valid ${Math.round(r.expiresIn / 60)} min`);
                            setAddOutletOpen(false);
                            setAddOutletName('');
                            setAddOutletRestaurant('');
                            setAddOutletLocation('');
                            setAddOutletCuisine('');
                          })
                          .catch((e) => say(friendlyError(e), 'error'))
                          .finally(() => setBusy(''));
                      }}
                      accessibilityLabel="Send OTP for the new outlet"
                    />
                    <Btn title="Cancel" compact variant="ghost" onPress={() => setAddOutletOpen(false)} />
                  </View>
                </View>
              ) : (
                <View style={{ marginTop: space.sm }}>
                  <Btn
                    title="+ Add outlet"
                    compact
                    variant="soft"
                    onPress={() => setAddOutletOpen(true)}
                    accessibilityLabel="Register another outlet"
                    accessibilityHint="Adds another restaurant to your partner account"
                  />
                </View>
              )
            ) : null}
          </Card>
        </>
      ) : null}
      {isOwnerRole && store ? (
        <>
          {anchor('feedback', <SectionTitle>Ratings</SectionTitle>)}
      <Card>
        {store?.rating ? (
          <Text style={{ color: colors.text, fontWeight: '600' }}>
            ★ {store.rating.average.toFixed(1)} · {store.rating.count}{' '}
            {store.rating.count === 1 ? 'rating' : 'ratings'}
          </Text>
        ) : (
          <Text style={{ color: colors.textMuted, fontSize: 12 }}>No ratings yet</Text>
        )}
        <TextInput
          value={feedbackQ}
          onChangeText={setFeedbackQ}
          placeholder="Search feedback…"
          accessibilityLabel="Search feedback"
          style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md, marginTop: space.xs }]}
        />
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
          {[0, 1, 2, 3, 4, 5].map((s) => (
            <Btn
              key={s}
              title={s === 0 ? 'All' : `★${s}`}
              compact
              variant={feedbackStars === s ? 'soft' : 'ghost'}
              onPress={() => setFeedbackStars(s)}
              accessibilityLabel={s === 0 ? 'Show all ratings' : `Show ${s} star ratings`}
            />
          ))}
        </View>
        {(feedbackQ.trim() || feedbackStars
          ? feedback.filter(
              (f) =>
                (!feedbackStars || f.stars === feedbackStars) &&
                (!feedbackQ.trim() ||
                  (f.comment ?? '').toLowerCase().includes(feedbackQ.trim().toLowerCase()) ||
                  (f.reply ?? '').toLowerCase().includes(feedbackQ.trim().toLowerCase())),
            )
          : feedback
        )
          .slice(0, 5)
          .map((f) => (
          <View key={f.orderId} style={{ marginTop: space.xs, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: space.xs }}>
            <Text style={{ color: colors.text, fontSize: 12 }}>
              ★ {f.stars} · {short(String(f.orderId))}
              {f.comment ? ` — ${f.comment}` : ''}
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 11 }}>{relativeTimeText(lang, f.createdAt)}</Text>
            {f.reply ? (
              <Text style={{ color: colors.textMuted, fontSize: 11, fontStyle: 'italic' }}>↩ You: {f.reply}</Text>
            ) : (
              <View style={{ flexDirection: 'row', gap: 6, marginTop: 4, alignItems: 'center' }}>
                <TextInput
                  value={ownerForm[`rating-reply:${f.orderId}`] ?? ''}
                  onChangeText={(v) => setOwnerForm((form) => ({ ...form, [`rating-reply:${f.orderId}`]: v }))}
                  placeholder="Reply to this review…"
                  placeholderTextColor={colors.textMuted}
                  maxLength={300}
                  accessibilityLabel={`Reply to rating ${short(String(f.orderId))}`}
                  style={[{ flex: 1, color: colors.text, borderColor: colors.border, backgroundColor: colors.surfaceLow, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 8, paddingVertical: 4, fontSize: 12 }]}
                />
                <Btn
                  title="Reply"
                  compact
                  loading={busy === `rating-reply:${f.orderId}`}
                  onPress={() => void replyRating(f)}
                  accessibilityLabel={`Send reply to ${short(String(f.orderId))}`}
                />
              </View>
            )}
          </View>
        ))}
        {dishRatings.length ? (
          <View style={{ marginTop: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: space.xs }}>
            <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: '600' }}>DISH RATINGS · per-dish stars</Text>
            {dishRatings.map((d) => (
              <View key={d.productId} style={{ flexDirection: 'row', marginTop: 4, alignItems: 'center' }}>
                <Text style={{ color: colors.text, fontSize: 12, flex: 1 }} numberOfLines={1}>
                  {d.name ?? short(String(d.productId))}
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: 11 }}>
                  ★ {d.avg.toFixed(1)} · {d.orders} {d.orders === 1 ? 'unit' : 'units'}
                </Text>
              </View>
            ))}
            <Text style={{ color: colors.textMuted, fontSize: 10 }}>
              Derived from recent rated orders — dishes inherit the order's stars by units.
            </Text>
          </View>
        ) : null}
      </Card>
        </>
      ) : null}
      {canSeeStatements ? (
        <>
      {anchor('statements', <SectionTitle>Finance</SectionTitle>)}
      <Card>
        {settlementsLoadState === 'loading' && settlements.length === 0 ? (
          <Text style={{ color: colors.textMuted, fontSize: 12 }}>
            {t(lang, 'more.settlementsLoading')}
          </Text>
        ) : settlementsLoadState === 'error' && settlements.length === 0 ? (
          <View style={{ gap: space.sm }}>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>
              {t(lang, 'more.settlementsLoadFailed')}
            </Text>
            <Btn title={t(lang, 'common.retry')} compact variant="soft" loading={refreshing} onPress={onRefresh} />
          </View>
        ) : settlements.length === 0 ? (
          <Text style={{ color: colors.textMuted, fontSize: 12 }}>
            {t(lang, 'more.noSettlements')}
          </Text>
        ) : (
          <>
            {settlementsLoadState === 'error' ? (
              <View style={{ gap: 4, marginBottom: space.sm }}>
                <Text style={{ color: colors.statusWarning, fontSize: 11 }}>
                  {t(lang, 'more.settlementsShowingCached')}
                </Text>
                <Btn title={t(lang, 'common.retry')} compact variant="soft" loading={refreshing} onPress={onRefresh} />
              </View>
            ) : settlementsLoadState === 'loading' ? (
              <Text style={{ color: colors.textMuted, fontSize: 10, marginBottom: space.xs }}>
                {t(lang, 'more.settlementsRefreshing')}
              </Text>
            ) : null}
            <View style={{ alignItems: 'flex-end', marginBottom: space.xs }}>
              <Btn
                title={t(lang, 'more.exportPdf', { n: settlements.length })}
                compact
                variant="soft"
                loading={exportingStatements}
                disabled={settlementsLoadState === 'loading'}
                onPress={() => void exportPartnerStatements()}
                accessibilityLabel={t(lang, 'more.exportPdf', { n: settlements.length })}
              />
            </View>
            {settlements.slice(0, 6).map((s) => (
              <View key={s.id} style={{ paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }}>
                <View style={styles.rowBetween}>
                  <Text style={{ color: colors.text, fontSize: 12, flex: 1 }}>{s.week}</Text>
                  <Pill label={t(lang, settlementStatusKey(s.status))} tone={SETTLEMENT_TONE[s.status] ?? 'neutral'} />
                </View>
                {settlementLines(s).map((r) => (
                  <View key={r.label} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={{ color: colors.textMuted, fontSize: 11 }}>
                      {r.label === 'Gross'
                        ? t(lang, 'more.gross')
                        : r.label === 'Deductions'
                          ? t(lang, 'more.deductions')
                          : t(lang, 'more.net')}
                    </Text>
                    <Text style={{ color: r.label === 'Net' ? colors.text : colors.textMuted, fontSize: 11, fontWeight: r.label === 'Net' ? '700' : '400' }}>
                      {paisa(r.paisa)}
                    </Text>
                  </View>
                ))}
                <Text style={{ color: colors.textMuted, fontSize: 10, marginTop: 4 }}>
                  {t(lang, 'more.ordersIncluded', { n: settlementOrderCount(s) })}
                </Text>
                {s.payout ? (
                  <View style={{ marginTop: 6, gap: 3 }}>
                    <View style={styles.rowBetween}>
                      <Text style={{ color: colors.textMuted, fontSize: 11 }}>{t(lang, 'more.payout')}</Text>
                      <Pill label={t(lang, payoutStatusKey(s.payout.status))} tone={PAYOUT_TONE[s.payout.status] ?? 'neutral'} />
                    </View>
                    <View style={styles.rowBetween}>
                      <Text style={{ color: colors.textSecondary, fontSize: 11 }}>
                        {t(lang, 'more.payoutAmount')}: {paisa(s.payout.amountPaisa)}
                      </Text>
                      <Text style={{ color: colors.textMuted, fontSize: 10 }}>{s.payout.method.toUpperCase()}</Text>
                    </View>
                    {s.payout.gatewayPayoutId ? (
                      <Text selectable style={{ color: colors.textMuted, fontSize: 10 }}>
                        {t(lang, 'more.payoutReference')}: {s.payout.gatewayPayoutId}
                      </Text>
                    ) : null}
                    <Text style={{ color: colors.textMuted, fontSize: 10 }}>
                      {s.payout.processedAt ? t(lang, 'more.payoutProcessed') : t(lang, 'more.payoutRecorded')} ·{' '}
                      {relativeTimeText(lang, s.payout.processedAt ?? s.payout.createdAt)}
                    </Text>
                  </View>
                ) : s.payout === null ? (
                  <Text style={{ color: colors.textMuted, fontSize: 10, marginTop: 5 }}>
                    {t(lang, 'more.noPayout')}
                  </Text>
                ) : (
                  <Text style={{ color: colors.textMuted, fontSize: 10, marginTop: 5 }}>
                    {t(lang, 'more.payoutDetailsUnavailable')}
                  </Text>
                )}
              </View>
            ))}
            <Text style={{ color: colors.textMuted, fontSize: 10, marginTop: 6 }}>{t(lang, 'more.settlementNote')}</Text>
          </>
        )}
      </Card>
        </>
      ) : null}
      {canSeeOutlets ? (
        <>
      <SectionTitle>Outlets</SectionTitle>
      <Card>
        {myStores.length === 0 ? (
          <Text style={{ color: colors.textMuted, fontSize: 12 }}>No outlets on this account</Text>
        ) : (
          myStores.map((o) => {
            const current = o.id === storeId;
            return (
              <View key={o.id} style={styles.detailRow}>
                <Text style={{ color: colors.text, flex: 1 }} numberOfLines={1}>
                  {o.name}
                </Text>
                {current ? (
                  <Pill label="Current" tone="info" />
                ) : (
                  <Btn
                    title="Switch"
                    compact
                    variant="soft"
                    loading={busy === `switch:${o.id}`}
                    onPress={() => void switchOutlet(o.id)}
                    accessibilityLabel={`Switch to ${o.name}`}
                  />
                )}
              </View>
            );
          })
        )}
      </Card>
        </>
      ) : null}
      {isOwnerRole ? (
        <>
          <SectionTitle>Staff</SectionTitle>
      <Card>
        {storeStaff.length === 0 ? (
          <Text style={{ color: colors.textMuted, fontSize: 12 }}>No staff added yet</Text>
        ) : (
          storeStaff.map((s) => (
            <View key={s.id} style={styles.detailRow}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: s.active ? colors.text : colors.textMuted, fontSize: 12 }}>{s.name}</Text>
                <Text style={{ color: colors.textMuted, fontSize: 11 }}>
                  {s.role || 'staff'} · {s.userId ? t(lang, 'staff.accountLinked') : t(lang, 'staff.accountUnlinked')}
                  {s.active ? '' : ' · paused'}
                </Text>
              </View>
              {s.active || canReactivateStaff(String(me?.role ?? '')) ? (
                <Btn title={s.active ? t(lang, 'action.pause') : t(lang, 'action.resume')} compact variant="soft" loading={busy === `staff-toggle:${s.id}`} onPress={() => void toggleStaff(s)} accessibilityLabel={`${s.active ? t(lang, "action.pause") : t(lang, "action.resume")} staff ${s.name}`} />
              ) : (
                <Text style={{ color: colors.textMuted, fontSize: 10, flex: 1 }}>
                  {t(lang, 'staff.reactivationAdminOnly')}
                </Text>
              )}
              <Btn title={t(lang, 'staff.removeConfirm')} compact variant="ghost" loading={busy === `staff-del:${s.id}`} onPress={() => confirmDeleteStaff(s)} accessibilityLabel={`${t(lang, 'staff.removeConfirm')} staff ${s.name}`} />
            </View>
          ))
        )}
        {storeStaff.length > 0 ? null : null}
        <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: space.xs }}>
          {t(lang, 'staff.rosterOnly')}
        </Text>
        {String(me?.role ?? '') !== 'admin' ? (
          <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 4 }}>
            {t(lang, 'staff.defaultKitchenRole')}
          </Text>
        ) : null}
        <View style={{ flexDirection: 'row', gap: space.xs, marginTop: space.xs, flexWrap: 'wrap' }}>
          <TextInput
            style={[styles.input, { flex: 1, color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
            value={ownerForm['staff-name'] ?? ''}
            onChangeText={(v) => setOwnerForm((f) => ({ ...f, 'staff-name': v }))}
            placeholder="Name (e.g. Ramesh)"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="Staff name"
          />
          {String(me?.role ?? '') === 'admin' ? (
            <TextInput
              style={[styles.input, { width: 108, color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
              value={ownerForm['staff-role'] ?? ''}
              onChangeText={(v) => setOwnerForm((f) => ({ ...f, 'staff-role': v }))}
              placeholder="kitchen"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel="Staff role (admin only)"
            />
          ) : null}
          <Btn title="Add" compact variant="soft" loading={busy === 'staff-add'} onPress={() => void addStaff()} accessibilityLabel="Add staff" />
        </View>
      </Card>

          <SectionTitle>Leave schedule</SectionTitle>
      <Card>
        {storeLeaves.length === 0 ? (
          <Text style={{ color: colors.textMuted, fontSize: 12 }}>No planned closures</Text>
        ) : (
          storeLeaves.map((l) => (
            <View key={l.id} style={styles.detailRow}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontSize: 12 }}>{l.label}</Text>
                <Text style={{ color: colors.textMuted, fontSize: 11 }}>{String(l.startDate)} → {String(l.endDate)}</Text>
              </View>
              <Btn title="Remove" compact variant="ghost" loading={busy === `leave-del:${l.id}`} onPress={() => void deleteLeave(l)} accessibilityLabel={`Remove leave ${l.label}`} />
            </View>
          ))
        )}
        <View style={{ flexDirection: 'row', gap: space.xs, marginTop: space.xs }}>
          <TextInput
            style={[styles.input, { flex: 1, color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
            value={ownerForm['leave-label'] ?? ''}
            onChangeText={(v) => setOwnerForm((f) => ({ ...f, 'leave-label': v }))}
            placeholder="Diwali holiday"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="Leave label"
          />
          <TextInput
            style={[styles.input, { width: 104, color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
            value={ownerForm['leave-start'] ?? ''}
            onChangeText={(v) => setOwnerForm((f) => ({ ...f, 'leave-start': v }))}
            placeholder="2026-11-08"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="Leave start date"
          />
          <TextInput
            style={[styles.input, { width: 104, color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
            value={ownerForm['leave-end'] ?? ''}
            onChangeText={(v) => setOwnerForm((f) => ({ ...f, 'leave-end': v }))}
            placeholder="2026-11-09"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="Leave end date"
          />
          <Btn title="Add" compact variant="soft" loading={busy === 'leave-add'} onPress={() => void addLeave()} accessibilityLabel="Add leave" />
        </View>
      </Card>

          <SectionTitle>{t(lang, 'menu.categoryTimings')}</SectionTitle>
      <Card>
        {!categoryConfirmed ? (
          <View style={{ gap: space.xs }}>
            <Text accessibilityLiveRegion="polite" style={{ color: colors.statusWarning, fontSize: 12 }}>{t(lang, 'menu.categoryUnknown')}</Text>
            <Btn title={t(lang, 'common.retry')} compact variant="soft" loading={loading || refreshing} onPress={onRefresh} />
          </View>
        ) : null}
        {categoryConfigs.length === 0 && categories.length === 0 ? (
          categoryConfirmed ? <Text style={{ color: colors.textMuted, fontSize: 12 }}>{t(lang, 'menu.categoryEmpty')}</Text> : null
        ) : (
          (categoryConfigs.length > 0 ? categoryConfigs.map((c) => c.name) : categories).map((name) => {
            const cfg = categoryConfigs.find((x) => x.name === name);
            const timings = (cfg?.timings ?? {}) as Record<string, unknown>;
            return (
              <View key={name} style={{ marginTop: space.xs }}>
                <View style={styles.rowBetween}>
                  <Text style={{ color: colors.text, fontSize: 12, flex: 1 }} numberOfLines={1}>{name}</Text>
                  {cfg ? <Pill label={cfg.listed ? 'listed' : 'hidden'} tone={cfg.listed ? 'success' : 'neutral'} /> : null}
                  <Btn title={t(lang, 'menu.save')} compact variant="soft" loading={busy === `cat-timing:${name}`} disabled={!categoryConfirmed} onPress={() => void saveCategoryTimings(name)} accessibilityLabel={t(lang, 'menu.timingSaveLabel', { name })} />
                </View>
                <View style={{ flexDirection: 'row', gap: space.xs }}>
                  <TextInput
                    style={[styles.input, { flex: 1, color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
                    value={ownerForm[`cat-from:${name}`] ?? (typeof timings.from === 'string' ? timings.from : '')}
                    onChangeText={(v) => setOwnerForm((f) => ({ ...f, [`cat-from:${name}`]: v }))}
                    placeholder="from 08:00"
                    placeholderTextColor={colors.textMuted}
                    accessibilityLabel={t(lang, 'menu.timingFrom', { name })}
                  />
                  <TextInput
                    style={[styles.input, { flex: 1, color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
                    value={ownerForm[`cat-to:${name}`] ?? (typeof timings.to === 'string' ? timings.to : '')}
                    onChangeText={(v) => setOwnerForm((f) => ({ ...f, [`cat-to:${name}`]: v }))}
                    placeholder="to 12:00"
                    placeholderTextColor={colors.textMuted}
                    accessibilityLabel={t(lang, 'menu.timingTo', { name })}
                  />
                </View>
              </View>
            );
          })
        )}
      </Card>
      {role !== 'kitchen' ? (
        <>
          {anchor('spark', <SectionTitle>Spark</SectionTitle>)}
          <Card>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>
              Ask about your store — sales, ratings, best sellers. Answers use real data only.
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, marginTop: space.xs }}>
              {SPARK_SUGGESTIONS.map((s) => (
                <Btn
                  key={s}
                  title={s}
                  compact
                  variant="ghost"
                  onPress={() => {
                    setOwnerForm((f) => ({ ...f, 'spark-q': s }));
                    void run('spark-ask', async () => {
                      const r = await api.sparkAsk(storeId, s);
                      setSparkAnswer(r.answer);
                      return 'Answered below';
                    });
                  }}
                  accessibilityLabel={`Ask Spark: ${s}`}
                />
              ))}
            </View>
            <TextInput
              style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md, marginTop: space.xs }]}
              value={ownerForm['spark-q'] ?? ''}
              onChangeText={(v) => setOwnerForm((f) => ({ ...f, 'spark-q': v }))}
              placeholder="e.g. how were sales this week?"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel="Ask Spark"
            />
            <View style={{ flexDirection: 'row', gap: space.xs, marginTop: space.xs, alignItems: 'center' }}>
              <Btn
                title="Ask"
                compact
                loading={busy === 'spark-ask'}
                disabled={!(ownerForm['spark-q'] ?? '').trim()}
                onPress={() =>
                  run('spark-ask', async () => {
                    const r = await api.sparkAsk(storeId, (ownerForm['spark-q'] ?? '').trim());
                    setSparkAnswer(r.answer);
                    return 'Answered below';
                  })
                }
                accessibilityLabel="Ask Spark"
              />
              {sparkAnswer ? (
                <Text style={{ color: colors.text, fontSize: 12, flex: 1 }} accessibilityLiveRegion="polite">
                  {sparkAnswer}
                </Text>
              ) : null}
            </View>
          </Card>
        </>
      ) : null}
      {role === 'partner' || role === 'admin' ? (
        <>
          {anchor('grow', <SectionTitle>Growth · sponsored dishes</SectionTitle>)}
          <Card>
            {adCampaigns.length === 0 ? (
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                No campaigns yet — sponsor a dish to appear at the top of the buyer feed.
              </Text>
            ) : (
              adCampaigns.map((c) => {
                const p = products.find((x) => String(x.id) === c.productId);
                return (
                  <View key={c.id} style={{ flexDirection: 'row', marginTop: space.xs, alignItems: 'center', gap: 6 }}>
                    <Text style={{ color: colors.text, fontSize: 12, flex: 1 }} numberOfLines={1}>
                      {p?.name ?? short(String(c.productId))} · {paisa(c.bidPaisa)}
                    </Text>
                    <Pill label={c.status} tone={c.status === 'ACTIVE' ? 'success' : 'neutral'} />
                    <Btn
                      title={c.status === 'ACTIVE' ? t(lang, 'action.pause') : t(lang, 'action.activate')}
                      compact
                      variant="ghost"
                      loading={busy === `ad-toggle:${c.id}`}
                      onPress={() =>
                        void run(`ad-toggle:${c.id}`, async () => {
                          const next = await api.setAdCampaignStatus(c.id, c.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE');
                          setAdCampaigns((rows) => rows.map((x) => (x.id === next.id ? next : x)));
                          return next.status === 'ACTIVE' ? 'Campaign active' : 'Campaign paused';
                        })
                      }
                      accessibilityLabel={`${c.status === 'ACTIVE' ? 'Pause' : 'Activate'} campaign for ${p?.name ?? short(String(c.productId))}`}
                    />
                  </View>
                );
              })
            )}
            <TextInput
              value={ownerForm['ad-dish'] ?? ''}
              onChangeText={(v) => setOwnerForm((f) => ({ ...f, 'ad-dish': v }))}
              placeholder="Dish to sponsor (exact name)"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel="Dish to sponsor"
              style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md, marginTop: space.xs }]}
            />
            <TextInput
              value={ownerForm['ad-bid'] ?? ''}
              onChangeText={(v) => setOwnerForm((f) => ({ ...f, 'ad-bid': v }))}
              placeholder="Bid ₹ per placement"
              placeholderTextColor={colors.textMuted}
              keyboardType="decimal-pad"
              accessibilityLabel="Bid in rupees"
              style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md, marginTop: space.xs }]}
            />
            <Btn
              title="Create campaign"
              compact
              loading={busy === 'ad-create'}
              onPress={() =>
                void run('ad-create', async () => {
                  const name = (ownerForm['ad-dish'] ?? '').trim().toLowerCase();
                  if (!name) return 'Dish name required';
                  const p = products.find((x) => String(x.name).toLowerCase() === name);
                  if (!p) return 'No dish matches that name';
                  const bid = Number(ownerForm['ad-bid'] ?? '');
                  if (!Number.isFinite(bid) || Math.round(bid * 100) < 1) return 'Bid must be at least ₹0.01';
                  const c = await api.createAdCampaign({ storeId, productId: String(p.id), bidPaisa: Math.round(bid * 100) });
                  setAdCampaigns((rows) => [...rows, c]);
                  setOwnerForm((f) => ({ ...f, 'ad-dish': '', 'ad-bid': '' }));
                  return `Campaign created · ${p.name}`;
                })
              }
              accessibilityLabel="Create ad campaign"
              style={{ marginTop: space.xs, alignSelf: 'flex-start' }}
            />
            <Text style={{ color: colors.textMuted, fontSize: 10, marginTop: 4 }}>
              Only score &gt; 0 campaigns enter the buyer feed. Bids are integer paisa.
            </Text>
          </Card>
        </>
      ) : null}

          {anchor('support', <SectionTitle>{t(lang, 'support.title')}</SectionTitle>)}
      <Card>
        <Text style={{ color: colors.textMuted, fontSize: 12 }}>{t(lang, 'support.subtitle')}</Text>
        {supportBusy ? (
          <Text accessibilityLiveRegion="polite" style={{ color: colors.textMuted, fontSize: 12 }}>{t(lang, 'support.sending')}</Text>
        ) : supportRetry ? (
          <View style={{ gap: space.xs }}>
            <Text accessibilityLiveRegion="polite" style={{ color: colors.statusWarning, fontSize: 12 }}>{t(lang, 'support.sendUnconfirmed')}</Text>
            <Btn title={t(lang, supportRetry === 'review' && supportConfirmed ? 'support.reviewed' : 'common.retry')}
              compact variant="soft" loading={refreshing} onPress={supportRetry === 'review' && supportConfirmed ? acknowledgeSupportRetry : onRefresh} />
          </View>
        ) : !supportConfirmed && !supportBusy && !storeCasesLoadError ? (
          <View style={{ gap: space.xs }}>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>{t(lang, 'support.awaitConfirmation')}</Text>
            <Btn title={t(lang, 'common.retry')} compact variant="soft" loading={refreshing} onPress={onRefresh} />
          </View>
        ) : null}
        {storeCasesLoadError ? (
          <View style={{ gap: space.xs, padding: space.sm, borderRadius: radius.md, backgroundColor: colors.statusWarningSurface }}>
            <Text style={{ color: colors.statusWarning, fontSize: 12 }}>{t(lang, 'support.retry')}</Text>
            <Btn title={t(lang, 'offline.retry')} compact variant="soft" loading={refreshing} onPress={onRefresh} accessibilityLabel={t(lang, 'offline.retry')} />
          </View>
        ) : null}
        <TextInput
          style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
          value={supportCaseSearch}
          onChangeText={setSupportCaseSearch}
          placeholder={t(lang, 'support.search')}
          placeholderTextColor={colors.textMuted}
          maxLength={100}
          accessibilityLabel={t(lang, 'support.search')}
        />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
          {([
            { id: 'all', label: t(lang, 'support.all'), count: supportCaseCounts.all },
            { id: 'OPEN', label: t(lang, 'support.open'), count: supportCaseCounts.OPEN },
            { id: 'RESOLVED', label: t(lang, 'support.resolved'), count: supportCaseCounts.RESOLVED },
            { id: 'CLOSED', label: t(lang, 'support.closed'), count: supportCaseCounts.CLOSED },
          ] as const).map((filter) => (
            <Btn
              key={filter.id}
              title={`${filter.label} · ${filter.count}`}
              compact
              variant={supportCaseFilter === filter.id ? 'primary' : 'soft'}
              onPress={() => setSupportCaseFilter(filter.id)}
              accessibilityState={{ selected: supportCaseFilter === filter.id }}
              accessibilityLabel={`${filter.label}: ${filter.count}`}
            />
          ))}
        </View>
        {visibleStoreCases.length === 0 ? (
          <Empty
            icon="message-circle"
            title={!supportConfirmed && storeCases.length === 0
              ? t(lang, storeCasesLoadError ? 'support.loadFailed' : 'support.checking')
              : storeCases.length === 0
                ? t(lang, 'support.empty')
                : t(lang, 'support.noMatches')}
            sub={storeCasesLoadError ? t(lang, 'support.retry') : ''}
          />
        ) : (
          <>
            {visibleStoreCases.slice(0, 12).map((c) => {
              const messages = (c.messages ?? []).slice(-4);
              return (
                <View key={c.id} style={{ marginTop: space.sm, paddingTop: space.sm, borderTopWidth: 1, borderTopColor: colors.border, gap: space.xs }}>
                  <View style={styles.rowBetween}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={{ color: colors.text, fontSize: 13, fontWeight: '600' }}>{c.subject}</Text>
                      <Text style={{ color: colors.textMuted, fontSize: 10 }} numberOfLines={2}>
                        #{short(c.id)} · {c.intent} · {t(lang, 'support.updated', { date: String(c.updatedAt ?? c.createdAt).slice(0, 10) })}
                      </Text>
                    </View>
                    <Pill label={c.status} tone={c.status === 'OPEN' ? 'warning' : c.status === 'RESOLVED' ? 'success' : 'neutral'} />
                    {c.status === 'OPEN' ? (
                      <Btn title={t(lang, 'support.resolveAction')} compact variant="soft" loading={supportBusy === `case-close:${c.id}`} disabled={!supportConfirmed || !!supportRetry || !!supportBusy} onPress={() => void closeSupportCase(c)} accessibilityLabel={t(lang, 'support.resolveLabel', { id: short(c.id) })} />
                    ) : null}
                  </View>
                  {messages.map((m) => (
                    <View key={m.id} style={{ padding: space.xs, borderRadius: radius.sm, backgroundColor: colors.surfaceLow }}>
                      <Text style={{ color: colors.textMuted, fontSize: 10 }}>{m.authorRole} · {String(m.createdAt ?? '').slice(0, 16).replace('T', ' ')}</Text>
                      <Text style={{ color: colors.text, fontSize: 12 }}>{m.body}</Text>
                    </View>
                  ))}
                  {(c.messages ?? []).length > messages.length ? (
                    <Text style={{ color: colors.textMuted, fontSize: 10 }}>
                      {t(lang, 'support.recentMessages', { shown: messages.length, total: (c.messages ?? []).length })}
                    </Text>
                  ) : null}
                  {c.status === 'OPEN' ? (
                    <View style={{ flexDirection: 'row', gap: space.xs }}>
                      <TextInput
                        style={[styles.input, { flex: 1, color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
                        value={ownerForm[`case-reply:${c.id}`] ?? ''}
                        onChangeText={(v) => setOwnerForm((f) => ({ ...f, [`case-reply:${c.id}`]: v }))}
                        placeholder={t(lang, 'support.replyPlaceholder')}
                        placeholderTextColor={colors.textMuted}
                        maxLength={1000}
                        accessibilityLabel={t(lang, 'support.replyLabel', { id: short(c.id) })}
                      />
                      <Btn title={t(lang, 'support.replyAction')} compact variant="soft" loading={supportBusy === `case-reply:${c.id}`} disabled={!supportConfirmed || !!supportRetry || !!supportBusy} onPress={() => void replySupportCase(c)} accessibilityLabel={t(lang, 'support.replyLabel', { id: short(c.id) })} />
                    </View>
                  ) : (
                    <Text style={{ color: colors.textMuted, fontSize: 11 }}>This case is {c.status.toLowerCase()}.</Text>
                  )}
                </View>
              );
            })}
            {visibleStoreCases.length > 12 ? (
              <Text style={{ color: colors.textMuted, fontSize: 10 }}>{t(lang, 'support.recentCases')}</Text>
            ) : null}
          </>
        )}
        <View style={{ gap: space.xs, marginTop: space.md, paddingTop: space.md, borderTopWidth: 1, borderTopColor: colors.border }}>
          <Text style={{ color: colors.text, fontSize: 14, fontWeight: '700' }}>{t(lang, 'support.newCase')}</Text>
          <Text style={{ color: colors.textMuted, fontSize: 12 }}>{t(lang, 'support.topicTitle')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
            {PARTNER_SUPPORT_TOPICS.map((topic) => (
              <Btn
                key={topic.id}
                title={lang === 'hi' ? topic.labelHi : topic.label}
                compact
                variant={(ownerForm['case-topic'] ?? 'orders') === topic.id ? 'primary' : 'soft'}
                onPress={() => setOwnerForm((form) => ({ ...form, 'case-topic': topic.id }))}
                accessibilityState={{ selected: (ownerForm['case-topic'] ?? 'orders') === topic.id }}
                accessibilityLabel={lang === 'hi' ? topic.labelHi : topic.label}
              />
            ))}
          </View>
          <Text style={{ color: colors.textMuted, fontSize: 11 }}>
            {lang === 'hi' ? selectedSupportTopic.guidanceHi : selectedSupportTopic.guidance}
          </Text>
          <Text style={{ color: colors.textSecondary, fontSize: 12 }}>{t(lang, 'support.subject')}</Text>
          <TextInput
            style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
            value={ownerForm['case-subject'] ?? ''}
            onChangeText={(v) => setOwnerForm((f) => ({ ...f, 'case-subject': v }))}
            placeholder={t(lang, 'support.subjectPlaceholder')}
            placeholderTextColor={colors.textMuted}
            maxLength={100}
            accessibilityLabel={t(lang, 'support.subject')}
          />
          <Text style={{ color: colors.textSecondary, fontSize: 12 }}>{t(lang, 'support.message')}</Text>
          <TextInput
            style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md, minHeight: 92, textAlignVertical: 'top' }]}
            value={ownerForm['case-body'] ?? ''}
            onChangeText={(v) => setOwnerForm((f) => ({ ...f, 'case-body': v }))}
            placeholder={t(lang, 'support.messagePlaceholder')}
            multiline
            maxLength={1800}
            placeholderTextColor={colors.textMuted}
            accessibilityLabel={t(lang, 'support.message')}
          />
          <Text style={{ color: colors.statusWarning, fontSize: 11 }}>{t(lang, 'support.privacy')}</Text>
          <Btn title={t(lang, 'support.newCase')} compact variant="primary" loading={supportBusy === 'case-open'} disabled={!supportConfirmed || !!supportRetry || !!supportBusy} onPress={() => void openSupportCase()} accessibilityLabel={t(lang, 'support.newCase')} />
        </View>
      </Card>
        </>
      ) : null}
      <SectionTitle>Connection</SectionTitle>
      <Card>
        <View style={styles.rowBetween}>
          <Text style={{ color: colors.textSecondary }}>Live updates</Text>
          <LiveDot live={live} />
        </View>
        <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 4 }}>{API_BASE}</Text>
        <View style={{ marginTop: space.sm, flexDirection: 'row', gap: space.xs }}>
          <Btn title="Refresh" compact variant="soft" onPress={onRefresh} style={{ flex: 1 }} />
          <Btn title={dark ? 'Light' : 'Dark'} compact variant="ghost" onPress={() => onToggleTheme(!dark)} style={{ flex: 1 }} />
        </View>
      </Card>
      <SectionTitle>Alerts</SectionTitle>
      <Card>
        <View style={styles.rowBetween}>
          <Text style={{ color: colors.textSecondary }}>New-order sound</Text>
          <Btn
            title={muted ? 'Muted' : 'On'}
            compact
            variant={muted ? 'ghost' : 'soft'}
            onPress={toggleMute}
            accessibilityLabel="Toggle new-order sound"
          />
        </View>
        <View style={[styles.rowBetween, { marginTop: space.xs }]}>
          <Text style={{ color: colors.textSecondary }}>Push notifications</Text>
          <Pill
            label={PUSH_LABEL[pushSetup]}
            tone={pushSetup === 'registered' ? 'success' : pushSetup === 'denied' || pushSetup === 'error' ? 'warning' : 'neutral'}
          />
        </View>
        <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 4 }}>
          Sound loops in the foreground while an order waits. Push needs OS permission; without it the
          board still syncs on resume or reconnect.
        </Text>
      </Card>
      <SectionTitle>Session</SectionTitle>
      <Card>
        <Text style={{ color: colors.textSecondary, fontWeight: '600' }}>Token</Text>
        <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 4 }}>
          Stored on device only. Never shown after sign-in.
        </Text>
        <View style={{ marginTop: space.sm }}>
          <Btn title="Sign out" variant="danger" onPress={() => void signOut()} accessibilityHint="Clears the local token and returns to sign-in" />
        </View>
      </Card>
      <SectionTitle>Help</SectionTitle>
      <Card>
        <Text style={{ color: colors.text, fontWeight: '600' }}>Order flow</Text>
        <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
          Accept → Start preparing → Mark ready. Rider handles delivery. Decline cancels the order.
        </Text>
        <Text style={{ color: colors.text, fontWeight: '600', marginTop: space.sm }}>Pause</Text>
        <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
          Pausing stops new orders. Live orders stay on the board.
        </Text>
      </Card>
    </ScrollView>
  );

  /** Foreign role: the board would show this token's own orders with buttons that 403. */
  const renderRoleNotice = () => (
    <ScrollView
      style={{ flex: 1 }}
      refreshControl={refreshControl}
      contentContainerStyle={{ padding: space.md, gap: space.md }}
    >
      <SectionTitle>Restaurant staff only</SectionTitle>
      <Card>
        <Text style={{ color: colors.text, fontWeight: '600' }}>
          Signed in as {role || 'unknown'}
        </Text>
        <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
          This app serves kitchen, partner, manager, and admin tokens. Sign out from More to switch
          accounts.
        </Text>
      </Card>
    </ScrollView>
  );

  const content = () => {
    if (tab !== 'more' && !isRestaurantRole) return renderRoleNotice();
    switch (tab) {
      case 'home':
        return renderHome();
      case 'orders':
        return renderOrders();
      case 'menu':
        return isOwnerRole ? renderMenu() : renderHome();
      case 'more':
        return renderMore();
      case 'ratings':
        return renderRatings();
    }
  };

  const badges: Partial<Record<Tab, number>> = {
    home: buckets.NEW || 0,
    orders: buckets.NEW || 0,
  };

  // Stale only when data is genuinely old — independent of socket state, so a
  // closed socket with a recent successful refresh does not cry "stale".
  const stale = lastLoadedAt > 0 && now - lastLoadedAt > 120_000;
  const syncBanner = syncIssue || stale || boardReadState !== 'confirmed' ? (
    <Press
      onPress={onRefresh}
      accessibilityLabel={`${t(lang, 'offline.title')}. ${t(lang, 'offline.retry')}`}
      accessibilityHint="Reloads the order board"
      style={{ marginHorizontal: space.md, marginTop: space.xs }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          backgroundColor: colors.statusWarningSurface,
          borderWidth: 1,
          borderColor: colors.statusWarning,
          borderRadius: radius.sm,
          padding: 8,
        }}
      >
        <Feather name="wifi-off" size={15} color={colors.statusWarning} />
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.statusWarning, fontWeight: '700', fontSize: 12 }}>
            {t(lang, 'offline.title')}
          </Text>
          <Text style={{ color: colors.textSecondary, fontSize: 11 }} numberOfLines={2}>
            {(boardReadState !== 'confirmed' ? t(lang, 'orders.syncUnknownSub') : syncIssue) || (lastLoadedAt ? t(lang, 'offline.updated', { time: relativeTimeText(lang, new Date(lastLoadedAt).toISOString()) }) : t(lang, 'offline.stale'))}
          </Text>
        </View>
        <Text style={{ color: colors.statusWarning, fontWeight: '700', fontSize: 12 }}>
          {t(lang, 'offline.retry')}
        </Text>
      </View>
    </Press>
  ) : null;

  return (
    <View style={[styles.flex, { backgroundColor: colors.bg }, safePad]}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.md, paddingTop: space.sm }}>
        {myStores.length > 1 ? (
          <View style={{ flex: 1, marginRight: space.xs }}>
            <Press
              onPress={() => setOutletPicker(true)}
              accessibilityLabel={`${outletScopeTitle(scoped.length)} switch outlet`}
              accessibilityHint="Opens the outlet list"
            >
              <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700' }} numberOfLines={1}>
                {outletScopeTitle(scoped.length)} ▾
              </Text>
            </Press>
            <View style={{ flexDirection: 'row', marginTop: 4 }}>
              <Pill
                label={outletScopeStatus(myStores, scoped) || `${openOutlets}/${myStores.length} online`}
                tone={openOutlets === myStores.length ? 'success' : 'warning'}
              />
            </View>
          </View>
        ) : (
          <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700' }}>Faltu Partner</Text>
        )}
        <View style={{ alignItems: 'flex-end', gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Press
              onPress={() => void openNotifications()}
              accessibilityLabel={
                unreadCount > 0
                  ? `${t(lang, 'notif.title')}, ${t(lang, 'notif.unread', { n: unreadCount })}`
                  : t(lang, 'notif.title')
              }
              accessibilityHint="Opens the notification inbox"
              style={{ padding: 4 }}
            >
              <View>
                <Feather name="bell" size={18} color={colors.textSecondary} />
                {unreadCount > 0 ? (
                  <View style={[styles.badge, { backgroundColor: colors.danger, borderColor: colors.surface }]}>
                    <Text style={[styles.badgeText, { color: colors.textOnError }]}>
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </Text>
                  </View>
                ) : null}
              </View>
            </Press>
            <LiveDot live={live} />
          </View>
          <Btn title="Refresh" variant="ghost" compact loading={loading && !refreshing} onPress={onRefresh} accessibilityHint="Reloads the console" />
        </View>
      </View>

      {syncBanner}

      <View style={styles.flex}>{content()}</View>

      <View style={[styles.tabBar, { backgroundColor: colors.surface, borderTopColor: colors.border }]} accessibilityRole="tablist">
        {TABS.filter((tabDef) => tabDef.key !== 'menu' || isOwnerRole).map((tabDef) => {
          const active = tab === tabDef.key;
          const badge = badges[tabDef.key];
          const showBadge = !active && badge ? badge : 0;
          const label = t(lang, tabDef.labelKey);
          return (
            <View key={tabDef.key} style={styles.tab}>
              <Press
                onPress={() => {
                  setSearch('');
                  setTab(tabDef.key);
                }}
                accessibilityRole="tab"
                accessibilityLabel={showBadge ? `${label}, ${showBadge} new` : label}
                accessibilityState={{ selected: active }}
                style={{ alignItems: 'center', gap: 2, alignSelf: 'stretch', flex: 1 }}
              >
                <View>
                  <Feather name={tabDef.icon} size={20} color={active ? colors.accent : colors.textMuted} />
                  {showBadge ? (
                    <View style={[styles.badge, { backgroundColor: colors.danger, borderColor: colors.surface }]}>
                      <Text style={[styles.badgeText, { color: colors.textOnError }]}>{showBadge > 99 ? '99+' : showBadge}</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={{ fontSize: 11, fontWeight: '600', color: active ? colors.accent : colors.textMuted }}>{label}</Text>
              </Press>
            </View>
          );
        })}
      </View>

      <Modal
        visible={outletPicker}
        transparent
        animationType="fade"
        onRequestClose={() => setOutletPicker(false)}
      >
        <View style={[styles.modalBackdrop, { backgroundColor: colors.overlay, padding: space.lg }]}>
          <Card>
            <SectionTitle>Choose outlets</SectionTitle>
            <Text style={{ color: colors.textMuted, fontSize: 12, marginBottom: space.xs }}>
              {outletScopeTitle(scoped.length)} · tap an outlet to include or exclude it from the board.
            </Text>
            {myStores.map((o) => {
              const current = o.id === storeId;
              const picked = scoped.includes(o.id);
              return (
                <View key={o.id} style={styles.detailRow}>
                  <Press
                    onPress={() => {
                      if (loadGeneration !== authGenerationRef.current) return;
                      const currentScope = scopedOutletIds(myStores, outletSelectionRef.current);
                      const next = currentScope.includes(o.id)
                        ? currentScope.filter((id) => id !== o.id)
                        : [...currentScope, o.id];
                      const all = next.length === myStores.length;
                      boardVersionRef.current += 1;
                      setLastLoadedAt(0);
                      retireMenu();
                      retireStoreControls();
                      reportFlight.current = null;
                      setReportRangeLoading(false);
                      outletSelectionRef.current = all ? [] : next;
                      setOutletSelection(outletSelectionRef.current);
                      publishBoardRows([]);
                      publishBoardState('unknown');
                      setAcceptFor('');
                      setRejectFor(null);
                      setRejectPicker(false);
                      setBusiness(null);
                      setRealCounts(null);
                      setRiderInfo({});
                      expandedRef.current = null;
                      setExpanded(null);
                      clearTimeline();
                      setHandoverCode({});
                      handoverDetailVersion.current += 1;
                      handoverFlight.current = null;
                      setLoading(true);
                      void load();
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: picked }}
                    accessibilityLabel={`${o.name}, ${picked ? 'on the board' : 'off the board'}`}
                    style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}
                  >
                    <Feather name={picked ? 'check-square' : 'square'} size={16} color={picked ? colors.accent : colors.textMuted} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: colors.text }} numberOfLines={1}>
                        {o.name}
                      </Text>
                      <Text style={{ color: colors.textMuted, fontSize: 11 }} numberOfLines={1}>
                        {outletAddressLine(o) || '—'} · {outletApprovalLabel(o.approvedAt)}
                      </Text>
                    </View>
                  </Press>
                  <View style={{ marginRight: 6 }}>
                    <Pill
                      label={storeStatusLabel(o.intakeMode, o.isOpen)}
                      tone={storeStatusLabel(o.intakeMode, o.isOpen) === 'Open' ? 'success' : 'warning'}
                    />
                  </View>
                  {current ? (
                    <Pill label="Current" tone="info" />
                  ) : (
                    <Btn
                      title="Switch"
                      compact
                      variant="soft"
                      loading={busy === `switch:${o.id}`}
                      onPress={() => {
                        setOutletPicker(false);
                        void switchOutlet(o.id);
                      }}
                      accessibilityLabel={`Switch to ${o.name}`}
                    />
                  )}
                </View>
              );
            })}
            <View style={{ marginTop: space.sm }}>
              <Btn title="Close" variant="ghost" onPress={() => setOutletPicker(false)} />
            </View>
          </Card>
        </View>
      </Modal>

      <Modal
        visible={notifOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setNotifOpen(false)}
      >
        <View style={[styles.modalBackdrop, { backgroundColor: colors.overlay, padding: space.lg }]}>
          <Card>
            <View style={styles.rowBetween}>
              <SectionTitle>{t(lang, 'notif.title')}</SectionTitle>
              {unreadCount > 0 ? (
                <Btn
                  title={t(lang, 'notif.markAll')}
                  variant="ghost"
                  compact
                  loading={notifBusy}
                  onPress={() => void markAllNotificationsRead()}
                />
              ) : null}
            </View>
            {notifBusy ? (
              <Empty icon="bell" title={t(lang, 'common.loading')} />
            ) : notifError ? (
              <View style={{ gap: space.sm }}>
                <Empty icon="wifi-off" title={t(lang, 'notif.failed')} sub={notifError} />
                <Btn title={t(lang, 'common.retry')} variant="soft" onPress={() => void openNotifications()} />
              </View>
            ) : notifications.length === 0 ? (
              <Empty icon="bell" title={t(lang, 'notif.empty')} />
            ) : (
              <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 2 }}>
                {notifications.map((n) => (
                  <Press
                    key={n.id}
                    onPress={() => void readNotification(n)}
                    accessibilityRole="button"
                    accessibilityLabel={`${n.read ? '' : `${t(lang, 'notif.unread', { n: 1 })}, `}${n.title}`}
                    style={{ paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <View
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: 4,
                          backgroundColor: n.read ? colors.border : colors.accent,
                        }}
                      />
                      <Text
                        style={{ flex: 1, color: colors.text, fontSize: 13, fontWeight: n.read ? '500' : '700' }}
                        numberOfLines={2}
                      >
                        {n.title}
                      </Text>
                      <Text style={{ color: colors.textMuted, fontSize: 11 }}>{relativeTimeText(lang, n.createdAt)}</Text>
                    </View>
                    <Text style={{ color: colors.textSecondary, fontSize: 12, marginTop: 2 }} numberOfLines={3}>
                      {n.body}
                    </Text>
                  </Press>
                ))}
              </ScrollView>
            )}
            <View style={{ marginTop: space.sm }}>
              <Btn title={t(lang, 'common.close')} variant="ghost" onPress={() => setNotifOpen(false)} />
            </View>
          </Card>
        </View>
      </Modal>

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
  badgeText: { color: '#fff', fontSize: 9, fontWeight: '700' },
  newTray: {
    position: 'absolute',
    left: 24,
    right: 24,
    bottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 9999,
    borderWidth: 1,
  },
  modalBackdrop: { flex: 1, justifyContent: 'center' },
});

// bump: force js bundle rebuild (env read from .env file at bundle time)

// bump2: rebuild bundle after root .env EXPO_PUBLIC_URL change

// bump3: usb-reverse build (localhost via adb reverse)
