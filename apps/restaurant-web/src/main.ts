import {
  createApiClient,
  ApiError,
  type Addon,
  type AdCampaign,
  type AuthUser,
  type CategoryConfig,
  type Notification,
  type Order,
  type Store,
  type StoreOrderRating,
  type StoreProduct,
  type StoreReport,
  type MetricsResult,
  type PayoutSettlement,
  type SupportCase,
} from '@faltu/api-client';
import { clearLegacyAuthStorage, restoreBrowserSession } from '@faltu/utils/login-otp';
import '@faltu/web-tokens/tokens.css';
import '@faltu/web-tokens/components.css';
import './style.css';
import {
  darkModeDefault,
  escapeHtml,
  short,
  bindEvent,
} from '@faltu/utils/ui';
import {
  classifyDelay,
  delayLabel,
  elapsedSeconds,
  formatElapsed,
  prepStartFor,
  sortForKitchen,
} from '@faltu/utils/kds';
import { paisa } from '@faltu/utils/ui';
import { connectOpsSocket } from '@faltu/utils/ws';
import { primaryCta, orderWaitCopy, payoutRecordLabel, settlementRecordLabel, storeStatusLabel, intakeAction, bucketOf, ticketLines, billRows, customerOrderCounts, customerOrdinal, outletOnlineSummary, funnelPct, barScaleMax } from './labels.js';
import { awaitingIds, freshIds, shouldChime } from './alerts.js';
import { comparisonPercent, boundedBarPercent, reportViewKey, statementOrderCount } from './earnings-view.js';
import { isStaleOrderVersion } from './order-errors.js';
import { buildOrdersScopeKey, snapshotForScope, riderDetailKey, completeRiderDetail } from './order-sync.js';
import type { RiderDetail } from './order-sync.js';
import { createRefreshQueue } from './refresh-queue.js';
import { ticketPrintHtml } from './ticket-print.js';
import { resolvePartnerNavigationItems } from './partner-navigation.js';
import {
  PARTNER_SUPPORT_TOPICS,
  formatPartnerSupportMessage,
  formatPartnerSupportSubject,
  getPartnerSupportTopic,
  type PartnerSupportTopicId,
} from '@faltu/utils/partner-support';
import {
  endPartnerSession,
  refreshPartnerSession,
  registerPartner,
  requestPartnerOtp,
  verifyPartnerOtp,
  type OtpPolicy,
} from './login.js';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';
const WS_URL = (import.meta.env.VITE_WS_URL as string | undefined) ?? 'ws://localhost:3001';
const root = document.querySelector('#app');
if (!root) throw new Error('#app missing');
// Faltu restaurant console uses the shared brand tokens in web-tokens.
document.documentElement.classList.add('partner-console');

const BUCKET_LABELS: Record<string, string> = {
  NEW: 'New',
  ACCEPTED: 'Accepted',
  PREPARING: 'Preparing',
  READY: 'Ready',
  HANDED_OFF: 'Handed off',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  UNKNOWN: 'Unknown status — refresh required',
};

const ALERTS_KEY = 'faltu_restaurant_alerts';
/** Repeat the chime this often while a paid order still waits for acceptance. */
const CHIME_REPEAT_MS = 20_000;

let token = '';
clearLegacyAuthStorage();
/** Refresh token: in memory only (an OTP session does not touch localStorage). */
let refreshToken = '';
/** Sign-in card state: phone -> OTP -> (register) -> session. */
let authStage: 'phone' | 'otp' | 'register' = 'phone';
let authPhone = '';
let authCode = '';
let authPolicy: OtpPolicy | null = null;
let authBusy = false;
let authError = '';
let authName = '';
let authRestaurant = '';
let authLocation = '';
let authCuisine = '';
let me: AuthUser | null = null;
let store: Store | null = null;
let orders: Order[] = [];
let ordersScopeKey: string | null = null;
let ordersRefreshSequence = 0;
let ordersSyncError = '';
const backgroundRefresh = createRefreshQueue(async () => { if (token) await refresh(); }, () => {});
let socketEpoch = 0;
const riderLines = new Map<string, RiderDetail>();

/** Invalidate in-flight refreshes before an account, token or outlet switch. */
function invalidateOrdersRefresh(): void {
  ordersRefreshSequence += 1;
  backgroundRefresh.clear();
  riderLines.clear();
  business = null;
  storeReport = null;
  storeMetrics = null;
  ownerReportKey = '';
  settlements = [];
  settlementsPayeeId = '';
  settlementsLoadError = '';
  orders = [];
  ordersScopeKey = null;
  ordersSyncError = '';
}
let outletSyncError = '';
let notifications: Notification[] = [];
let tokenDraft = token;
/** KPT drafts by order id — a live-board re-render must not discard typing. */
const prepDrafts = new Map<string, string>();
let loading = false;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let wsLive = false;
let opsSocket: { close(): void } | null = null;
/** Order ids last seen awaiting acceptance — drives the new-order chime. */
let seenNew: Set<string> | null = null;
/** Kitchen tickets the steward has expanded on the board. */
let expandedIds = new Set<string>();
/** IOOS picker (P5): the order whose dish list is open + the dishes ticked. */
let ioosPick: { id: string; selected: Set<string> } | null = null;
/** Persisted alert mute (P2). */
let muted = (() => { try { return localStorage.getItem(ALERTS_KEY) === 'off'; } catch { return false; } })();
let lastChimeAt = 0;
let timerId: ReturnType<typeof setInterval> | null = null;
let audioCtx: AudioContext | null = null;

// Zomato dish detail (Phase 3): photos, nutrition, GST, spice, add-ons.
let menuProducts: StoreProduct[] = [];
/** User + role + outlet that own the cached catalog. */
let menuProductsScopeKey = '';
let menuRequestId = 0;
/** A failed read is separate from a confirmed empty menu. */
let menuLoadError = '';
let menuSearch = '';
/** Category configs (listed/timings) for the timings editor — empty on 403. */
let categoryConfigs: CategoryConfig[] = [];
/** Product id whose detail editor is open ('' = none). */
let menuEditId = '';
/** Addons fetched per product while its editor is open. */
const menuAddons = new Map<string, Addon[]>();
/** P2 feedback: aggregate + items, search/star filters applied client-side. */
let feedbackRating: { average: number; count: number } | null = null;
let feedback: StoreOrderRating[] = [];
let settlements: PayoutSettlement[] = [];
let settlementsPayeeId = '';
let settlementsLoadError = '';
let supportCases: SupportCase[] = [];
let supportCasesLoadError = '';
let supportCasesScopeKey = '';
let supportReplyDrafts = new Map<string, string>();
let supportNewSubject = '';
let supportNewMessage = '';
let supportNewTopic: PartnerSupportTopicId = 'orders';
let supportCaseFilter: 'all' | 'open' | 'resolved' | 'closed' = 'all';
let supportCaseSearch = '';
let feedbackLoadError = '';
let feedbackActionError = '';
let feedbackQuery = '';
/** 0 = all stars; 1–5 filters. */
let feedbackStars = 0;
const feedbackReplyDrafts = new Map<string, string>();
/** buyerId → order count over the store's recent orders (customer ordinal chip). */
let customerCounts = new Map<string, number>();
/** Zomato multi-outlet header (shot-1): partner-owned outlets for in-place switching. */
let myStores: {
  id: string;
  name?: string | null;
  isOpen?: boolean;
  intakeMode?: string;
  approvedAt?: string | null;
  location?: string | null;
}[] = [];
/** Swiggy "All Outlets" business card: one report for the selected scope. */
let business: { outlets: { id: string; name: string }[]; windowDays: number; today: { salesPaisa: number; orders: number; cancelled: number }; window: { salesPaisa: number; orders: number; cancelled: number } } | null = null;
/** Swiggy's Business card segmented control (Sales | Feedback | Customers). */
let businessTab: 'sales' | 'feedback' | 'customers' = 'sales';
/** Board scope: the outlets whose orders the board shows (empty = all). */
let outletScope: string[] = [];
/** Zomato Grow (shot-5): this store's ad campaigns. */
let adCampaigns: AdCampaign[] = [];
/** Zomato feedback drill (shot-6): per-dish avg stars over rated orders. */
let dishRatings: { productId: string; name: string | null; avg: number; orders: number }[] = [];
/** Swiggy's ratings screen range (This week / Last week / This month). */
let ratingRange: 'week' | 'lastweek' | 'month' = 'week';
/** Owner's Hub range shortcut (Today/7/30 days). */
let reportDays: number = 7;
/** Owner's Hub active tab (UI). */
let hubTab: 'overview' | 'sales' | 'funnel' | 'dishes' = 'overview';
/** Store report from /stores/:id/report?days=N. */
let storeReport: StoreReport | null = null;
/** Business metrics from /stores/:id/metrics (Owner's Hub v2). */
let storeMetrics: MetricsResult | null = null;
let ownerReportKey = '';
function currentOwnerReportKey(): string {
  return reportViewKey(String(me?.sub ?? ''), String(me?.role ?? ''), String(me?.storeId ?? ''), reportDays);
}
/** Grow form drafts (survive re-render). */
let adPid = '';
let adBid = '';
/** Zomato Spark: partner assistant state (question draft + latest answer). */
let sparkQ = '';
let sparkBusy = false;
let sparkAnswer = '';
let sparkError = '';
/** Per-dish editor drafts keyed `${pid}:${field}` — a re-render must not discard typing. */
const menuDrafts = new Map<string, string>();
/** Fields shown on every open dish editor, in order. */
const MENU_DRAFT_FIELDS = [
  ['photo', 'Photo URL', 'https://…/dish.jpg'],
  ['kcal', 'Calories (kcal)', '420'],
  ['protein', 'Protein (g)', '12'],
  ['carbs', 'Carbs (g)', '40'],
  ['fat', 'Fat (g)', '15'],
  ['gst', 'GST % (blank = none)', '5'],
  ['serving', 'Serving info', 'serves 2'],
] as const;
const SPICE_LEVELS = ['mild', 'medium', 'hot', 'extra-hot'] as const;
const MEAT_TYPES = ['chicken', 'mutton', 'fish', 'prawn', 'paneer', 'egg', 'other'] as const;

/** 401 on a bearer request: refresh the session, else wipe it back to the login card. */
async function sessionExpired(): Promise<void> {
  // The refresh token lives in memory only — a closed tab ends the session.
  if (refreshToken) {
    try {
      const next = await refreshPartnerSession(API_BASE, refreshToken);
      token = next.token;
      refreshToken = next.refreshToken;
      return;
    } catch {
      /* refresh failed — fall through to a full sign-out */
    }
  }
  invalidateOrdersRefresh();
  menuRequestId += 1;
  menuProducts = [];
  menuProductsScopeKey = '';
  menuLoadError = '';
  menuAddons.clear();
  closeMenuEditor();
  token = '';
  refreshToken = '';
  tokenDraft = '';
  me = null;
  store = null;
  orders = [];
  notifications = [];
  loading = false;
  clearLegacyAuthStorage();
  render();
  setStatus('Session expired — sign in again');
}

function client() {
  return createApiClient({ baseUrl: API_BASE, getSupportActor: () => me?.sub ?? null, getToken: () => null, onUnauthorized: sessionExpired });
}

/** Auto-dismissing toast; #status lives outside the re-rendered subtree. */
function setStatus(msg: string) {
  const el = document.getElementById('status');
  if (el) {
    el.textContent = msg;
    el.classList.toggle('toast', !!msg);
  }
  if (toastTimer) clearTimeout(toastTimer);
  if (msg) {
    toastTimer = setTimeout(() => { toastTimer = null; setStatus(''); }, 4500);
  }
}

function friendlyError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (isStaleOrderVersion(e)) return 'Order updated elsewhere — refreshing. Review its current status before retrying.';
  if (/403|forbidden/i.test(msg)) return `Not permitted for the ${String(me?.role ?? 'signed-in')} role`;
  if (/401|unauthor/i.test(msg)) return 'Session expired — sign in again';
  return msg;
}

function actionFailed(e: unknown): void {
  loading = false;
  render();
  setStatus(friendlyError(e));
}

/**
 * Print one kitchen ticket through the OS print dialog (P3). No printer SDK:
 * the browser/OS owns device discovery and paper size. Pop-up blocked → the
 * user gets a nudge instead of silence.
 */
function printTicket(o: Order): void {
  const w = window.open('', '_blank', 'width=420,height=640');
  if (!w) {
    setStatus('Pop-ups are blocked — allow pop-ups to print');
    return;
  }
  w.document.write(ticketPrintHtml(o, { storeName: store?.name }));
  w.document.close();
  w.focus();
  w.print();
}

/** Tick server-anchored clocks in place — never re-render the board. */
function tickTimers(): void {
  const now = Date.now();
  const byId = new Map(orders.map((o) => [String(o.id), o]));
  const paint = (el: HTMLElement, startIso: string | null | undefined) => {
    const sec = elapsedSeconds(startIso, now);
    const band = classifyDelay(sec == null ? 0 : Math.floor(sec / 60));
    const label = delayLabel(band);
    el.textContent = `${label ? `${label} ` : ''}${formatElapsed(sec) || '—'}`;
    el.classList.toggle('status-warning', band !== 'NORMAL');
  };
  document.querySelectorAll<HTMLElement>('[data-timer-prep]').forEach((el) => {
    const o = byId.get(el.dataset['timerPrep'] ?? '');
    if (o) paint(el, prepStartFor(o));
  });
  // Waiting-to-accept age: the accept lane needs the same delay bands as prep.
  document.querySelectorAll<HTMLElement>('[data-timer-new]').forEach((el) => {
    const o = byId.get(el.dataset['timerNew'] ?? '');
    if (o) paint(el, o.createdAt);
  });
}

function startTimer() {
  if (timerId) return;
  timerId = setInterval(tickTimers, 1000);
}

function stopTimer() {
  if (!timerId) return;
  clearInterval(timerId);
  timerId = null;
}

/** Short chime when an order arrives awaiting acceptance. */
function playAlert() {
  try {
    if (!audioCtx) audioCtx = new AudioContext();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.frequency.value = 880;
    gain.gain.value = 0.15;
    osc.start();
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.3);
    osc.stop(audioCtx.currentTime + 0.3);
  } catch { /* audio not available */ }
}

/**
 * Chime once per newly-arrived order. The first pass after login seeds
 * silently so an existing queue does not fire a burst.
 */
function announceNewOrders(): void {
  const { fresh, next } = freshIds(seenNew, awaitingIds(orders));
  if (fresh.length > 0 && !muted) {
    playAlert();
    lastChimeAt = Date.now();
  }
  seenNew = next;
}

/** Repeat the chime while a paid order still waits — stops once accepted. */
function chimeTick(): void {
  if (!shouldChime({
    hasAwaiting: awaitingIds(orders).length > 0,
    muted,
    lastChimeAt,
    now: Date.now(),
    repeatMs: CHIME_REPEAT_MS,
  })) return;
  playAlert();
  lastChimeAt = Date.now();
}

async function refresh() {
  const refreshSequence = ++ordersRefreshSequence;
  riderLines.clear();
  const api = client();
  const refreshedMe = await api.me();
  if (refreshSequence !== ordersRefreshSequence) return;
  me = refreshedMe;
  if (ownerReportKey !== currentOwnerReportKey()) {
    storeReport = null;
    storeMetrics = null;
    ownerReportKey = '';
    business = null;
  }
  if (String(me?.role ?? '') !== 'partner' || settlementsPayeeId !== String(me?.sub ?? '')) {
    settlements = [];
    settlementsPayeeId = '';
    settlementsLoadError = '';
  }
  // Wrong-role token: a buyer's own orders must not render as a board, and its
  // 90 pending rows must not drive the chime. The notice stands in for the board.
  if (!CONSOLE_ROLES.has(String(me?.role ?? ''))) {
    orders = [];
    ordersScopeKey = null;
    ordersSyncError = '';
    notifications = [];
    supportCases = [];
    supportCasesLoadError = '';
    supportCasesScopeKey = '';
    supportCaseFilter = 'all';
    supportCaseSearch = '';
    supportNewTopic = 'orders';
    supportNewSubject = '';
    supportNewMessage = '';
    supportReplyDrafts.clear();
    store = null;
    render();
    return;
  }
  const sid = String(me?.storeId ?? '');
  // Outlets first: the board scope decides which stores' orders we pull
  // (Swiggy "All Outlets"). Store staff still see only their own store.
  if (String(me?.role ?? '') === 'partner' || String(me?.role ?? '') === 'admin') {
    try {
      const refreshedStores = (await api.listMyStores()).stores ?? [];
      if (refreshSequence !== ordersRefreshSequence) return;
      myStores = refreshedStores;
      outletSyncError = '';
    } catch {
      if (refreshSequence !== ordersRefreshSequence) return;
      // Outlet membership determines which partner orders may be queried.
      // Do not turn an access/sync failure into an empty scope and continue.
      // The current outlet authorization scope cannot be verified. Do not keep
      // rendering a previously loaded order board while membership is unknown.
      orders = [];
      ordersScopeKey = null;
      ordersSyncError = '';
      outletSyncError = myStores.length
        ? "Couldn't refresh outlet access. The order board was not refreshed; retry before acting."
        : "Couldn't load outlet access. The order board is paused until outlets can be verified.";
      render();
      return;
    }
  } else {
    myStores = [];
    outletSyncError = '';
  }
  const scope = myStores.length
    ? outletScope.length
      ? outletScope.filter((id) => myStores.some((s) => s.id === id))
      : myStores.map((s) => s.id)
    : [];
  // A partner with no verified outlet scope must never fall through to an
  // unscoped listOrders() request. This also handles an empty/stale selection.
  if (String(me?.role ?? '') === 'partner' && scope.length === 0) {
    orders = [];
    ordersScopeKey = null;
    ordersSyncError = '';
    outletSyncError = myStores.length
      ? 'No selected outlets could be verified. Choose an available outlet and retry.'
      : 'No authorized outlets are available for this partner account. Contact support if this is unexpected.';
    render();
    return;
  }
  const boardScope = String(me?.role ?? '') === 'partner' ? scope : undefined;
  const requestedOrdersScopeKey = buildOrdersScopeKey({
    userId: String(me?.sub ?? ''),
    role: String(me?.role ?? ''),
    storeId: sid,
    storeIds: boardScope,
  });
  const cachedSnapshot = snapshotForScope(
    ordersScopeKey ? { scopeKey: ordersScopeKey, orders } : null,
    requestedOrdersScopeKey,
  );
  if (!cachedSnapshot) {
    // Outlet, account or role scope changed. Cached rows from the prior scope
    // must disappear before this scope's request is attempted.
    orders = [];
    ordersScopeKey = null;
  }
  let fetchedOrders: Order[];
  try {
    fetchedOrders = await api.listOrders(boardScope ? { storeIds: boardScope } : undefined);
    if (refreshSequence !== ordersRefreshSequence) return;
    ordersSyncError = '';
  } catch {
    if (refreshSequence !== ordersRefreshSequence) return;
    // Never convert a failed request into an empty-looking kitchen board.
    // Preserve the last server-confirmed snapshot and require an explicit retry.
    ordersSyncError = orders.length
      ? "Couldn't refresh orders. Showing the last loaded orders; refresh before acting."
      : "Couldn't load orders. Check the connection and retry.";
    render();
    return;
  }
  if (boardScope) {
    const requestedDays = reportDays;
    const nextBusiness = await api.getBusinessReport({ days: requestedDays, storeIds: boardScope }).catch(() => null);
    if (refreshSequence !== ordersRefreshSequence || requestedDays !== reportDays) return;
    business = nextBusiness?.windowDays === requestedDays &&
      nextBusiness.outlets.every((o) => boardScope.includes(o.id)) ? nextBusiness : null;
  } else {
    business = null;
  }
  // Ordinal counts: real per-buyer history beats the loaded-window guess.
  // A failed fetch (kitchen 403, offline) keeps the window fallback — never blank.
  const buyerIds = [...new Set(fetchedOrders.map((o) => String(o.buyerId ?? '')).filter(Boolean))];
  const realCounts = buyerIds.length
    ? await api.customerOrderCounts(sid, buyerIds).catch(() => null)
    : null;
  if (refreshSequence !== ordersRefreshSequence) return;
  customerCounts = realCounts
    ? new Map(Object.entries(realCounts).map(([k, v]) => [k, Number(v)]))
    : customerOrderCounts(fetchedOrders);
  // The restaurant board only drives orders the kitchen role can still act on.
  // The restaurant board shows every live lane (New/Preparing/Ready/Out for delivery).
  orders = fetchedOrders.filter((o) => {
    const b = bucketOf(String(o.status));
    return b === 'NEW' || b === 'ACCEPTED' || b === 'PREPARING' || b === 'READY' || b === 'HANDED_OFF' || b === 'UNKNOWN';
  });
  ordersScopeKey = requestedOrdersScopeKey;
  for (const id of [...prepDrafts.keys()]) {
    if (!orders.some((o) => String(o.id) === id)) prepDrafts.delete(id);
  }
  // A fresh board snapshot invalidates rider detail, including reassignment
  // within the same order status. Expanded visible tickets can reload it.
  riderLines.clear();
  const nextStore = await api.getStore(sid).catch(() => null);
  if (refreshSequence !== ordersRefreshSequence) return;
  store = nextStore;
  const nextCategories = await api.getStoreCategories(sid).catch(() => []);
  if (refreshSequence !== ordersRefreshSequence) return;
  categoryConfigs = nextCategories;
  const nextNotifications = await api.listNotifications({ limit: 50 }).catch(() => []);
  if (refreshSequence !== ordersRefreshSequence) return;
  notifications = nextNotifications;
  // Outlets + Grow reads are partner/admin features; a kitchen/manager 403 is a
  // denial — miss the section, don't render an empty one.
  if (String(me?.role ?? '') === 'partner' || String(me?.role ?? '') === 'admin') {
    if (sid) {
      const nextCampaigns = await api.listAdCampaigns(sid).catch(() => []);
      if (refreshSequence !== ordersRefreshSequence) return;
      adCampaigns = nextCampaigns;
    }
  } else {
    myStores = [];
    adCampaigns = [];
  }
  const nextDishRatings = await api.dishRatings(sid, 8).catch(() => []);
  if (refreshSequence !== ordersRefreshSequence) return;
  dishRatings = nextDishRatings;
  // Statements are scoped to the authenticated payee, not the selected outlet.
  if (refreshSequence !== ordersRefreshSequence) return;
  if (String(me?.role ?? '') === 'partner' && me?.sub) {
    const payeeId = String(me.sub);
    try {
      const nextSettlements = await api.listMySettlements(6);
      if (refreshSequence !== ordersRefreshSequence || String(me?.sub ?? '') !== payeeId || String(me?.role ?? '') !== 'partner') return;
      if (nextSettlements.some((row) => row.payeeId !== payeeId || row.payeeType !== 'partner')) {
        settlements = [];
        settlementsLoadError = 'Statement ownership could not be verified. Retry or contact support.';
      } else {
        settlements = nextSettlements;
        settlementsLoadError = '';
      }
      settlementsPayeeId = payeeId;
    } catch (error) {
      if (refreshSequence !== ordersRefreshSequence || String(me?.sub ?? '') !== payeeId || String(me?.role ?? '') !== 'partner') return;
      settlements = [];
      settlementsPayeeId = payeeId;
      settlementsLoadError = friendlyError(error);
    }
  } else {
    settlements = [];
    settlementsPayeeId = '';
    settlementsLoadError = '';
  }
  if (refreshSequence !== ordersRefreshSequence) return;
  if (INTAKE_ROLES.has(String(me?.role ?? '')) && sid) {
    const requestedSupportScope = `${String(me?.sub ?? '')}|${String(me?.role ?? '')}|${sid}`;
    if (supportCasesScopeKey !== requestedSupportScope) {
      // Never display a previous user's or outlet's support cases or filters.
      supportCases = [];
      supportCasesScopeKey = requestedSupportScope;
      supportCaseFilter = 'all';
      supportCaseSearch = '';
      supportNewTopic = 'orders';
      supportNewSubject = '';
      supportNewMessage = '';
      supportReplyDrafts.clear();
    }
    try {
      const nextCases = await api.getStoreSupportCases(sid);
      if (refreshSequence !== ordersRefreshSequence || supportCasesScopeKey !== requestedSupportScope) return;
      supportCases = nextCases;
      supportCasesLoadError = '';
    } catch (error) {
      if (refreshSequence !== ordersRefreshSequence || supportCasesScopeKey !== requestedSupportScope) return;
      // Preserve the last confirmed data only for the same subject, role and outlet.
      supportCasesLoadError = friendlyError(error);
    }
  } else {
    supportCases = [];
    supportCasesLoadError = '';
    supportCasesScopeKey = '';
  }
  if (refreshSequence !== ordersRefreshSequence) return;
  // Read outlet reports in parallel; commit only to the initiating scope.
  if (['partner', 'manager', 'admin'].includes(String(me?.role ?? '')) && sid) {
    const requestedKey = currentOwnerReportKey();
    const days = reportDays;
    const [nextReport, nextMetrics] = await Promise.all([
      api.getStoreReport(sid, days).catch(() => null),
      api.getStoreMetrics(sid, days).catch(() => null),
    ]);
    if (refreshSequence !== ordersRefreshSequence || requestedKey !== currentOwnerReportKey()) return;
    ownerReportKey = requestedKey;
    storeReport = nextReport?.storeId === sid && nextReport.windowDays === days ? nextReport : null;
    storeMetrics = nextMetrics?.days === days ? nextMetrics : null;
  } else {
    ownerReportKey = '';
    storeReport = null;
    storeMetrics = null;
  }
  // Menu cache ownership is user + role + outlet. Never display a previous
  // outlet's dishes while a new outlet loads or after access is revoked.
  const menuScopeKey = `${String(me?.sub ?? '')}|${String(me?.role ?? '')}|${sid}`;
  if (menuProductsScopeKey !== menuScopeKey) {
    menuRequestId += 1;
    menuProducts = [];
    menuProductsScopeKey = menuScopeKey;
    menuLoadError = '';
    menuAddons.clear();
    closeMenuEditor();
  }
  if (!['partner', 'manager', 'admin'].includes(String(me?.role ?? ''))) {
    menuRequestId += 1;
    menuProducts = [];
    menuLoadError = 'Menu management is not available for this role.';
    menuAddons.clear();
    closeMenuEditor();
  } else if (!sid) {
    menuRequestId += 1;
    menuProducts = [];
    menuLoadError = 'Select an outlet to load its menu.';
  } else {
    const requestId = ++menuRequestId;
    try {
      const nextMenu = await api.listStoreProducts(sid, { includeUnlisted: true });
      if (refreshSequence !== ordersRefreshSequence || requestId !== menuRequestId || menuProductsScopeKey !== menuScopeKey) return;
      menuProducts = nextMenu;
      menuLoadError = '';
    } catch (e) {
      if (refreshSequence !== ordersRefreshSequence || requestId !== menuRequestId || menuProductsScopeKey !== menuScopeKey) return;
      menuLoadError = friendlyError(e);
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
        menuProducts = [];
        menuAddons.clear();
        closeMenuEditor();
      }
    }
  }
  if (!menuProducts.some((p) => String(p.id) === menuEditId)) closeMenuEditor();
  // P2 feedback: any console role may try; a 403 renders a friendly line, not an empty card.
  feedbackLoadError = '';
  feedbackActionError = '';
  try {
    const res = await api.listStoreRatings(sid, 50);
    if (refreshSequence !== ordersRefreshSequence) return;
    feedbackRating = res.rating;
    feedback = res.items;
  } catch (e) {
    if (refreshSequence !== ordersRefreshSequence) return;
    feedbackRating = null;
    feedback = [];
    feedbackLoadError = friendlyError(e);
  }
  if (refreshSequence !== ordersRefreshSequence) return;
  announceNewOrders();
  render();
  for (const o of boardOrders()) {
    if (expandedIds.has(String(o.id))) void riderLineFor(o);
  }
}

/** Close the dish editor and drop its drafts (typed values die with the editor). */
function closeMenuEditor(): void {
  if (menuEditId) for (const k of [...menuDrafts.keys()]) if (k.startsWith(`${menuEditId}:`)) menuDrafts.delete(k);
  menuEditId = '';
}

/** Dish filters by the menu search box. */
function menuRows(): StoreProduct[] {
  const q = menuSearch.trim().toLowerCase();
  if (!q) return menuProducts;
  return menuProducts.filter((p) => String(p.name).toLowerCase().includes(q));
}

/** Refetch dishes (and the open editor's add-ons) after a menu write. */
async function reloadMenu(): Promise<void> {
  const sid = String(me?.storeId ?? '');
  const role = String(me?.role ?? '');
  if (!['partner', 'manager', 'admin'].includes(role)) {
    menuProducts = [];
    menuLoadError = 'Menu management is not available for this role.';
    menuAddons.clear();
    closeMenuEditor();
    throw new Error(menuLoadError);
  }
  const scopeKey = `${String(me?.sub ?? '')}|${role}|${sid}`;
  if (menuProductsScopeKey !== scopeKey) {
    menuRequestId += 1;
    menuProducts = [];
    menuProductsScopeKey = scopeKey;
    menuAddons.clear();
    closeMenuEditor();
  }
  const requestId = ++menuRequestId;
  try {
    const nextMenu = await client().listStoreProducts(sid, { includeUnlisted: true });
    if (requestId !== menuRequestId || scopeKey !== menuProductsScopeKey) {
      throw new Error('Outlet changed while the menu was refreshing. Retry for the current outlet.');
    }
    menuProducts = nextMenu;
    menuLoadError = '';
    // A failed read is not an empty menu: preserve the last confirmed snapshot.
    if (menuEditId && !menuProducts.some((p) => String(p.id) === menuEditId)) closeMenuEditor();
  } catch (e) {
    if (requestId === menuRequestId && scopeKey === menuProductsScopeKey) {
      menuLoadError = friendlyError(e);
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
        menuProducts = [];
        menuAddons.clear();
        closeMenuEditor();
      }
    }
    throw e;
  }
  if (menuEditId) {
    try {
      const addons = await client().listProductAddons(sid, menuEditId);
      if (requestId === menuRequestId && scopeKey === menuProductsScopeKey && menuEditId) {
        menuAddons.set(menuEditId, addons);
      }
    } catch {
      // Keep the last confirmed add-ons if this secondary read fails.
    }
  }
}

/** Price in drafts ≅ rupees → integer paisa (same math as the add-on path). */
function rupeesToPaisa(raw: string): number | null {
  const n = Number(raw);
  if (!raw.trim() || !Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}

/** Create a variant row (own price) grouped under this dish — Zomato "2 Variants". */
async function addVariant(pid: string): Promise<void> {
  const name = (menuDrafts.get(`${pid}:v-name`) ?? '').trim();
  const label = (menuDrafts.get(`${pid}:v-label`) ?? '').trim();
  const paisa = rupeesToPaisa(menuDrafts.get(`${pid}:v-price`) ?? '');
  if (!name || paisa === null || paisa < 1) {
    setStatus('Variant needs a name and a price ≥ ₹0.01');
    return;
  }
  loading = true;
  render();
  const sid = String(me?.storeId ?? '');
  try {
    await client().createProductVariant(sid, pid, { name, pricePaisa: paisa, variantLabel: label || undefined });
    await reloadMenu();
    menuDrafts.delete(`${pid}:v-name`);
    menuDrafts.delete(`${pid}:v-label`);
    menuDrafts.delete(`${pid}:v-price`);
    setStatus(`Variant added · ${name}`);
  } catch (e) {
    setStatus(`Variant was not confirmed: ${friendlyError(e)}`);
  } finally {
    loading = false;
    render();
  }
}

/** Flip a category's listed state (visible on the buyer menu). */
async function toggleCategoryListed(cat: string): Promise<void> {
  const cfg = categoryConfigs.find((c) => String(c.name) === cat);
  if (!cfg) return;
  loading = true;
  render();
  try {
    await client().patchStoreCategoryListed(String(me?.storeId ?? ''), String(cfg.id));
    categoryConfigs = await client().getStoreCategories(String(me?.storeId ?? ''));
    setStatus(`Category ${cfg.listed ? 'hidden' : 'listed'} · ${cat}`);
  } catch (e) {
    setStatus(`Category change was not confirmed: ${friendlyError(e)}`);
  } finally {
    loading = false;
    render();
  }
}

/** UPSERT the category's day-window timings from the two time inputs. */
async function saveCategoryTimings(cat: string): Promise<void> {
  const from = menuDrafts.get(`cat:${cat}:from`) ?? '';
  const to = menuDrafts.get(`cat:${cat}:to`) ?? '';
  const cfg = categoryConfigs.find((c) => String(c.name) === cat);
  const timings = from || to ? { from: from || null, to: to || null } : null;
  loading = true;
  render();
  try {
    const saved = await client().putStoreCategoryConfig(String(me?.storeId ?? ''), cat, {
      listed: cfg?.listed ?? true,
      sortOrder: cfg?.sortOrder ?? 0,
      timings,
    });
    categoryConfigs = [saved, ...categoryConfigs.filter((c) => String(c.name) !== cat)];
    setStatus(`Timings saved · ${cat}`);
  } catch (e) {
    setStatus(`Timing change was not confirmed: ${friendlyError(e)}`);
  } finally {
    loading = false;
    render();
  }
}

/** PATCH a dish from its editor drafts: photo, nutrition, GST, spice, meat, serving. */
async function saveDish(pid: string): Promise<void> {
  const p = menuProducts.find((x) => String(x.id) === pid);
  if (!p) return;
  const input: {
    imageUrl?: string | null;
    nutritionalInfo?: Record<string, unknown> | null;
    servingInfo?: string | null;
    gstRate?: number | null;
    spiceLevel?: string | null;
    meatType?: string | null;
  } = {};
  const photo = menuDrafts.get(`${pid}:photo`);
  if (photo !== undefined) input.imageUrl = photo.trim() || null;
  const nutrition: Record<string, number> = {};
  for (const [field, key] of [['kcal', 'calories'], ['protein', 'protein'], ['carbs', 'carbohydrates'], ['fat', 'fat']] as const) {
    const raw = menuDrafts.get(`${pid}:${field}`);
    if (raw === undefined || !raw.trim()) continue;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) return setStatus(`${key} must be a number ≥ 0`);
    nutrition[key] = n;
  }
  if (Object.keys(nutrition).length > 0) input.nutritionalInfo = nutrition;
  const gst = menuDrafts.get(`${pid}:gst`);
  if (gst !== undefined) {
    const n = gst.trim() ? Number(gst) : null;
    if (n !== null && (!Number.isInteger(n) || n < 0 || n > 100)) return setStatus('GST % must be a whole number 0–100');
    input.gstRate = n;
  }
  const serving = menuDrafts.get(`${pid}:serving`);
  if (serving !== undefined) input.servingInfo = serving.trim() || null;
  const spice = menuDrafts.get(`${pid}:spice`);
  if (spice !== undefined) input.spiceLevel = spice || null;
  const meat = menuDrafts.get(`${pid}:meat`);
  if (meat !== undefined) input.meatType = meat || null;
  if (Object.keys(input).length === 0) return setStatus('No change to save');
  loading = true;
  render();
  try {
    await client().patchProduct(pid, input);
    await reloadMenu();
    setStatus(`Saved · ${String(p.name)}`);
  } catch (e) {
    setStatus(`Menu update was not confirmed: ${friendlyError(e)}`);
  } finally {
    loading = false;
    render();
  }
}

/** Create an add-on from the editor's name + price inputs (money in paisa). */
async function addAddon(pid: string): Promise<void> {
  const name = (menuDrafts.get(`${pid}:addon-name`) ?? '').trim();
  const raw = menuDrafts.get(`${pid}:addon-price`) ?? '';
  if (!name) return setStatus('Add-on name required');
  const rupees = Number(raw);
  if (!raw.trim() || !Number.isFinite(rupees) || rupees < 0) return setStatus('Add-on price in rupees required');
  const paisa = Math.round(rupees * 100);
  loading = true;
  render();
  let created = false;
  try {
    await client().createProductAddon(String(me?.storeId ?? ''), pid, { name, pricePaisa: paisa });
    created = true;
    menuDrafts.delete(`${pid}:addon-name`);
    menuDrafts.delete(`${pid}:addon-price`);
    await reloadMenu();
    setStatus(`Add-on added · ${name}`);
  } catch (e) {
    setStatus(
      created
        ? `Add-on saved, but the menu could not be refreshed: ${friendlyError(e)}`
        : `Add-on was not saved: ${friendlyError(e)}`,
    );
  } finally {
    loading = false;
    render();
  }
}

/** Zomato dish detail — photo, nutrition, GST, spice, add-ons. */
function menuReadOnlyRows(rows: StoreProduct[]): string {
  if (rows.length === 0) {
    return '<p class="muted">No confirmed menu snapshot is available. This is not a confirmed empty menu.</p>';
  }
  return `<ul class="menu-last-confirmed" aria-label="Last confirmed menu">${rows.map((p) => {
    const price = Number(p.pricePaisa);
    const amount = Number.isFinite(price) ? paisa(price) : 'Price unavailable';
    return `<li><strong>${escapeHtml(String(p.name ?? 'Unnamed item'))}</strong> · ${escapeHtml(amount)} · ${p.listed === false ? 'Not listed' : 'Listed'}</li>`;
  }).join('')}</ul>`;
}

function renderMenu() {
  // Menu changes are owner/manager actions; kitchen gets no dead-end menu link.
  if (!me || !INTAKE_ROLES.has(String(me.role))) return '';
  const rows = menuRows();
  const staleBanner = menuLoadError
    ? `<div class="partner-menu-sync-warning" role="alert">
        <div>
          <strong>Menu not refreshed</strong>
          <p>${escapeHtml(menuLoadError)}</p>
          <p>${menuProducts.length ? 'Showing the last confirmed menu as read-only. Editing is disabled until the latest menu is loaded.' : 'No confirmed menu data is available. Do not treat this as an empty menu.'}</p>
        </div>
        <button type="button" id="retry-menu" class="ghost"${loading ? ' disabled' : ''}>${loading ? 'Retrying…' : 'Retry menu sync'}</button>
      </div>`
    : '';
  const body = menuLoadError
    ? menuReadOnlyRows(rows)
    : rows.length === 0
      ? '<p class="muted">No dishes on the menu yet.</p>'
      : `<div class="row"><input aria-label="Search menu" placeholder="Search dishes…" id="menu-search" value="${escapeHtml(menuSearch)}"></div>${categoryTimingsEditor()}${menuRowsHtml(rows)}`;
  return `<section class="card" id="menu-section">
    <h2>Menu <span class="badge">${menuProducts.length}</span></h2>
    ${staleBanner}
    ${body}
  </section>`;
}

/** Zomato category timings: per-category listed toggle + day window (from/to), PUT-upserted. */
function categoryTimingsEditor(): string {
  const cats = [...new Set(menuProducts.map((p) => String(p.category ?? 'uncategorised')))].sort();
  const rows = cats
    .map((cat) => {
      const cfg = categoryConfigs.find((c) => String(c.name) === cat);
      const timings = (cfg?.timings ?? {}) as Record<string, unknown>;
      const from = typeof timings.from === 'string' ? timings.from : '';
      const to = typeof timings.to === 'string' ? timings.to : '';
      const lb = cfg ? (cfg.listed ? 'On' : 'Off') : 'On';
      return `<div class="row">
        <strong>${escapeHtml(cat)}</strong>
        ${cfg ? `<button type="button" class="ghost${cfg.listed ? ' status-success' : ''}" data-cat-listed="${escapeHtml(cat)}"${loading ? ' disabled' : ''}>${lb}</button>` : ''}
        <input aria-label="${escapeHtml(cat)} show-from" type="time" data-menu-draft="cat:${escapeHtml(cat)}:from" value="${escapeHtml(from)}" style="max-width:7rem">
        <input aria-label="${escapeHtml(cat)} show-to" type="time" data-menu-draft="cat:${escapeHtml(cat)}:to" value="${escapeHtml(to)}" style="max-width:7rem">
        <button type="button" class="ghost" data-cat-timings="${escapeHtml(cat)}"${loading ? ' disabled' : ''}>Save timing</button>
      </div>`;
    })
    .join('');
  return cats.length ? `<details><summary>Category timings</summary>${rows}</details>` : '';
}

function menuRowsHtml(rows: StoreProduct[]): string {
  return rows
    .map((p) => {
      const pid = String(p.id);
      const open = pid === menuEditId;
      const nutrition = (p.nutritionalInfo ?? {}) as Record<string, unknown>;
      const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
      const str = (v: unknown, fallback = '') => (v == null ? fallback : String(v));
      const draft = (f: string, fallback = '') => menuDrafts.get(`${pid}:${f}`) ?? fallback;
      const price = num(p.pricePaisa) ? `₹${(Number(p.pricePaisa) / 100).toFixed(p.pricePaisa % 100 === 0 ? 0 : 2)}` : '—';
      const detail = open
        ? `<div class="dish-editor">
            <div class="row"><input aria-label="Photo URL" type="text" data-menu-draft="${pid}:photo" value="${escapeHtml(draft('photo', str(p.imageUrl)))}" placeholder="Photo URL"></div>
            <div class="row">
              ${MENU_DRAFT_FIELDS.slice(1, 6)
                .map(
                  ([f, label, ph]) =>
                    `<input aria-label="${label}" type="text" inputmode="${f === 'gst' || f === 'kcal' || f === 'protein' || f === 'carbs' || f === 'fat' ? 'numeric' : 'text'}" data-menu-draft="${pid}:${f}" value="${escapeHtml(draft(f, f === 'gst' ? num(p.gstRate) : f === 'serving' ? str(p.servingInfo) : num(nutrition[f])))}" placeholder="${ph}" style="max-width:9.5rem">`,
                )
                .join('')}
            </div>
            <div class="row">
              <label>Spice
                <select data-menu-draft="${pid}:spice">
                  <option value="">—</option>
                  ${SPICE_LEVELS.map((s) => `<option value="${s}"${draft('spice', str(p.spiceLevel)) === s ? ' selected' : ''}>${s}</option>`).join('')}
                </select>
              </label>
              <label>Meat
                <select data-menu-draft="${pid}:meat">
                  <option value="">—</option>
                  ${MEAT_TYPES.map((m) => `<option value="${m}"${draft('meat', str(p.meatType)) === m ? ' selected' : ''}>${m}</option>`).join('')}
                </select>
              </label>
              <button type="button" class="ghost" data-menu-close="${pid}">Close</button>
              <button type="button" data-menu-save="${pid}"${loading ? ' disabled' : ''}>Save dish</button>
            </div>
            ${variantList(pid, rows)}
            ${addonList(pid)}
          </div>`
        : '';
      return `<div class="dish-row">
        <span class="dish-name">${escapeHtml(String(p.name))}</span>
        <span class="badge${p.listed === false ? '' : ' status-success'}">${p.listed === false ? '86' : 'on'}</span>
        <span class="muted">${escapeHtml(String(p.category ?? 'uncategorised'))}</span>
        <span>${price}</span>
        ${p.gstRate != null ? `<span class="badge">GST ${p.gstRate}%</span>` : ''}
        <button type="button" class="ghost" data-menu-edit="${pid}">${open ? 'Hide' : 'Detail'}</button>
        ${detail}
      </div>`;
    })
    .join('');
}

/** Per-dish add-on editor: list + add + toggle active + delete. */
function addonList(pid: string): string {
  const addons = menuAddons.get(pid);
  if (!addons) return '<p class="muted">Loading add-ons…</p>';
  const rows = addons.length
    ? addons
        .map(
          (a) => `<div class="row">
            <span>${escapeHtml(a.name)}</span>
            <span>₹${(a.pricePaisa / 100).toFixed(a.pricePaisa % 100 === 0 ? 0 : 2)}</span>
            <button type="button" class="ghost${a.active ? ' status-success' : ''}" data-addon-toggle="${a.id}" data-addon-pid="${pid}"${loading ? ' disabled' : ''}>${a.active ? 'On' : 'Off'}</button>
            <button type="button" class="ghost" data-addon-del="${a.id}" data-addon-pid="${pid}"${loading ? ' disabled' : ''}>Delete</button>
          </div>`,
        )
        .join('')
    : '<p class="muted">No add-ons yet.</p>';
  return `<details open><summary>Add-ons <span class="badge">${addons.length}</span></summary>
    ${rows}
    <div class="row">
      <input aria-label="Add-on name" type="text" data-menu-draft="${pid}:addon-name" value="${escapeHtml(menuDrafts.get(`${pid}:addon-name`) ?? '')}" placeholder="Cheese">
      <input aria-label="Add-on price in rupees" type="number" min="0" step="0.01" data-menu-draft="${pid}:addon-price" value="${escapeHtml(menuDrafts.get(`${pid}:addon-price`) ?? '')}" placeholder="₹20" style="max-width:6rem">
      <button type="button" class="ghost" data-addon-add="${pid}"${loading ? ' disabled' : ''}>Add</button>
    </div>
  </details>`;
}

/** Zomato variants: sibling product rows sharing the dish's variantGroupId (dish itself = anchor id). */
function variantList(pid: string, rows: StoreProduct[]): string {
  const anchor = menuProducts.find((p) => String(p.id) === pid);
  if (!anchor || anchor.variantGroupId) return '';
  const siblings = rows.filter((p) => String(p.variantGroupId ?? '') && String(p.variantGroupId) === pid);
  const list = siblings.length
    ? siblings
        .map((v) => `<div class="row"><span>${escapeHtml(String(v.name))}</span><span>₹${(Number(v.pricePaisa) / 100).toFixed(v.pricePaisa % 100 === 0 ? 0 : 2)}</span><span class="muted">${escapeHtml(String(v.variantLabel ?? ''))}</span><span class="badge${v.listed === false ? '' : ' status-success'}">${v.listed === false ? '86' : 'on'}</span></div>`)
        .join('')
    : '<p class="muted">No variants yet — a variant becomes its own price line.</p>';
  return `<details open><summary>Variants <span class="badge">${siblings.length}</span></summary>
    ${list}
    <div class="row">
      <input aria-label="Variant name" type="text" data-menu-draft="${pid}:v-name" value="${escapeHtml(menuDrafts.get(`${pid}:v-name`) ?? '')}" placeholder="Large Paneer Tikka">
      <input aria-label="Variant label" type="text" data-menu-draft="${pid}:v-label" value="${escapeHtml(menuDrafts.get(`${pid}:v-label`) ?? '')}" placeholder="500 g" style="max-width:6rem">
      <input aria-label="Variant price in rupees" type="number" min="0" step="0.01" data-menu-draft="${pid}:v-price" value="${escapeHtml(menuDrafts.get(`${pid}:v-price`) ?? '')}" placeholder="₹240" style="max-width:6rem">
      <button type="button" class="ghost" data-variant-add="${pid}"${loading ? ' disabled' : ''}>Add</button>
    </div>
  </details>`;
}

/** Active orders the partner can still act on (shared KDS order: lane, then oldest first). */
/** Zomato lanes (shot-1): the primary board nav, with live counts. */
type BoardLane = 'new' | 'prep' | 'ready' | 'ofd' | 'review';
let boardLane: BoardLane = 'new';
const LANE_BUCKETS: Record<BoardLane, string[]> = {
  new: ['NEW'],
  prep: ['ACCEPTED', 'PREPARING'],
  ready: ['READY'],
  ofd: ['HANDED_OFF'],
  review: ['UNKNOWN'],
};
const LANE_LABELS: Record<BoardLane, string> = {
  new: 'New',
  prep: 'Preparing',
  ready: 'Ready / awaiting pickup',
  ofd: 'Handed off',
  review: 'Needs review',
};

function boardOrders(): Order[] {
  return sortForKitchen(orders.filter((o) => LANE_BUCKETS[boardLane].includes(bucketOf(String(o.status)))));
}

/** Rider details are scoped to the current board and canonical order status. */
function detailKey(o: Order): string | null {
  return riderDetailKey(ordersScopeKey, String(o.id), String(o.status));
}

function riderDetailEligible(o: Order): boolean {
  const b = bucketOf(String(o.status));
  return b === 'READY' || b === 'HANDED_OFF' || b === 'PREPARING';
}

async function riderLineFor(o: Order): Promise<void> {
  const id = String(o.id);
  const key = detailKey(o);
  if (!key || !riderDetailEligible(o) || !expandedIds.has(id) || ordersSyncError || outletSyncError) return;
  if (!orders.some((current) => detailKey(current) === key)) return;
  const existing = riderLines.get(key);
  if (existing?.state === 'loading' || existing?.state === 'ready') return;
  const pending: RiderDetail = { state: 'loading' };
  riderLines.set(key, pending);
  const sequence = ordersRefreshSequence;
  render();
  let result: RiderDetail;
  try {
    const a = await client().getDispatchAssignment(id);
    result = { state: 'ready', text: a.riderId ? `Assigned rider: ${short(String(a.riderId))}` : 'No rider details returned' };
  } catch {
    result = { state: 'error' };
  }
  if (sequence !== ordersRefreshSequence || !expandedIds.has(id) ||
      !orders.some((current) => detailKey(current) === key)) return;
  if (completeRiderDetail(riderLines, key, pending, result)) render();
}

function renderRiderDetail(o: Order): string {
  const key = detailKey(o);
  if (!key || !riderDetailEligible(o) || ordersSyncError || outletSyncError) return '';
  const detail = riderLines.get(key);
  if (detail?.state === 'loading') return '<p class="muted" role="status">Loading rider details…</p>';
  if (detail?.state === 'ready') return `<p class="muted">${escapeHtml(detail.text)}</p>`;
  return `<p class="muted">${detail?.state === 'error' ? 'Could not load rider details. ' : ''}<button type="button" class="ghost" data-rider-retry="${escapeHtml(String(o.id))}">${detail?.state === 'error' ? 'Retry rider details' : 'Load rider details'}</button></p>`;
}

/** Zomato speaker button (shot-1): read the ticket aloud for hands-free prep. */
function ttsTicket(o: Order): void {
  if (!('speechSynthesis' in window)) {
    setStatus('Speech not supported in this browser');
    return;
  }
  const lines = ticketLines(o);
  const text =
    `Order ${short(String(o.id))}. ` +
    lines
      .map((l) => `${l.qty} ${l.name ?? l.productId}${l.mods.length ? `, ${l.mods.join(', ')}` : ''}`)
      .join('. ') +
    (o.cookingInstructions ? `. Kitchen note: ${String(o.cookingInstructions)}` : '') +
    (o.noCutlery ? '. Do not send cutlery' : '') +
    `. Bill ${paisa(Number(o.totalPaisa ?? 0))}`;
  const u = new SpeechSynthesisUtterance(text);
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(u);
}

/** Merchant reject reasons offered on the board (mirrors merchantRejectOrder). */
type RejectCode = 'IOOS' | 'KITCHEN_CLOSED' | 'TOO_BUSY' | 'OTHER';

const REJECT_REASONS: { code: RejectCode; label: string; needsItems: boolean }[] = [
  { code: 'IOOS', label: 'Item unavailable', needsItems: true },
  { code: 'KITCHEN_CLOSED', label: 'Kitchen closed', needsItems: false },
  { code: 'TOO_BUSY', label: 'Too busy', needsItems: false },
  { code: 'OTHER', label: 'Other', needsItems: false },
];

/** Statuses where the kitchen may still refuse (before it starts moving). */
const REJECTABLE = new Set(['PAYMENT_CONFIRMED', 'STORE_ACCEPTED']);

function renderBoard() {
  const counts = { new: 0, prep: 0, ready: 0, ofd: 0, review: 0 };
  for (const o of orders) {
    const b = bucketOf(String(o.status));
    if (b === 'NEW') counts.new += 1;
    else if (b === 'ACCEPTED' || b === 'PREPARING') counts.prep += 1;
    else if (b === 'READY') counts.ready += 1;
    else if (b === 'HANDED_OFF') counts.ofd += 1;
    else if (b === 'UNKNOWN') counts.review += 1;
  }
  const laneChips = (['new', 'prep', 'ready', 'ofd', 'review'] as const)
    .map(
      (lane) =>
        `<button type="button" class="lane-chip${boardLane === lane ? ' is-on' : ''}" data-lane="${lane}" aria-pressed="${boardLane === lane}">${LANE_LABELS[lane]} <span class="lane-count">${counts[lane]}</span></button>`,
    )
    .join(' ');
  const shown = boardOrders();
  const rows = shown.length
    ? shown
        .map((o) => {
          const id = String(o.id);
          const st = String(o.status);
          const b = bucketOf(st);
          const cta = primaryCta(st);
          const timer =
            b === 'PREPARING'
              ? ` <span class="badge status-info" data-timer-prep="${id}">—</span>`
              : b === 'NEW'
                ? ` <span class="badge status-info" data-timer-new="${id}">—</span>`
                : '';
          // KPT is declared once, on accept; the steward never re-enters it.
          const waitCopy = orderWaitCopy(st);
          // Multi-outlet order rows show the outlet location to prevent kitchen mix-ups.
          const orderOutlet = myStores.find((st) => st.id === String(o.storeId ?? ''));
          const outletLine =
            myStores.length > 1 && orderOutlet
              ? `<p class="muted" style="margin:.15rem 0 0;font-size:.75rem;letter-spacing:.04em">${escapeHtml((orderOutlet.location ?? '').toUpperCase() || String(orderOutlet.name ?? '').toUpperCase())}</p>`
              : '';
          const accept =
            cta && cta.to === 'STORE_ACCEPTED'
              ? `<button type="button" data-cta="${id}" data-to="${cta.to}"${loading ? ' disabled' : ''}>${cta.label}</button> <input aria-label="Prep minutes for ${short(id)}" type="number" min="1" max="180" value="${escapeHtml(prepDrafts.get(id) ?? '15')}" data-prep="${id}" style="width:4.5rem"${loading ? ' disabled' : ''}>`
              : cta
                ? `<button type="button" data-cta="${id}" data-to="${cta.to}"${loading ? ' disabled' : ''}>${cta.label}</button>`
                : `<span class="muted">${waitCopy}</span>`;
          const prep =
            o.prepMinutes != null
              ? ` <span class="badge">prep ${o.prepMinutes}m</span>`
              : b === 'PREPARING'
                ? ''
                : '';
          // P5 IOOS: "Item unavailable" opens a per-dish picker; the other
          // reasons refuse immediately. The backend 86s exactly the ticked lines.
          const picking = REJECTABLE.has(st) && ioosPick?.id === String(id);
          const picker = picking
            ? `<div class="reject-picker" role="group" aria-label="Dishes unavailable in ${short(id)}">${(o.items ?? [])
                .map((i) => {
                  const pid = String(i.productId);
                  return `<label><input type="checkbox" data-ioos-item="${pid}"${
                    ioosPick?.selected.has(pid) ? ' checked' : ''
                  }> ${escapeHtml(String(i.name ?? short(pid)))}</label>`;
                })
                .join(' ')} <button type="button" data-ioos-go="${id}"${loading ? ' disabled' : ''}>Refuse &amp; 86 selected</button> <button type="button" class="ghost" data-ioos-cancel="${id}">Keep order</button></div>`
            : '';
          const declines =
            REJECTABLE.has(st) && !picking
              ? REJECT_REASONS.map((r) =>
                  r.needsItems
                    ? `<button type="button" class="ghost" data-ioos-start="${id}"${loading ? ' disabled' : ''}>${r.label}</button>`
                    : `<button type="button" class="ghost" data-reject="${id}" data-code="${r.code}"${loading ? ' disabled' : ''}>${r.label}</button>`,
                ).join(' ')
              : '';
          // Buyer cancel parked by the kitchen's own accept (Zomato MAC).
          const mac =
            o.mac === 'PENDING'
              ? `<button type="button" data-mac="${id}" data-decision="confirm"${loading ? ' disabled' : ''}>Confirm cancel</button> <button type="button" class="ghost" data-mac="${id}" data-decision="deny"${loading ? ' disabled' : ''}>Keep order</button>`
              : '';
          const isOpen = expandedIds.has(String(id));
          const lines = ticketLines(o);
          const count = lines.length;
          const ordinalB = customerCounts.get(String(o.buyerId ?? '')) ?? 0;
          const bill = billRows(o);
          const detail = isOpen
            ? `<tr class="ticket-detail"><td colspan="4">
                <p style="margin:.15rem 0"><span class="badge ${ordinalB > 1 ? 'status-warning' : 'status-info'}" aria-label="Customer history">${customerOrdinal(ordinalB)}</span>
                <button type="button" class="ghost" data-tts="${id}" aria-label="Read this ticket aloud">🔊 Speak</button></p>
                ${renderRiderDetail(o)}
                ${
                  count
                    ? `<ul class="ticket-lines">${lines
                        .map(
                          (l) =>
                            `<li>${
                              l.veg === null
                                ? ''
                                : `<span class="veg-dot ${l.veg ? 'is-veg' : 'is-nonveg'}" role="img" aria-label="${l.veg ? 'Veg' : 'Non-veg'}"></span>`
                            }<strong>${l.qty}×</strong> ${escapeHtml(l.name ?? short(l.productId))}${
                              l.mods.length ? `<span class="muted"> — ${escapeHtml(l.mods.join(' · '))}</span>` : ''
                            }</li>`,
                        )
                        .join('')}</ul>`
                    : '<p class="muted" style="margin:0">No item details on this read</p>'
                }
                <details class="bill"><summary>Bill · ${paisa(Number(o.totalPaisa ?? 0))}</summary>
                  <ul>${bill.map((r) => `<li class="${r.label === 'Order Total' ? 'bill-total' : ''}">${escapeHtml(r.label)}<strong>${paisa(r.paisa)}</strong></li>`).join('')}</ul>
                </details>
                ${o.deliveryNote ? `<p class="ticket-note"><strong>Delivery note:</strong> ${escapeHtml(String(o.deliveryNote))}</p>` : ''}
                ${o.noCutlery ? `<p class="ticket-note"><strong>♻ Don't send cutlery</strong></p>` : ''}
                ${o.cookingInstructions ? `<p class="ticket-note"><strong>Kitchen:</strong> ${escapeHtml(String(o.cookingInstructions))}</p>` : ''}
              </td></tr>`
            : '';
          return `
          <tr>
            <td><code>${short(id)}</code>${outletLine}</td>
            <td><span class="badge ${b === 'NEW' ? 'status-warning' : b === 'PREPARING' ? 'status-info' : ''}">${st === 'ASSIGNED' ? 'Rider assigned' : BUCKET_LABELS[b] ?? b}</span></td>
            <td><button type="button" class="ghost ticket-toggle" data-expand="${id}" aria-expanded="${isOpen}">${isOpen ? '▾' : '▸'} ${count} item${count === 1 ? '' : 's'}</button>${prep}</td>
            <td>${accept}${timer} ${declines}${picker}${mac ? ` ${mac}` : ''} <button type="button" class="ghost" data-print="${id}" aria-label="Print ticket for ${short(id)}">Print</button></td>
          </tr>${detail}`;
        })
        .join('')
    : `<tr><td colspan="4" class="muted">${ordersSyncError || outletSyncError ? 'Order availability could not be confirmed. Retry sync.' : !ordersScopeKey ? 'Order board not loaded. Sign in or refresh.' : 'No orders in this lane.'}</td></tr>`;
  return `
    <section class="card" id="board" aria-labelledby="board-heading">
      <h2 id="board-heading" style="margin:0 0 .6rem;font-size:1rem">Orders (${shown.length})</h2>
      <div class="lane-row" role="group" aria-label="Order lanes">${laneChips}</div>
      <div class="board-table-scroll" role="region" aria-label="Kitchen order table" tabindex="0">
        <table>
          <thead><tr><th scope="col">Id</th><th scope="col">Status</th><th scope="col">Items</th><th scope="col">Actions</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <p class="muted" style="margin:.5rem 0 0;font-size:.85rem">Restaurant orders skip stock reserve — the kitchen owns its own food (Mode F).</p>
    </section>`;
}

/** KPT the steward typed beside the Accept button (absent on other transitions). */
function prepMinutesFor(id: string): { prepMinutes?: number } | undefined {
  const el = document.querySelector(`[data-prep="${id}"]`) as HTMLInputElement | null;
  const raw = prepDrafts.get(id) ?? el?.value ?? '';
  const n = Number(raw);
  return Number.isFinite(n) && n >= 1 && n <= 180 ? { prepMinutes: Math.floor(n) } : undefined;
}

/** Intake is partner/manager (own store) or admin in the routes — hide the control otherwise. */
const INTAKE_ROLES = new Set(['partner', 'manager', 'admin']);

/** Roles this console drives. A buyer token lists the buyer's own orders — never a kitchen board. */
const CONSOLE_ROLES = new Set(['kitchen', 'partner', 'manager', 'admin']);

function renderIntake() {
  const intake = storeStatusLabel(store?.intakeMode, store?.isOpen);
  const action = intakeAction(store?.intakeMode);
  const role = String(me?.role ?? '');
  // A store-less admin (no JWT storeId) has no store to PATCH — read-only card.
  const canManage = INTAKE_ROLES.has(role) && Boolean(me?.storeId);
  const rushHourActive = Boolean(store?.rushHourActive);
  const rushHourExtraMinutes = store?.rushHourExtraMinutes ?? 15;
  return `
    <section class="card" id="intake-section">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Intake</h2>
      <p class="row" style="gap:.5rem;align-items:center">
        <span class="badge ${intake === 'Open' ? 'status-success' : 'status-warning'}">${escapeHtml(intake)}</span>
        ${
          action && canManage
            ? `<button type="button" class="ghost" data-intake="${action.to}"${loading ? ' disabled' : ''}>${action.label}</button>`
            : action && !INTAKE_ROLES.has(role)
              ? '<span class="muted" style="font-size:.8rem">Owner or manager only</span>'
              : ''
        }
        ${
          canManage
            ? `<button type="button" class="ghost ${rushHourActive ? 'status-success' : ''}" data-rush-hour${loading ? ' disabled' : ''}>${rushHourActive ? `Rush hour ON (+${rushHourExtraMinutes}min)` : 'Rush hour'}</button>`
            : ''
        }
      </p>
      <p class="muted" style="margin:0;font-size:.85rem">Pausing stops new orders reaching this kitchen. Existing prep continues.</p>
    </section>`;
}

/** Zomato multi-outlet header (shot-1 "All restaurants"): outlets with in-place switch. */
/** Swiggy scope header: "7 Outlets Selected" + "6 Online | 1 Offline". */
function renderScopeHeader(): string {
  if (myStores.length <= 1) return '';
  const scope = outletScope.length ? outletScope : myStores.map((s) => s.id);
  const inScope = myStores.filter((s) => scope.includes(s.id));
  const online = inScope.filter((s) => s.isOpen).length;
  const offline = inScope.length - online;
  const status = [
    online > 0 ? `${online} Online` : '',
    offline > 0 ? `${offline} Offline` : '',
  ]
    .filter(Boolean)
    .join(' | ');
  return `
    <div class="row" style="justify-content:space-between;align-items:flex-start;gap:.75rem;flex-wrap:wrap">
      <div>
        <h2 style="margin:0;font-size:1.05rem">${scope.length} Outlets Selected</h2>
        <p class="muted" style="margin:.15rem 0 0;font-size:.85rem">${escapeHtml(status)}</p>
      </div>
      <button type="button" class="ghost" id="scope-picker" aria-label="Choose which outlets the board shows">Choose outlets</button>
    </div>`;
}

/** Faltu business summary: outlet scope, reporting window and key measures. */
function renderBusinessCard(): string {
  if (!business || business.windowDays !== reportDays || outletSyncError) return '';
  const b = business.window;
  const scopeLabel = business.outlets.length > 1 ? `${business.outlets.length} outlets` : business.outlets[0]?.name || 'Outlet';
  return `
    <section class="card" id="business-card">
      <div class="row" style="justify-content:space-between;align-items:center">
        <h2 style="margin:0;font-size:1.05rem">Business</h2>
        <span class="muted" style="font-size:.85rem">${escapeHtml(scopeLabel)}</span>
      </div>
      <div class="row" style="margin:.5rem 0;gap:.4rem;flex-wrap:wrap" role="group" aria-label="Business range">
        ${[
          { d: 1, label: 'Today' },
          { d: 7, label: '7 days' },
          { d: 30, label: '30 days' },
        ]
          .map(
            (o) =>
              `<button type="button" class="lane-chip${reportDays === o.d ? ' is-on' : ''}" data-report-days="${o.d}" aria-pressed="${reportDays === o.d}">${o.label}</button>`,
          )
          .join('')}
      </div>
      <div class="row" style="gap:.4rem;margin:.5rem 0" role="group" aria-label="Business view">
        ${BUSINESS_TABS.map(
          (t) =>
            `<button type="button" class="lane-chip${businessTab === t.id ? ' is-on' : ''}" data-business-tab="${t.id}" aria-pressed="${businessTab === t.id}">${t.label}</button>`,
        ).join('')}
      </div>
      ${
        businessTab === 'sales'
          ? `<div class="row" style="gap:1.5rem;align-items:flex-start">
        <div style="flex:1">
          <p class="muted" style="margin:0;font-size:.8rem">Sales</p>
          <p style="margin:.1rem 0;font-size:1.35rem;font-weight:700">${paisa(b.salesPaisa)}</p>
          <p class="muted" style="margin:0;font-size:.8rem">${b.orders} ${b.orders === 1 ? 'order' : 'orders'}</p>
        </div>
        <div style="flex:1">
          <p class="muted" style="margin:0;font-size:.8rem">Cancellations</p>
          <p style="margin:.1rem 0;font-size:1.35rem;font-weight:700">${b.cancelled}</p>
          <p class="muted" style="margin:0;font-size:.8rem">${b.cancelled === 1 ? 'order cancelled' : 'orders cancelled'}</p>
        </div>
      </div>`
          : businessTab === 'feedback'
            ? `<div class="row" style="gap:1.5rem;align-items:flex-start">
        <div style="flex:1">
          <p class="muted" style="margin:0;font-size:.8rem">Rating</p>
          <p style="margin:.1rem 0;font-size:1.35rem;font-weight:700">${store?.rating ? `★ ${store.rating.average.toFixed(1)}` : '—'}</p>
          <p class="muted" style="margin:0;font-size:.8rem">${store?.rating?.count ?? 0} ${store?.rating?.count === 1 ? 'rating' : 'ratings'}</p>
        </div>
        <div style="flex:1">
          <p class="muted" style="margin:0;font-size:.8rem">Replied</p>
          <p style="margin:.1rem 0;font-size:1.35rem;font-weight:700">${feedback.filter((f) => f.repliedAt).length}</p>
          <p class="muted" style="margin:0;font-size:.8rem">of ${feedback.length} ratings</p>
        </div>
      </div>`
            : `<div class="row" style="gap:1.5rem;align-items:flex-start">
        <div style="flex:1">
          <p class="muted" style="margin:0;font-size:.8rem">Customers</p>
          <p style="margin:.1rem 0;font-size:1.35rem;font-weight:700">${customerCounts.size}</p>
          <p class="muted" style="margin:0;font-size:.8rem">${customerCounts.size === 1 ? 'buyer' : 'buyers'} in the window</p>
        </div>
        <div style="flex:1">
          <p class="muted" style="margin:0;font-size:.8rem">Orders</p>
          <p style="margin:.1rem 0;font-size:1.35rem;font-weight:700">${b.orders}</p>
          <p class="muted" style="margin:0;font-size:.8rem">in the window</p>
        </div>
      </div>`
      }
      <div class="row" style="margin-top:.6rem">
        <button type="button" class="ghost" id="see-business">See business details</button>
      </div>
    </section>`;
}

/** Limit the order board to selected, authorised outlets. */
function renderScopePicker(): string {
  if (myStores.length <= 1) return '';
  const rows = myStores
    .map((o) => {
      const picked = outletScope.length === 0 || outletScope.includes(o.id);
      const status = o.approvedAt ? 'Approved' : 'Pending approval';
      const badge = o.isOpen
        ? '<span class="badge status-success">Open</span>'
        : '<span class="badge status-warning">Paused</span>';
      return `<label class="scope-row">
        <input type="checkbox" data-scope-store="${escapeHtml(o.id)}"${picked ? ' checked' : ''} aria-label="Include ${escapeHtml(String(o.name ?? 'outlet'))} on the board">
        <span style="flex:1">
          ${escapeHtml(String(o.name ?? ''))}<br>
          <span class="muted" style="font-size:.8rem">${escapeHtml((o.location ?? '').toUpperCase() || '—')} · ${status}</span>
        </span>
        ${badge}
      </label>`;
    })
    .join('');
  return `
    <section class="card" id="scope-section">
      <h2 style="margin:0 0 .4rem;font-size:1rem">Order board scope</h2>
      <p class="muted" style="margin:0 0 .4rem;font-size:.85rem">Choose which authorised outlets appear in this order board.</p>
      ${rows}
      <div class="row" style="margin-top:.5rem">
        <button type="button" id="scope-apply">Apply</button>
        <button type="button" class="ghost" id="scope-all">Select all</button>
      </div>
    </section>`;
}

function renderOutlets(): string {
  const role = String(me?.role ?? '');
  if ((role !== 'partner' && role !== 'admin') || myStores.length === 0) return '';
  const { total, online } = outletOnlineSummary(myStores);
  const pill = total > 1 ? `<span class="badge" role="status">${online}/${total} online</span>` : '';
  const rows = myStores
    .map((s) => {
      const isCurrent = String(s.id) === String(me?.storeId ?? '');
      const badge = s.isOpen ? '<span class="badge status-success">Open</span>' : '<span class="badge status-warning">Paused</span>';
      const switchBtn = isCurrent
        ? '<span class="muted" style="font-size:.8rem">current</span>'
        : `<button type="button" class="ghost" data-switch-store="${escapeHtml(String(s.id))}" aria-label="Switch to ${escapeHtml(String(s.name ?? 'outlet'))}">Switch</button>`;
      return `<p class="row" style="margin:.2rem 0">
        <span style="flex:1">${escapeHtml(String(s.name ?? short(String(s.id))))}</span>
        ${badge}
        ${switchBtn}
      </p>`;
    })
    .join('');
  // Single outlet and nothing to switch to → still show the rollup pill? Only if >1.
  if (myStores.length === 1) return '';
  return `
    <section class="card" id="outlets-section">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Outlets (${total}) ${pill}</h2>
      ${rows}
      <p class="muted" style="margin:.3rem 0 0;font-size:.85rem">Switching updates this session's active outlet scope — the console reloads on that outlet.</p>
    </section>`;
}

/** Zomato Grow (shot-5): real ad campaigns — list, pause/activate, create (bid ₹ → paisa). */
function renderGrow(): string {
  const role = String(me?.role ?? '');
  // /ads/campaigns writes are partner/admin only; a manager/kitchen gets no
  // card at all (they'd 403 on every action — a dead form lies worse than an
  // absent one).
  if (role !== 'partner' && role !== 'admin') return '';
  const rows = adCampaigns
    .map(
      (c) => `<li class="fb-item">
        <span class="dish-name">${escapeHtml(String(menuProducts.find((p) => String(p.id) === c.productId)?.name ?? short(c.productId)))}</span>
        <span class="muted">· bid ${paisa(c.bidPaisa)} · ${escapeHtml(c.status)}</span>
        <button type="button" class="ghost" data-ad-toggle="${escapeHtml(c.id)}" data-to="${c.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE'}"${loading ? ' disabled' : ''}>${c.status === 'ACTIVE' ? 'Pause' : 'Activate'}</button>
      </li>`,
    )
    .join('');
  const options = menuProducts
    .map((p) => `<option value="${escapeHtml(String(p.id))}"${String(p.id) === adPid ? ' selected' : ''}>${escapeHtml(String(p.name))}</option>`)
    .join('');
  return `
    <section class="card" id="grow-section">
      <h2 style="margin:0 0 .3rem;font-size:1rem">Grow<span class="muted" style="font-weight:400"> · sponsored dishes</span></h2>
      ${rows ? `<ul class="fb-list">${rows}</ul>` : '<p class="muted" style="margin:.2rem 0">No campaigns yet — sponsor a dish to appear at the top of the buyer feed.</p>'}
      ${
        menuProducts.length
          ? `<div class="row" style="margin:.4rem 0;flex-wrap:wrap">
              <select id="ad-product" aria-label="Dish to sponsor">${options}</select>
              <input aria-label="Bid in rupees" type="number" id="ad-bid" min="1" step="1" placeholder="Bid ₹/placement" value="${escapeHtml(adBid)}" style="width:9rem">
              <button type="button" id="ad-create"${loading ? ' disabled' : ''}>Create campaign</button>
            </div>
            <p class="muted" style="margin:.1rem 0 0;font-size:.85rem">Bids are per placement, charged in paisa. Only score&nbsp;&gt;&nbsp;0 campaigns enter the buyer feed.</p>`
          : ''
      }
    </section>`;
}

/** Owner's Hub v2 (Swiggy/Zomato): business metrics — bad orders, dish trends, customer funnel. */
function renderOwnerHubMetrics(): string {
  if (!storeMetrics) return '';
  const m = storeMetrics;
  const dishRows = (m.dishTrends ?? [])
    .map((d) => `<li>${escapeHtml(d.name)} — ${d.qty}</li>`)
    .join('');
  const funnel = m.customerFunnel ?? { uniqueBuyers: 0, returningBuyers: 0 };
  return `
      <div style="margin-top:.6rem;border-top:1px solid var(--border,#e8e8e8);padding-top:.6rem">
        <strong>Business metrics (${m.days}d)</strong>
        <div class="row" style="gap:.8rem;margin:.3rem 0">
          <div><strong>Bad orders</strong> ${m.badOrders}</div>
          <div><strong>Delivered</strong> ${m.deliveredOrders}/${m.totalOrders}</div>
          <div><strong>AOV</strong> ₹${(m.aovPaisa / 100).toFixed(2)}</div>
        </div>
        <div class="row" style="gap:.8rem;margin:.3rem 0">
          <div><strong>Unique buyers</strong> ${funnel.uniqueBuyers}</div>
          <div><strong>Returning</strong> ${funnel.returningBuyers}</div>
        </div>
        ${dishRows ? `<ul style="margin:.3rem 0 0;padding-left:1.2rem;font-size:.9rem">${dishRows}</ul>` : ''}
      </div>`;
}




function renderOwnerHub(): string {
  const role = String(me?.role ?? '');
  if (!['partner', 'manager', 'admin'].includes(role)) return '';
  if (!storeReport || ownerReportKey !== currentOwnerReportKey() || outletSyncError) {
    return '<section class="card" id="owner-hub"><h2>Owner&rsquo;s Hub</h2><p role="status">Outlet reporting is unavailable. This is not zero sales.</p><button type="button" class="ghost" id="owner-report-retry">Retry reporting</button></section>';
  }
  const { today, window, prevWindow, byHour, byDay, prevByDay } = storeReport;
  const daysLabel = reportDays === 1 ? 'Today' : reportDays === 7 ? '7d' : '30d';
  const trailingSales = Number(window.salesPaisa) / 100;
  const trailingOrders = Number(window.orders);
  const trailingAov = trailingOrders > 0 ? trailingSales / trailingOrders : null;
  const todaySales = Number(today.salesPaisa) / 100;
  const todayOrders = Number(today.orders);
  const todayCancelled = Number(today.cancelled);
  const prevOrders = Number(prevWindow.orders);
  const salesDeltaPct = comparisonPercent(window.salesPaisa, prevWindow.salesPaisa);
  const ordersDeltaPct = comparisonPercent(trailingOrders, prevOrders);
  const funnel = storeMetrics?.customerFunnel ?? { uniqueBuyers: 0, returningBuyers: 0 };
  const returningPct = funnelPct(funnel.uniqueBuyers, funnel.returningBuyers);
  const dishMax = barScaleMax((storeMetrics?.dishTrends ?? []).map((d) => d.qty));
  const tabs: { id: typeof hubTab; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'sales', label: 'Sales' },
    { id: 'funnel', label: 'Funnel' },
    { id: 'dishes', label: 'Dishes' },
  ];
  const tabButtons = tabs
    .map(
      (t) =>
        `<button type="button" class="ghost" data-hub-tab="${t.id}" aria-pressed="${hubTab === t.id}" style="font-weight:${hubTab === t.id ? '700' : '400'};text-decoration:${hubTab === t.id ? 'underline' : 'none'}">${t.label}</button>`,
    )
    .join('');
  let body = '';
  if (hubTab === 'overview') {
    body = `
      <div class="row" style="gap:.8rem;margin-bottom:.4rem">
        <div><strong>Sales (${daysLabel})</strong> ₹${trailingSales.toFixed(2)} (${trailingAov === null ? 'AOV unavailable' : `₹${trailingAov.toFixed(2)} AOV`})</div>
        <div><strong>Orders (${daysLabel})</strong> ${trailingOrders}</div>
        <div><strong>Δ vs prev</strong> ${salesDeltaPct !== null ? salesDeltaPct.toFixed(1) + '%' : '—'}</div>
      </div>
      <div class="row" style="gap:.8rem;margin-bottom:.4rem">
        <div><strong>Today</strong> ₹${todaySales.toFixed(2)} · ${todayOrders} orders · ${todayCancelled} cancelled</div>
        <div><strong>Δ orders</strong> ${ordersDeltaPct !== null ? ordersDeltaPct.toFixed(1) + '%' : '—'}</div>
      </div>
      ${renderOwnerHubMetrics()}`;
  } else if (hubTab === 'sales') {
    const hourMax = barScaleMax(byHour);
    const hourBars = byHour.map((h) =>
      `<div class="earnings-hour-bar" style="height:${boundedBarPercent(h, hourMax)}%"></div>`).join('');
    const hourRows = byHour.map((h, i) =>
      `<tr><th scope="row">${String(i).padStart(2, '0')}:00</th><td>${paisa(h)}</td></tr>`).join('');
    const dayBars = byDay
      .map((d, di) => {
        const pd = prevByDay[di] ?? 0;
        const diff = d - pd;
        const pct = comparisonPercent(d, pd);
        const cls = diff > 0 ? 'status-success' : diff < 0 ? 'status-warning' : '';
        return `<div class="day-bar ${cls}" title="${pct === null ? 'No comparable baseline' : `${pct.toFixed(1)}%`}">${d / 100}</div>`;
      })
      .join('');
    body = `
      <div class="earnings-hour-chart" aria-hidden="true">${hourBars}</div>
      <p class="muted" style="margin:.1rem 0;font-size:.8rem">Today by hour (reporting time zone)</p>
      <details><summary>View hourly sales amounts</summary><div class="earnings-table-scroll" role="region" aria-label="Hourly sales amounts" tabindex="0"><table><thead><tr><th scope="col">Hour</th><th scope="col">Sales</th></tr></thead><tbody>${hourRows}</tbody></table></div></details>
      <div style="display:grid;grid-template-columns:repeat(${byDay.length},1fr);gap:1px;margin:.2rem 0">${dayBars}</div>
      <p class="muted" style="margin:.1rem 0;font-size:.8rem">This ${daysLabel} (filled) vs previous ${daysLabel}</p>`;
  } else if (hubTab === 'funnel') {
    if (!storeMetrics) {
      body = `<p class="muted">Metrics unavailable — try again later.</p>`;
    } else {
      body = `
        <div class="row" style="gap:.8rem;margin-bottom:.4rem">
          <div><strong>Unique buyers</strong> ${funnel.uniqueBuyers}</div>
          <div><strong>Returning</strong> ${funnel.returningBuyers} (${returningPct}%)</div>
        </div>
        <div class="row" style="gap:.8rem;margin-bottom:.4rem">
          <div><strong>Bad orders</strong> ${storeMetrics.badOrders}</div>
          <div><strong>Delivered</strong> ${storeMetrics.deliveredOrders}/${storeMetrics.totalOrders}</div>
        </div>
        <div class="row" style="gap:.8rem;margin-bottom:.4rem">
          <div><strong>AOV</strong> ₹${(storeMetrics.aovPaisa / 100).toFixed(2)}</div>
          <div><strong>Cancelled</strong> ${storeMetrics.cancelledOrders}</div>
        </div>`;
    }
  } else {
    if (!storeMetrics) {
      body = '<p class="muted">Dish metrics unavailable. Retry reporting.</p>';
    } else if (!(storeMetrics.dishTrends ?? []).length) {
      body = `<p class="muted">No dish trend data yet.</p>`;
    } else {
      body = `<ul style="margin:.3rem 0 0;padding-left:1.2rem;font-size:.9rem">
        ${(storeMetrics.dishTrends ?? [])
          .map((d) => `<li>${escapeHtml(d.name)} — <span style="display:inline-block;width:${Math.max(4, Math.round((d.qty / dishMax) * 60))}px;height:.6rem;background:var(--primary);vertical-align:middle"></span> ${d.qty}</li>`)
          .join('')}
      </ul>`;
    }
  }
  return `
    <section class="card" id="owner-hub" style="margin-top:1rem" role="region" aria-label="Owner's Hub">
      <h2 style="margin:0 0 .3rem;font-size:1rem">Owner's Hub · ${daysLabel}</h2>
      <p class="muted">Current outlet · completed-order sales, not partner net earnings or bank credit.</p>
      <div role="group" aria-label="Business metric view" style="display:flex;gap:.4rem;margin:.3rem 0 .6rem;flex-wrap:wrap">
        ${tabButtons}
      </div>
      <div>${body}</div>
    </section>`;
}


/** P2 feedback: Zomato Owner's Hub reviews — aggregate, search, star filter, reply. */
function renderFeedback(): string {
  const q = feedbackQuery.trim().toLowerCase();
  const shown = feedback.filter((f) => {
    if (feedbackStars && f.stars !== feedbackStars) return false;
    if (!q) return true;
    return (
      String(f.comment ?? '').toLowerCase().includes(q) || String(f.reply ?? '').toLowerCase().includes(q)
    );
  });
  const rows = shown
    .map((f) => {
      const draft = feedbackReplyDrafts.get(f.orderId) ?? '';
      return `<li class="fb-item" data-fb="${escapeHtml(f.orderId)}">
        <p style="margin:.2rem 0"><strong>★ ${f.stars}</strong> ${escapeHtml(f.comment ?? '')}
          <span class="muted">· ${escapeHtml(new Date(f.createdAt).toLocaleString())}</span></p>
        ${f.reply ? `<p class="muted" style="margin:.1rem 0">↩ You: ${escapeHtml(f.reply)}</p>` : `
        <div class="row">
          <input aria-label="Reply to rating ${short(f.orderId)}" type="text" data-fb-reply-draft="${escapeHtml(f.orderId)}" value="${escapeHtml(draft)}" maxlength="300" placeholder="Reply to this review…">
          <button type="button" class="ghost" data-fb-reply="${escapeHtml(f.orderId)}" aria-label="Send reply to ${short(f.orderId)}">Reply</button>
        </div>`}
      </li>`;
    })
    .join('');
  // Swiggy's ratings screen: performance window, then the low/top item split.
  const { low: lowDishes, top: topDishes } = splitDishRatings(dishRatings, 3);
  const performance = `
    <h3 style="margin:1rem 0 .4rem;font-size:.95rem">Your Performance</h3>
    <div class="row" style="gap:.4rem;flex-wrap:wrap" role="group" aria-label="Rating range">
      ${RATING_RANGES.map(
        (r) =>
          `<button type="button" class="lane-chip${ratingRange === r.id ? ' is-on' : ''}" data-rating-range="${r.id}" aria-pressed="${ratingRange === r.id}">${r.label}</button>`,
      ).join('')}
    </div>
    <div class="row" style="gap:1.5rem;align-items:flex-start;margin-top:.6rem">
      <div style="flex:1">
        <p style="margin:0 0 .3rem;font-weight:600;font-size:.85rem">Low rated items</p>
        ${
          lowDishes.length
            ? lowDishes
                .map(
                  (d) =>
                    `<p class="muted" style="margin:.1rem 0;font-size:.8rem">★ ${(d.avg ?? 0).toFixed(1)} ${escapeHtml(d.name ?? '')}</p>`,
                )
                .join('')
            : '<p class="muted" style="margin:.1rem 0;font-size:.8rem">Nothing rated yet</p>'
        }
      </div>
      <div style="flex:1">
        <p style="margin:0 0 .3rem;font-weight:600;font-size:.85rem">Top rated items</p>
        ${
          topDishes.length
            ? topDishes
                .map(
                  (d) =>
                    `<p class="muted" style="margin:.1rem 0;font-size:.8rem">★ ${(d.avg ?? 0).toFixed(1)} ${escapeHtml(d.name ?? '')}</p>`,
                )
                .join('')
            : '<p class="muted" style="margin:.1rem 0;font-size:.8rem">Nothing rated yet</p>'
        }
      </div>
    </div>`;
  return `
    <section class="card" id="feedback-section">
      <h2 style="margin:0 0 .3rem;font-size:1rem">Feedback${
        feedbackRating ? ` · ★ ${feedbackRating.average.toFixed(1)} (${feedbackRating.count})` : ''
      }</h2>
      ${performance}
      ${feedbackLoadError ? `<p class="muted">${escapeHtml(feedbackLoadError)}</p>` : ''}
      ${feedbackActionError ? `<p class="status-error" role="alert">${escapeHtml(feedbackActionError)}</p>` : ''}
      <div class="row" style="margin:.4rem 0">
        <input aria-label="Search feedback" type="search" id="feedback-q" placeholder="Search comments and replies…" value="${escapeHtml(feedbackQuery)}" style="max-width:16rem">
        ${[0, 1, 2, 3, 4, 5]
          .map(
            (s) =>
              `<button type="button" class="ghost fb-star${feedbackStars === s ? ' is-on' : ''}" data-fb-star="${s}" aria-pressed="${feedbackStars === s}">${s === 0 ? 'All' : `★${s}`}</button>`,
          )
          .join('')}
      </div>
      ${shown.length ? `<ul class="fb-list">${rows}</ul>` : '<p class="muted">No feedback matches this filter</p>'}
      ${
        dishRatings.length
          ? `<details class="bill"><summary>Dish ratings · what diners rate per dish</summary>
              <ul class="fb-list">${dishRatings
                .map(
                  (d) =>
                    `<li><span class="dish-name">${escapeHtml(d.name ?? short(d.productId))}</span><span class="muted">★ ${d.avg.toFixed(1)} · ${d.orders} rated unit${d.orders === 1 ? '' : 's'}</span></li>`,
                )
                .join('')}</ul>
              <p class="muted" style="font-size:.85rem">Derived from recent rated orders — Faltu rates the order, dishes inherit its stars by units.</p>
            </details>`
          : ''
      }
    </section>`;
}

/** Suggestion chips (shot-8): one tap → ask. Ordered by partner frequency. */
const SPARK_SUGGESTIONS = [
  'How were sales this week?',
  'What is my best seller?',
  'How are my ratings?',
  'Were there many cancellations?',
];

/** Weekly settlement summaries returned by the payout API. */
function renderFinance(): string {
  if (String(me?.role ?? '') !== 'partner') return '';
  if (!settlementsPayeeId || settlementsPayeeId !== String(me?.sub ?? '')) {
    return '<section class="card" id="finance-section"><h2>Finance</h2><p class="muted">Statements have not loaded for this account. This is not a zero balance.</p><button type="button" class="ghost" id="finance-retry">Retry finance sync</button></section>';
  }
  const loadNotice = settlementsLoadError
    ? `<div class="partner-sync-warning" role="alert">
        <strong>Settlement data could not be refreshed.</strong>
        <p>${escapeHtml(settlementsLoadError)}${settlements.length ? ' Showing the last confirmed data.' : ''}</p>
        <button type="button" class="ghost" id="finance-retry"${loading ? ' disabled' : ''}>Retry finance sync</button>
      </div>`
    : '';
  const body = settlements.length
    ? `<p class="muted">Account-wide weekly statements (up to six). Net payable is not proof of bank credit. Individual order refunds and itemised fee/tax adjustments are not available in this view; contact support for discrepancies.</p>
      <table><thead><tr><th scope="col">Week</th><th scope="col">Orders</th><th scope="col">Gross</th><th scope="col">Deductions</th><th scope="col">Net payable</th><th scope="col">Statement</th><th scope="col">Payout record</th></tr></thead><tbody>
      ${settlements.map((w) => `<tr>
        <td>${escapeHtml(w.week)}</td>
        <td>${statementOrderCount(w.orderCount)}</td>
        <td>${paisa(w.grossPaisa)}</td>
        <td>${paisa(w.deductionsPaisa)}</td>
        <td><strong>${paisa(w.netPaisa)}</strong></td>
        <td><span class="badge">${escapeHtml(settlementRecordLabel(w.status))}</span></td>
        <td>${escapeHtml(payoutRecordLabel(w.payout?.status))}</td>
      </tr>`).join('')}
    </tbody></table>`
    : settlementsLoadError
      ? '<p class="muted">Settlement information is unavailable until the sync succeeds. Do not treat this as a zero balance.</p>'
      : '<p class="muted">No settlement statements were returned for this account. This is not confirmation that no payout is due.</p>';
  return `<section class="card" id="finance-section"><h2 style="margin:0 0 .3rem;font-size:1rem">Finance</h2>${loadNotice}${body}</section>`;
}

function runSupportAction<T>(
  action: () => Promise<T>,
  successMessage: string,
  onSuccess: (result: T) => void,
): void {
  if (loading) return;
  const actor = me?.sub;
  const outlet = me?.storeId;
  const current = () => actor === me?.sub && outlet === me?.storeId;
  loading = true;
  render();
  let statusMessage = successMessage;
  void action()
    .then((result) => {
      if (current()) onSuccess(result);
    })
    .catch((error) => {
      statusMessage = friendlyError(error);
    })
    .finally(() => {
      loading = false;
      render();
      if (current()) setStatus(statusMessage);
    });
}

/** Store-scoped support inbox; writes use the same API methods as mobile. */
function renderComplaints(): string {
  const role = String(me?.role ?? '');
  if (!me || !INTAKE_ROLES.has(role) || !me.storeId) return '';

  const openCount = supportCases.filter((c) => c.status === 'OPEN').length;
  const resolvedCount = supportCases.filter((c) => c.status === 'RESOLVED').length;
  const closedCount = supportCases.filter((c) => c.status === 'CLOSED').length;
  const topic = getPartnerSupportTopic(supportNewTopic) ?? PARTNER_SUPPORT_TOPICS[0];
  const query = supportCaseSearch.trim().toLowerCase();
  const matchingCases = [...supportCases]
    .filter((c) => supportCaseFilter === 'all' || c.status.toLowerCase() === supportCaseFilter)
    .filter((c) => {
      if (!query) return true;
      const messagesText = (c.messages ?? []).map((message) => message.body).join(' ');
      return [c.subject, c.id, c.intent, messagesText].some((value) => String(value ?? '').toLowerCase().includes(query));
    })
    .sort((a, b) => Date.parse(String(b.updatedAt ?? b.createdAt)) - Date.parse(String(a.updatedAt ?? a.createdAt)));
  const loadBanner = supportCasesLoadError
    ? `<div class="partner-sync-warning" role="alert">
        <strong>Support cases could not be refreshed.</strong>
        <p>${escapeHtml(supportCasesLoadError)}${supportCases.length ? ' Showing the last confirmed cases for this outlet.' : ''}</p>
        <button type="button" class="ghost" id="support-retry"${loading ? ' disabled' : ''}>Retry support sync</button>
      </div>`
    : '';
  const rows = matchingCases.length
    ? matchingCases.slice(0, 12).map((c) => {
        const id = String(c.id);
        const safeId = escapeHtml(id);
        const allMessages = c.messages ?? [];
        const visibleMessages = allMessages.slice(-5);
        const messages = visibleMessages.map((message) => `
          <li class="support-message">
            <span class="support-message-meta">${escapeHtml(message.authorRole)} · ${escapeHtml(String(message.createdAt ?? '').slice(0, 16).replace('T', ' '))}</span>
            <p>${escapeHtml(message.body)}</p>
          </li>`).join('');
        const reply = c.status === 'OPEN'
          ? `<div class="support-reply">
              <label for="support-reply-${safeId}">Reply to this case</label>
              <textarea id="support-reply-${safeId}" data-support-reply="${safeId}" rows="2" maxlength="1000" placeholder="Write a clear update…" ${loading ? 'disabled' : ''}>${escapeHtml(supportReplyDrafts.get(id) ?? '')}</textarea>
              <div class="row">
                <button type="button" data-support-send="${safeId}"${loading ? ' disabled' : ''}>Send reply</button>
                <button type="button" class="ghost" data-support-resolve="${safeId}"${loading ? ' disabled' : ''}>Resolve case</button>
              </div>
            </div>`
          : `<p class="muted support-case-closed">This case is ${escapeHtml(c.status.toLowerCase())}.${c.resolvedAt ? ` Resolved ${escapeHtml(String(c.resolvedAt).slice(0, 10))}.` : ''}</p>`;
        const olderMessages = allMessages.length > visibleMessages.length
          ? `<li class="support-message-meta">Showing the latest ${visibleMessages.length} of ${allMessages.length} messages.</li>`
          : '';
        return `
          <article class="support-case">
            <div class="row support-case-heading">
              <div class="support-case-title">
                <strong>${escapeHtml(c.subject)}</strong>
                <p class="muted support-case-meta">#${escapeHtml(short(id))} · ${escapeHtml(c.intent)} · Opened ${escapeHtml(String(c.createdAt ?? '').slice(0, 10))} · Updated ${escapeHtml(String(c.updatedAt ?? c.createdAt ?? '').slice(0, 10))}</p>
              </div>
              <span class="badge ${c.status === 'OPEN' ? 'status-warning' : c.status === 'RESOLVED' ? 'status-success' : ''}">${escapeHtml(c.status)}</span>
            </div>
            <ul class="support-messages">${messages || '<li class="muted">No messages on this case yet.</li>'}${olderMessages}</ul>
            ${reply}
          </article>`;
      }).join('')
    : supportCasesLoadError && supportCases.length === 0
      ? ''
      : supportCases.length
        ? '<p class="muted">No support cases match this search or status filter.</p>'
        : '<p class="muted">No support cases yet. Choose a topic below to open your first case.</p>';

  return `
    <section class="card" id="support-section">
      <div class="row support-inbox-heading">
        <div>
          <h2 style="margin:0 0 .2rem;font-size:1rem">Help centre &amp; support</h2>
          <p class="muted" style="margin:0;font-size:.85rem">Store support cases · ${openCount} open · ${resolvedCount} resolved · ${closedCount} closed</p>
        </div>
      </div>
      ${loadBanner}
      <div class="support-case-toolbar">
        <label for="support-case-search">Search support cases</label>
        <input id="support-case-search" type="search" value="${escapeHtml(supportCaseSearch)}" placeholder="Search subject, case ID or message…" maxlength="100">
        <div class="support-filter-row" role="group" aria-label="Filter support cases">
          ${([
            ['all', 'All', supportCases.length],
            ['open', 'Open', openCount],
            ['resolved', 'Resolved', resolvedCount],
            ['closed', 'Closed', closedCount],
          ] as const).map(([filter, label, count]) =>
            `<button type="button" class="lane-chip support-filter${supportCaseFilter === filter ? ' is-on' : ''}" data-support-filter="${filter}" aria-pressed="${supportCaseFilter === filter}">${label} · ${count}</button>`,
          ).join('')}
        </div>
      </div>
      <div class="support-case-list">${rows}</div>
      <div class="support-new-case">
        <h3>Open a support case</h3>
        <p class="muted">Choose the closest topic so the support team can understand your request. A case is created only after you submit it.</p>
        <div class="support-topic-grid" role="group" aria-label="Support topic">
          ${PARTNER_SUPPORT_TOPICS.map((item) => `
            <button type="button" class="support-topic${supportNewTopic === item.id ? ' is-on' : ''}" data-support-topic="${item.id}" aria-pressed="${supportNewTopic === item.id}">
              <strong>${escapeHtml(item.label)}</strong>
              <span>${escapeHtml(item.guidance)}</span>
            </button>`).join('')}
        </div>
        <p class="support-topic-guidance">${escapeHtml(topic.guidance)}</p>
        <label for="support-new-subject">Brief subject</label>
        <input id="support-new-subject" value="${escapeHtml(supportNewSubject)}" maxlength="100" placeholder="e.g. Order cancelled unexpectedly"${loading ? ' disabled' : ''}>
        <label for="support-new-message">Describe what happened</label>
        <textarea id="support-new-message" rows="3" maxlength="1800" placeholder="Add the relevant reference and the steps you already tried. Do not include passwords, OTPs, UPI PINs or bank details."${loading ? ' disabled' : ''}>${escapeHtml(supportNewMessage)}</textarea>
        <button type="button" id="support-create"${loading ? ' disabled' : ''}>Open support case</button>
      </div>
    </section>`;
}

function renderSpark(): string {
  // Kitchen reads no KPI signal — hide the card instead of a 403 it cannot use.
  if (String(me?.role ?? '') === 'kitchen') return '';
  return `
    <section class="card" id="spark-section">
      <h2 style="margin:0 0 .3rem;font-size:1rem">Spark<span class="muted" style="font-weight:400"> · ask about your store</span></h2>
      <div class="row" style="margin:.4rem 0;flex-wrap:wrap">
        ${SPARK_SUGGESTIONS.map((s) => `<button type="button" class="ghost spark-chip" data-spark-q="${escapeHtml(s)}">${escapeHtml(s)}</button>`).join(' ')}
      </div>
      <div class="row" style="margin:.4rem 0">
        <input aria-label="Ask Spark" type="text" id="spark-q" placeholder="e.g. how were sales this week? top dish? rating?" value="${escapeHtml(sparkQ)}" maxlength="300" style="max-width:24rem">
        <button type="button" id="spark-ask" ${sparkBusy ? 'disabled' : ''}>Ask</button>
      </div>
      ${sparkError ? `<p class="status-error" role="alert">${escapeHtml(sparkError)}</p>` : ''}
      ${sparkAnswer ? `<p style="margin:.3rem 0" aria-live="polite">${escapeHtml(sparkAnswer)}</p>` : ''}
      <p class="muted" style="margin:.1rem 0 0">Answers only use your store's real data — sales vs the previous week, ratings, and best sellers.</p>
    </section>`;
}

function renderNotifications() {
  const unread = notifications.filter((n) => !n.read).length;
  const body = notifications.length
    ? notifications
        .map((n) => `<tr class="${n.read ? '' : 'unread'}">
            <td class="muted">${escapeHtml(n.title)}</td>
            <td class="muted">${escapeHtml(n.body)}</td>
            <td>${n.read ? '' : `<button type="button" class="ghost" data-markread="${n.id}">Mark read</button>`}</td>
          </tr>`)
        .join('')
    : '<tr><td colspan="3" class="muted">No notifications</td></tr>';
  return `
    <section class="card" id="notifications-section">
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:.4rem">
        <h2 style="margin:0;font-size:1rem">Notifications (${notifications.length})</h2>
        ${unread ? `<button type="button" class="ghost" id="markall">Mark all read</button>` : ''}
      </div>
      <table>
        <thead><tr><th scope="col">Title</th><th scope="col">Body</th><th scope="col">Actions</th></tr></thead>
        <tbody>${body}</tbody>
      </table>
    </section>`;
}

/** Not a restaurant role: signpost instead of the board (its buttons would all 403). */
function renderRoleNotice() {
  const role = String(me?.role ?? 'unknown');
  return `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Not a restaurant console role</h2>
      <p class="muted" style="margin:0">
        Signed in as <span class="badge">${escapeHtml(role)}</span>. This console serves
        <code>kitchen</code>, <code>partner</code>, <code>manager</code>, and <code>admin</code> tokens.
      </p>
    </section>`;
}

/**
 * Faltu phone-first partner sign-in: phone -> OTP -> session.
 * A phone with no restaurant yet is offered the registration form.
 */
/** Swiggy's rating ranges + the low/top split (partner app, measured 2026-10-21). */
const RATING_RANGES = [
  { id: 'week', label: 'This week' },
  { id: 'lastweek', label: 'Last week' },
  { id: 'month', label: 'This month' },
] as const;

/** Lowest / highest rated dishes, Swiggy-style. */
function splitDishRatings(
  dishes: { productId: string; name: string | null; avg: number | null; orders: number }[],
  limit = 3,
): { low: typeof dishes; top: typeof dishes } {
  const rated = dishes.filter((d) => typeof d.avg === 'number' && d.avg > 0);
  const sorted = [...rated].sort((a, b) => (a.avg ?? 0) - (b.avg ?? 0));
  return { low: sorted.slice(0, limit), top: sorted.slice(-limit).reverse() };
}

/** Faltu partner-console navigation is resolved from the sections available to the current role. */
/** Business views available in the Faltu partner console. */
const BUSINESS_TABS = [
  { id: 'sales', label: 'Sales' },
  { id: 'feedback', label: 'Feedback' },
  { id: 'customers', label: 'Customers' },
] as const;

/** Faltu partner onboarding steps, shared by the web sign-in surface. */
const AUTH_STEPS = [
  { step: 'STEP 1', title: 'Sign in with your phone number' },
  { step: 'STEP 2', title: 'Verify the OTP we text you' },
  { step: 'STEP 3', title: 'Enter your restaurant details' },
] as const;
const AUTH_DOCUMENTS = [
  'FSSAI License copy',
  'Your Restaurant menu',
  'Bank details',
  'GSTIN',
  'PAN card copy',
] as const;

function renderAuthCard(): string {
  if (token && me) {
    return `
      <section class="card">
        <p class="muted" style="margin:0">
          Signed in as <span class="badge">${escapeHtml(String(me.role))}</span>
          ${me.storeId ? `· store <code>${escapeHtml(String(me.storeId))}</code>` : ''}
        </p>
        <div class="row">
          <button type="button" id="signout" class="ghost">Sign out</button>
        </div>
      </section>`;
  }
  const policy = authPolicy
    ? `<p class="muted">${authPolicy.otpLength}-digit code · expires in ${Math.round(authPolicy.expiresIn / 60)} min · ${authPolicy.remainingAttempts} attempt(s) left</p>`
    : '';
  // Faltu's phone-first sign-in: branded introduction, form, steps and documents.
  const shell = (card: string) => `
    <div class="auth-shell">
      <div class="auth-brand">
        <p class="auth-wordmark">PARTNER WITH FALTU</p>
        <span class="auth-rule"></span>
        <h2 class="auth-headline">Grow your restaurant online</h2>
        <p class="auth-subheadline">Reach customers far away from you</p>
      </div>
      ${card}
      <div class="auth-steps">
        <p class="auth-kicker">In just 3 easy steps</p>
        <p class="auth-steps-title">Get your restaurant live in minutes!</p>
        ${AUTH_STEPS.map(
          (st) => `<div class="auth-step">
            <span class="auth-step-dot"></span>
            <span>
              <span class="auth-step-label">${st.step}</span>
              <span class="auth-step-text">${escapeHtml(st.title)}</span>
            </span>
          </div>`,
        ).join('')}
      </div>
      <div class="auth-docs">
        <p class="auth-kicker">For an easy form filling process, you can keep these documents handy.</p>
        ${AUTH_DOCUMENTS.map((d) => `<p class="auth-doc"><span class="auth-doc-dot">•</span>${escapeHtml(d)}</p>`).join('')}
      </div>
    </div>`;

  if (authStage === 'otp') {
    return shell(`
      <section class="card auth-card">
        <h2 class="auth-card-title">Enter the OTP</h2>
        <p class="auth-helper">We texted a ${authPolicy?.otpLength ?? 6}-digit code to ${escapeHtml(authPhone)}</p>
        ${policy}
        <label class="sr-only" for="authCode">OTP code</label>
        <input class="auth-input" id="authCode" inputmode="numeric" autocomplete="one-time-code" value="${escapeHtml(authCode)}" />
        ${authError ? `<p class="auth-error" role="alert">${escapeHtml(authError)}</p>` : ''}
        <button type="button" class="auth-cta" id="authVerify" ${authBusy ? 'disabled' : ''}>Verify &amp; sign in</button>
        <p class="auth-links">
          <button type="button" class="auth-link" id="authResend">Resend OTP</button>
          <button type="button" class="auth-link" id="authBack">Change number</button>
        </p>
        <p class="auth-terms">By logging in, I agree to Faltu's <a href="#terms" class="auth-terms-link">terms &amp; conditions</a></p>
      </section>`);
  }
  if (authStage === 'register') {
    return shell(`
      <section class="card auth-card">
        <h2 class="auth-card-title">Register your restaurant</h2>
        <p class="auth-helper">${escapeHtml(authPhone)} has no restaurant yet. It starts closed until an admin approves it.</p>
        <label class="sr-only" for="authName">Your name</label>
        <input class="auth-input" id="authName" autocomplete="name" placeholder="Your name" value="${escapeHtml(authName)}" />
        <label class="sr-only" for="authRestaurant">Restaurant name</label>
        <input class="auth-input" id="authRestaurant" placeholder="Restaurant name" value="${escapeHtml(authRestaurant)}" />
        <label class="sr-only" for="authLocation">Location</label>
        <input class="auth-input" id="authLocation" placeholder="Location" value="${escapeHtml(authLocation)}" />
        <label class="sr-only" for="authCuisine">Cuisine</label>
        <input class="auth-input" id="authCuisine" placeholder="Cuisine" value="${escapeHtml(authCuisine)}" />
        ${authError ? `<p class="auth-error" role="alert">${escapeHtml(authError)}</p>` : ''}
        <button type="button" class="auth-cta" id="authRegister" ${authBusy ? 'disabled' : ''}>Send OTP</button>
        <p class="auth-links">
          <button type="button" class="auth-link" id="authBack">Back</button>
        </p>
        <p class="auth-terms">By logging in, I agree to Faltu's <a href="#terms" class="auth-terms-link">terms &amp; conditions</a></p>
      </section>`);
  }
  const canContinue = /^\+?\d{10,15}$/.test(authPhone.replace(/[\s()-]/g, '').trim());
  return shell(`
    <section class="card auth-card">
      <h2 class="auth-card-title">Get Started</h2>
      <p class="auth-helper">Enter a mobile number to continue</p>
      <label class="sr-only" for="authPhone">Registered phone number</label>
      <div class="row"><span aria-hidden="true">+91</span>
        <input class="auth-input" id="authPhone" inputmode="tel" autocomplete="tel" maxlength="10" placeholder="9876543210" value="${escapeHtml(authPhone)}" />
      </div>
      ${authError ? `<p class="auth-error" role="alert">${escapeHtml(authError)}</p>` : ''}
      <button type="button" class="auth-cta" id="authSend" ${authBusy || !canContinue ? 'disabled' : ''}>Continue</button>
      <p class="auth-terms">By logging in, I agree to Faltu's <a href="#terms" class="auth-terms-link">terms &amp; conditions</a></p>
    </section>`);
}

let partnerSectionObserver: IntersectionObserver | null = null;

/** Keep section navigation honest as role-gated cards appear/disappear on render. */
function bindPartnerNavigation(): void {
  partnerSectionObserver?.disconnect();
  partnerSectionObserver = null;
  const nav = document.querySelector<HTMLElement>('.side-nav');
  if (!nav) return;
  if (!me || !CONSOLE_ROLES.has(String(me.role))) {
    nav.hidden = true;
    nav.replaceChildren();
    return;
  }

  const availableTargets = new Set(
    Array.from(document.querySelectorAll<HTMLElement>('.console-main [id]')).map((section) => section.id),
  );
  // Kitchen staff can run orders but do not have owner business-report access.
  if (String(me.role) === 'kitchen') availableTargets.delete('owner-hub');
  const items = resolvePartnerNavigationItems(availableTargets);
  nav.innerHTML = items
    .map((item) => `<a href="#${item.target}">${escapeHtml(item.label)}</a>`)
    .join('');
  nav.hidden = items.length === 0;

  const links = Array.from(nav.querySelectorAll<HTMLAnchorElement>('a[href^="#"]'));
  const setCurrent = (target: string): void => {
    for (const link of links) {
      if (link.hash === `#${target}`) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    }
  };
  for (const link of links) {
    bindEvent(link, 'click', () => setCurrent(link.hash.slice(1)));
  }

  const sections = items
    .map((item) => document.getElementById(item.target))
    .filter((section): section is HTMLElement => section instanceof HTMLElement);
  if (sections.length && typeof IntersectionObserver !== 'undefined') {
    const visible = new Set<HTMLElement>();
    partnerSectionObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const section = entry.target as HTMLElement;
          if (entry.isIntersecting) visible.add(section);
          else visible.delete(section);
        }
        const current = [...visible].sort(
          (left, right) => left.getBoundingClientRect().top - right.getBoundingClientRect().top,
        )[0];
        if (current) setCurrent(current.id);
      },
      { rootMargin: '-12% 0px -72% 0px', threshold: 0 },
    );
    sections.forEach((section) => partnerSectionObserver?.observe(section));
  }

  const rawHash = window.location.hash.slice(1);
  let hashTarget = '';
  try {
    hashTarget = decodeURIComponent(rawHash);
  } catch {
    // Ignore malformed external fragments; the section observer remains active.
  }
  if (availableTargets.has(hashTarget)) setCurrent(hashTarget);
}

function render() {
  const themeLabel = document.documentElement.classList.contains('dark') ? 'Light mode' : 'Dark mode';
  root!.innerHTML = `
    <a class="skip-link" href="#restaurant-main">Skip to content</a>
    <main class="wrap" id="restaurant-main" tabindex="-1" aria-busy="${loading}">
      <h1>Faltu Partner</h1>
      <p class="muted">Partner console · ${escapeHtml(API_BASE)} · <code>pnpm mint-token kitchen|partner|manager|admin</code>
        <span class="badge" id="live" role="status">${wsLive ? 'LIVE' : 'SYNCING'}</span>
        <button type="button" class="ghost" id="themeToggle" aria-label="${themeLabel} — toggle theme">${themeLabel}</button>
        <button type="button" class="ghost" id="alertToggle" aria-pressed="${muted}" aria-label="New-order alert sound">${muted ? 'Alerts muted' : 'Alerts on'}</button>
      </p>

      ${renderAuthCard()}
      ${outletSyncError && me && (String(me.role) === 'partner' || String(me.role) === 'admin')
        ? `<p class="partner-outlet-warning" role="alert" aria-live="assertive">${escapeHtml(outletSyncError)} <button type="button" class="ghost" id="retry-outlets">Retry outlet sync</button></p>`
        : ''}
      ${ordersSyncError && me && CONSOLE_ROLES.has(String(me.role))
        ? `<p class="partner-sync-warning" role="alert" aria-live="assertive">${escapeHtml(ordersSyncError)} <button type="button" class="ghost" id="retry-orders">Refresh orders</button></p>`
        : ''}

      ${renderScopeHeader()}
      ${renderBusinessCard()}
      ${renderScopePicker()}

      <section class="card">
        <details>
          <summary>Dev sign-in (paste a staff JWT)</summary>
          <label for="token">Staff JWT</label>
          <textarea id="token" rows="2">${escapeHtml(tokenDraft)}</textarea>
          <div class="row">
            <button type="button" id="save">Save &amp; load</button>
            <button type="button" id="reload" class="ghost">Reload</button>
          </div>
        </details>
        ${me ? `<p class="muted">role <span class="badge">${escapeHtml(me.role)}</span> store <code>${escapeHtml(String(me.storeId ?? '—'))}</code></p>` : ''}
      </section>

      <div class="console-layout">
        ${
          me && !CONSOLE_ROLES.has(String(me.role))
            ? `<div class="console-main">${renderRoleNotice()}</div>`
            : `<nav class="side-nav" aria-label="Restaurant sections"></nav>
        <div class="console-main">${renderBoard() + renderIntake() + renderOutlets() + renderMenu() + renderOwnerHub() + renderFeedback() + renderFinance() + renderComplaints() + renderSpark() + renderNotifications() + renderGrow()}</div>`
        }
      </div>
    </main>
  `;

  bindPartnerNavigation();

  bindEvent(document.querySelector('#token'), 'input', () => {
    tokenDraft = (document.querySelector('#token') as HTMLTextAreaElement).value;
  });
  bindEvent(document.querySelector('#retry-outlets'), 'click', () => {
    void refresh().catch((e) => setStatus(friendlyError(e)));
  });
  bindEvent(document.querySelector('#retry-orders'), 'click', () => {
    void refresh().catch((e) => setStatus(friendlyError(e)));
  });
  // Sign-in card: phone -> OTP -> session.
  bindEvent(document.querySelector('#authPhone'), 'input', () => {
    authPhone = (document.querySelector('#authPhone') as HTMLInputElement).value;
  });
  bindEvent(document.querySelector('#authCode'), 'input', () => {
    authCode = (document.querySelector('#authCode') as HTMLInputElement).value;
  });
  bindEvent(document.querySelector('#authName'), 'input', () => {
    authName = (document.querySelector('#authName') as HTMLInputElement).value;
  });
  bindEvent(document.querySelector('#authRestaurant'), 'input', () => {
    authRestaurant = (document.querySelector('#authRestaurant') as HTMLInputElement).value;
  });
  bindEvent(document.querySelector('#authLocation'), 'input', () => {
    authLocation = (document.querySelector('#authLocation') as HTMLInputElement).value;
  });
  bindEvent(document.querySelector('#authCuisine'), 'input', () => {
    authCuisine = (document.querySelector('#authCuisine') as HTMLInputElement).value;
  });
  bindEvent(document.querySelector('#authSend'), 'click', () => {
    authBusy = true;
    authError = '';
    render();
    void requestPartnerOtp(API_BASE, authPhone)
      .then((policy) => {
        authPolicy = policy;
        authStage = 'otp';
        setStatus('OTP sent');
      })
      .catch((e) => {
        // No restaurant for this phone yet — offer the registration form.
        if (e instanceof ApiError && e.code === 'PARTNER_NOT_REGISTERED') {
          authStage = 'register';
          authError = 'No restaurant on this number yet — register it.';
        } else {
          authError = friendlyError(e);
        }
      })
      .finally(() => {
        authBusy = false;
        render();
      });
  });
  bindEvent(document.querySelector('#authRegister'), 'click', () => {
    authBusy = true;
    authError = '';
    render();
    void registerPartner(API_BASE, {
      name: authName,
      phone: authPhone,
      restaurantName: authRestaurant,
      location: authLocation,
      cuisine: authCuisine,
    })
      .then((policy) => {
        authPolicy = policy;
        authStage = 'otp';
        setStatus('OTP sent');
      })
      .catch((e) => {
        authError = friendlyError(e);
      })
      .finally(() => {
        authBusy = false;
        render();
      });
  });
  bindEvent(document.querySelector('#authResend'), 'click', () => {
    authBusy = true;
    authError = '';
    render();
    void requestPartnerOtp(API_BASE, authPhone)
      .then((policy) => {
        authPolicy = policy;
        setStatus('OTP resent');
      })
      .catch((e) => {
        authError = friendlyError(e);
      })
      .finally(() => {
        authBusy = false;
        render();
      });
  });
  bindEvent(document.querySelector('#authVerify'), 'click', () => {
    authBusy = true;
    authError = '';
    render();
    void verifyPartnerOtp(API_BASE, authPhone, authCode)
      .then((session) => {
        invalidateOrdersRefresh();
        token = session.token;
        refreshToken = session.refreshToken;
        tokenDraft = session.token;
        authStage = 'phone';
        authCode = '';
        authError = '';
        restartOpsSocket();
        return refresh();
      })
      .then(() => setStatus('Signed in'))
      .catch((e) => {
        authError = friendlyError(e);
      })
      .finally(() => {
        authBusy = false;
        render();
      });
  });
  bindEvent(document.querySelector('#authBack'), 'click', () => {
    authStage = 'phone';
    authError = '';
    authCode = '';
    render();
  });
  bindEvent(document.querySelector('#signout'), 'click', () => {
    invalidateOrdersRefresh();
    render();
    void endPartnerSession(API_BASE, token, refreshToken).then(() => {
      menuRequestId += 1;
      menuProducts = [];
      menuProductsScopeKey = '';
      menuLoadError = '';
      menuAddons.clear();
      closeMenuEditor();
      token = '';
      refreshToken = '';
      tokenDraft = '';
      me = null;
      store = null;
      supportCases = [];
      supportCasesLoadError = '';
      supportCasesScopeKey = '';
      supportReplyDrafts.clear();
      supportNewSubject = '';
      supportNewMessage = '';
      orders = [];
      notifications = [];
      clearLegacyAuthStorage();
      restartOpsSocket();
      render();
      setStatus('Signed out');
    });
  });
  document.querySelectorAll('[data-prep]').forEach((el) => {
    bindEvent(el, 'input', () => {
      prepDrafts.set((el as HTMLElement).dataset['prep']!, (el as HTMLInputElement).value);
    });
  });
  bindEvent(document.querySelector('#save'), 'click', () => {
    invalidateOrdersRefresh();
    token = (document.querySelector('#token') as HTMLTextAreaElement).value.trim();
    tokenDraft = token;
    // A pasted dev token is its own session — drop the OTP refresh token.
    refreshToken = '';
    restartOpsSocket();
    void refresh().then(() => setStatus('Loaded')).catch((e) => setStatus(friendlyError(e)));
  });
  bindEvent(document.querySelector('#reload'), 'click', () => {
    void refresh().then(() => setStatus('Reloaded')).catch((e) => setStatus(friendlyError(e)));
  });
  // Swiggy scope picker: tick the outlets for the board, then apply.
  bindEvent(document.querySelector('#scope-picker'), 'click', () => {
    document.querySelector('#scope-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  bindEvent(document.querySelector('#scope-all'), 'click', () => {
    document.querySelectorAll<HTMLInputElement>('[data-scope-store]').forEach((el) => {
      el.checked = true;
    });
  });
  bindEvent(document.querySelector('#scope-apply'), 'click', () => {
    const picked = [...document.querySelectorAll<HTMLInputElement>('[data-scope-store]')]
      .filter((el) => el.checked)
      .map((el) => el.dataset['scopeStore'] ?? '');
    outletScope = picked.length === myStores.length ? [] : picked;
    business = null;
    void refresh().then(() => setStatus(`Board scope: ${outletScope.length || myStores.length} outlets`));
  });
  // Business card range (Today / 7 days / 30 days) — same window as the Hub.
  // Business card view (Sales | Feedback | Customers).
  document.querySelectorAll('[data-business-tab]').forEach((el) => {
    bindEvent(el, 'click', () => {
      const t = (el as HTMLElement).dataset['businessTab'];
      if (t === 'sales' || t === 'feedback' || t === 'customers') {
        businessTab = t;
        render();
      }
    });
  });
  // Ratings screen range (This week / Last week / This month).
  document.querySelectorAll('[data-rating-range]').forEach((el) => {
    bindEvent(el, 'click', () => {
      const r = (el as HTMLElement).dataset['ratingRange'];
      if (r === 'week' || r === 'lastweek' || r === 'month') {
        ratingRange = r;
        render();
      }
    });
  });
  document.querySelectorAll('[data-report-days]').forEach((el) => {
    bindEvent(el, 'click', () => {
      const d = Number((el as HTMLElement).dataset['reportDays'] ?? '7');
      if (!Number.isFinite(d) || d < 1 || d > 30) return;
      reportDays = d;
      business = null;
      storeReport = null;
      storeMetrics = null;
      ownerReportKey = '';
      render();
      void refresh().catch((e) => setStatus(friendlyError(e)));
    });
  });
  bindEvent(document.querySelector('#see-business'), 'click', () => {
    document.querySelector('#owner-hub')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  bindEvent(document.querySelector('#markall'), 'click', () => {
    loading = true;
    render();
    void client()
      .markAllNotificationsRead()
      .then(() => refresh())
      .then(() => { loading = false; render(); setStatus('All marked read'); })
      .catch(actionFailed);
  });
  bindEvent(document.querySelector('#themeToggle'), 'click', () => {
    const dark = document.documentElement.classList.toggle('dark');
    try { localStorage.setItem('faltu_restaurant_theme', dark ? 'dark' : 'light'); } catch { /* private mode */ }
    render();
  });
  bindEvent(document.querySelector('#alertToggle'), 'click', () => {
    muted = !muted;
    try { localStorage.setItem(ALERTS_KEY, muted ? 'off' : 'on'); } catch { /* private mode */ }
    render();
    setStatus(muted ? 'Order alerts muted' : 'Order alerts on');
  });
  document.querySelectorAll('[data-expand]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['expand']!;
      const o = orders.find((x) => String(x.id) === id);
      if (expandedIds.has(id)) {
        expandedIds.delete(id);
        const key = o ? detailKey(o) : null;
        if (key) riderLines.delete(key);
        render();
        return;
      }
      expandedIds.add(id);
      render();
      if (o) void riderLineFor(o);
    });
  });
  document.querySelectorAll('[data-rider-retry]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['riderRetry'];
      const o = orders.find((x) => String(x.id) === id);
      if (o) void riderLineFor(o);
    });
  });
  document.querySelectorAll('[data-tts]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['tts']!;
      const o = orders.find((x) => String(x.id) === id);
      if (o) ttsTicket(o);
    });
  });
  document.querySelectorAll('[data-lane]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      boardLane = ((btn as HTMLElement).dataset['lane'] ?? 'new') as BoardLane;
      render();
    });
  });
  document.querySelectorAll('[data-print]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['print']!;
      const o = orders.find((x) => String(x.id) === id);
      if (o) printTicket(o);
    });
  });
  document.querySelectorAll('[data-cta]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['cta']!;
      const to = (btn as HTMLElement).dataset['to']!;
      // render() rebuilds the inputs — read the typed KPT before it runs.
      const prep = prepMinutesFor(id);
      loading = true;
      render();
      void client()
        .transitionOrderStatus(id, to, prep)
        .then(() => refresh())
        .then(() => { loading = false; render(); setStatus(`Order ${to}`); })
        .catch((e) => {
          actionFailed(e);
          if (isStaleOrderVersion(e)) {
            // A stale CAS must refresh server truth, never replay the mutation.
            void refresh()
              .then(() => setStatus(
                ordersSyncError
                  ? 'Order changed elsewhere; refresh failed. Use Refresh before retrying.'
                  : 'Order refreshed — review its current status before acting again.',
              ))
              .catch(() => setStatus('Order changed elsewhere; refresh failed. Use Refresh before retrying.'));
          }
        });
    });
  });
  document.querySelectorAll('[data-ioos-start]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      ioosPick = { id: (btn as HTMLElement).dataset['ioosStart']!, selected: new Set() };
      render();
    });
  });
  document.querySelectorAll('[data-ioos-item]').forEach((box) => {
    bindEvent(box, 'change', () => {
      if (!ioosPick) return;
      const pid = (box as HTMLInputElement).dataset['ioosItem']!;
      if ((box as HTMLInputElement).checked) ioosPick.selected.add(pid);
      else ioosPick.selected.delete(pid);
    });
  });
  document.querySelectorAll('[data-ioos-cancel]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      ioosPick = null;
      render();
    });
  });
  document.querySelectorAll('[data-ioos-go]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['ioosGo']!;
      const items = [...(ioosPick?.selected ?? [])];
      if (items.length === 0) {
        setStatus('Tick the dishes you cannot cook first');
        return;
      }
      if (!confirm(`Refuse order ${short(id)} and 86 ${items.length} dish${items.length > 1 ? 'es' : ''}?`)) return;
      loading = true;
      ioosPick = null;
      render();
      void client()
        .merchantRejectOrder(id, { code: 'IOOS', productIds: items })
        .then(() => refresh())
        .then(() => { loading = false; render(); setStatus(`Refused ${short(id)}`); })
        .catch(actionFailed);
    });
  });
  document.querySelectorAll('[data-reject]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['reject']!;
      const code = (btn as HTMLElement).dataset['code']! as RejectCode;
      if (!confirm(`Refuse order ${short(id)} (${code})?`)) return;
      loading = true;
      render();
      void client()
        .merchantRejectOrder(id, { code })
        .then(() => refresh())
        .then(() => { loading = false; render(); setStatus(`Refused ${short(id)}`); })
        .catch(actionFailed);
    });
  });
  document.querySelectorAll('[data-mac]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['mac']!;
      const decision = (btn as HTMLElement).dataset['decision']! as 'confirm' | 'deny';
      if (!confirm(`${decision === 'confirm' ? 'Confirm the buyer cancel' : 'Keep the order'} for ${short(id)}?`)) return;
      loading = true;
      render();
      void client()
        .decideMerchantCancel(id, decision)
        .then(() => refresh())
        .then(() => { loading = false; render(); setStatus(decision === 'confirm' ? `Cancelled ${short(id)}` : `Kept ${short(id)}`); })
        .catch(actionFailed);
    });
  });
  document.querySelectorAll('[data-intake]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const to = (btn as HTMLElement).dataset['intake']!;
      const sid = String(me?.storeId ?? '');
      if (!sid) { setStatus('No store on token'); return; }
      loading = true;
      render();
      void client()
        .setStoreIntake(sid, to)
        .then(() => refresh())
        .then(() => { loading = false; render(); setStatus(`Intake ${to}`); })
        .catch(actionFailed);
    });
  });
  document.querySelectorAll('[data-rush-hour]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const sid = String(me?.storeId ?? '');
      if (!sid) { setStatus('No store on token'); return; }
      loading = true;
      render();
      void client()
        .patchStoreRushHour(sid)
        .then(() => refresh())
        .then(() => { loading = false; render(); setStatus('Rush hour toggled'); })
        .catch(actionFailed);
    });
  });
  // Zomato dish detail (Phase 3) — drafts persist across re-renders.
  document.querySelectorAll('[data-menu-draft]').forEach((el) => {
    const saveDraft = () => {
      const key = (el as HTMLElement).dataset['menuDraft']!;
      menuDrafts.set(key, (el as HTMLInputElement).value);
    };
    bindEvent(el, 'input', saveDraft);
    if (el instanceof HTMLSelectElement) bindEvent(el, 'change', saveDraft);
  });
  bindEvent(document.querySelector('#menu-search'), 'input', () => {
    menuSearch = (document.querySelector('#menu-search') as HTMLInputElement).value;
    render();
  });
  bindEvent(document.querySelector('#retry-menu'), 'click', () => {
    loading = true;
    render();
    void reloadMenu()
      .then(() => setStatus('Menu refreshed'))
      .catch((e) => setStatus(`Menu refresh failed: ${friendlyError(e)}`))
      .finally(() => {
        loading = false;
        render();
      });
  });
  document.querySelectorAll('[data-menu-edit]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const pid = (btn as HTMLElement).dataset['menuEdit']!;
      if (pid === menuEditId) { closeMenuEditor(); render(); return; }
      closeMenuEditor();
      menuEditId = pid;
      render();
      const sid = String(me?.storeId ?? '');
      void client()
        .listProductAddons(sid, pid)
        .then((a) => { if (menuEditId === pid) { menuAddons.set(pid, a); render(); } })
        .catch((e) => setStatus(friendlyError(e)));
    });
  });
  document.querySelectorAll('[data-menu-close]').forEach((btn) => {
    bindEvent(btn, 'click', () => { closeMenuEditor(); render(); });
  });
  document.querySelectorAll('[data-menu-save]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      void saveDish((btn as HTMLElement).dataset['menuSave']!).then(() => {}).catch(actionFailed);
    });
  });
  document.querySelectorAll('[data-addon-add]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      void addAddon((btn as HTMLElement).dataset['addonAdd']!).then(() => {}).catch(actionFailed);
    });
  });
  // Zomato parity: variants + category timings.
  document.querySelectorAll('[data-variant-add]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const pid = (btn as HTMLElement).dataset['variantAdd']!;
      void addVariant(pid).then(() => {}).catch(actionFailed);
    });
  });
  document.querySelectorAll('[data-cat-listed]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const cat = (btn as HTMLElement).dataset['catListed']!;
      toggleCategoryListed(cat).catch(actionFailed);
    });
  });
  document.querySelectorAll('[data-cat-timings]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const cat = (btn as HTMLElement).dataset['catTimings']!;
      void saveCategoryTimings(cat).then(() => {}).catch(actionFailed);
    });
  });
  document.querySelectorAll('[data-addon-toggle]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['addonToggle']!;
      const pid = (btn as HTMLElement).dataset['addonPid']!;
      const a = menuAddons.get(pid)?.find((x) => x.id === id);
      if (!a) return;
      loading = true;
      render();
      void client()
        .patchAddon(id, { active: !a.active })
        .then(() => reloadMenu())
        .then(() => { loading = false; render(); setStatus(`Add-on ${a.active ? 'off' : 'on'}`); })
        .catch(actionFailed);
    });
  });
  document.querySelectorAll('[data-addon-del]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['addonDel']!;
      loading = true;
      render();
      void client()
        .deleteAddon(id)
        .then(() => reloadMenu())
        .then(() => { loading = false; render(); setStatus('Add-on deleted'); })
        .catch(actionFailed);
    });
  });
  document.querySelectorAll('[data-markread]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['markread']!;
      loading = true;
      render();
      void client()
        .markNotificationRead(id)
        .then(() => refresh())
        .then(() => { loading = false; render(); })
        .catch(actionFailed);
    });
  });

  bindEvent(document.querySelector('#owner-report-retry'), 'click', () => {
    void refresh().catch((error) => setStatus(friendlyError(error)));
  });
  bindEvent(document.querySelector('#finance-retry'), 'click', () => {
    void refresh().catch((error) => setStatus(friendlyError(error)));
  });

  // Support centre: filters and topic selection are local UI state; case writes stay store-scoped.
  bindEvent(document.querySelector('#support-case-search'), 'input', () => {
    supportCaseSearch = (document.querySelector('#support-case-search') as HTMLInputElement).value;
  });
  bindEvent(document.querySelector('#support-case-search'), 'change', () => render());
  document.querySelectorAll('[data-support-filter]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      supportCaseFilter = (btn as HTMLElement).dataset['supportFilter'] as typeof supportCaseFilter;
      render();
    });
  });
  document.querySelectorAll('[data-support-topic]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const topicId = (btn as HTMLElement).dataset['supportTopic'] ?? '';
      if (getPartnerSupportTopic(topicId)) {
        supportNewTopic = topicId as PartnerSupportTopicId;
        render();
      }
    });
  });
  bindEvent(document.querySelector('#support-retry'), 'click', () => {
    void refresh().catch((error) => setStatus(friendlyError(error)));
  });
  bindEvent(document.querySelector('#support-new-subject'), 'input', () => {
    supportNewSubject = (document.querySelector('#support-new-subject') as HTMLInputElement).value;
  });
  bindEvent(document.querySelector('#support-new-message'), 'input', () => {
    supportNewMessage = (document.querySelector('#support-new-message') as HTMLTextAreaElement).value;
  });
  document.querySelectorAll('[data-support-reply]').forEach((el) => {
    bindEvent(el, 'input', () => {
      const id = (el as HTMLElement).dataset['supportReply']!;
      supportReplyDrafts.set(id, (el as HTMLTextAreaElement).value);
    });
  });
  document.querySelectorAll('[data-support-send]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['supportSend']!;
      const body = (supportReplyDrafts.get(id) ?? '').trim();
      const sid = String(me?.storeId ?? '');
      if (!sid) return setStatus('Select an authorised outlet before replying');
      if (!body) return setStatus('Write a reply before sending');
      runSupportAction(
        () => client().replyStoreSupportCase(sid, id, { body }),
        'Support reply sent',
        (updated) => {
          // Both a new reply and an idempotent replay return the whole case.
          if (updated.id !== id) throw new Error('Unexpected support case response');
          supportCases = supportCases.map((item) => item.id === id ? updated : item);
          if (supportReplyDrafts.get(id)?.trim() === body) supportReplyDrafts.delete(id);
        },
      );
    });
  });
  document.querySelectorAll('[data-support-resolve]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['supportResolve']!;
      const sid = String(me?.storeId ?? '');
      if (!sid) return setStatus('Select an authorised outlet before resolving a case');
      runSupportAction(
        () => client().patchStoreSupportCase(sid, id, { status: 'RESOLVED' }),
        'Support case resolved',
        (updated) => {
          supportCases = supportCases.map((item) =>
            item.id === id
              ? { ...item, ...updated, messages: updated.messages ?? item.messages }
              : item,
          );
        },
      );
    });
  });
  bindEvent(document.querySelector('#support-create'), 'click', () => {
    const sid = String(me?.storeId ?? '');
    const topic = getPartnerSupportTopic(supportNewTopic);
    const subject = formatPartnerSupportSubject(supportNewTopic, supportNewSubject);
    const message = formatPartnerSupportMessage(supportNewTopic, supportNewMessage);
    if (!sid) return setStatus('Select an authorised outlet before opening a case');
    if (!topic) return setStatus('Choose a support topic');
    if (!subject || !message) return setStatus('Enter a subject and describe the issue');
    runSupportAction(
      () => client().createStoreSupportCase(sid, { subject, message }),
      'Support case opened',
      (created) => {
        supportCases = [created, ...supportCases.filter((item) => item.id !== created.id)].slice(0, 12);
        supportNewSubject = '';
        supportNewMessage = '';
        supportNewTopic = 'orders';
        supportCaseFilter = 'all';
        supportCaseSearch = '';
      },
    );
  });

  // P2 feedback wiring: search applies on blur/Enter; stars re-filter; reply PATCHes.
  bindEvent(document.querySelector('#feedback-q'), 'input', () => {
    feedbackQuery = (document.querySelector('#feedback-q') as HTMLInputElement).value;
  });
  bindEvent(document.querySelector('#feedback-q'), 'change', () => render());
  document.querySelectorAll('[data-fb-star]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      feedbackStars = Number((btn as HTMLElement).dataset['fbStar'] ?? 0) || 0;
      render();
    });
  });

  // Spark wiring: draft persists across re-renders; Ask → POST /spark/ask.
  const askSpark = () => {
    if (sparkBusy || !sparkQ.trim()) return;
    sparkBusy = true;
    sparkError = '';
    render();
    void client()
      .sparkAsk(String(me?.storeId ?? ''), sparkQ.trim())
      .then((r) => {
        sparkAnswer = r.answer;
        sparkBusy = false;
        render();
      })
      .catch((e) => {
        sparkBusy = false;
        sparkError = friendlyError(e);
        render();
      });
  };
  bindEvent(document.querySelector('#spark-q'), 'input', () => {
    sparkQ = (document.querySelector('#spark-q') as HTMLInputElement).value;
  });
  bindEvent(document.querySelector('#spark-q'), 'change', () => render());
  bindEvent(document.querySelector('#spark-ask'), 'click', askSpark);
  document.querySelectorAll('[data-spark-q]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      sparkQ = (btn as HTMLElement).dataset['sparkQ'] ?? '';
      askSpark();
    });
  });
  document.querySelectorAll('[data-hub-tab]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      hubTab = (btn as HTMLElement).dataset['hubTab'] as typeof hubTab;
      render();
    });
  });
  // Outlets: switch updates the current session's outlet scope before refreshing the console.
  document.querySelectorAll('[data-switch-store]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['switchStore']!;
      invalidateOrdersRefresh();
      render();
      void client()
        .switchStore(id)
        .then(async (r) => {
          if (r.token) token = r.token;
          tokenDraft = '';
          supportCases = [];
          supportCasesLoadError = '';
          supportCasesScopeKey = '';
          supportReplyDrafts.clear();
          supportNewSubject = '';
          supportNewMessage = '';
          restartOpsSocket();
          expandedIds.clear();
          riderLines.clear();
          prepDrafts.clear();
          await refresh();
          setStatus(`Switched · ${r.storeName}`);
        })
        .catch((e) => setStatus(friendlyError(e)));
    });
  });
  // Grow: pause/activate + create (₹ → integer paisa, ADR-005). The dish select
  // persists its choice (`adPid`) — re-renders must not silently reset it.
  bindEvent(document.querySelector('#ad-product'), 'change', () => {
    adPid = (document.querySelector('#ad-product') as HTMLSelectElement).value;
  });
  document.querySelectorAll('[data-ad-toggle]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['adToggle']!;
      const to = (btn as HTMLElement).dataset['to'] ?? '';
      loading = true;
      render();
      void client()
        .setAdCampaignStatus(id, to)
        .then((c) => {
          adCampaigns = adCampaigns.map((x) => (x.id === c.id ? c : x));
        })
        .catch((e) => setStatus(friendlyError(e)))
        .finally(() => {
          loading = false;
          render();
        });
    });
  });
  bindEvent(document.querySelector('#ad-bid'), 'input', () => {
    adBid = (document.querySelector('#ad-bid') as HTMLInputElement).value;
  });
  bindEvent(document.querySelector('#ad-bid'), 'change', () => render());
  bindEvent(document.querySelector('#ad-create'), 'click', () => {
    const sid = String(me?.storeId ?? '');
    const pid = (document.querySelector('#ad-product') as HTMLSelectElement | null)?.value ?? '';
    const bid = Number(adBid);
    if (!pid) return setStatus('Pick a dish to sponsor');
    if (!Number.isFinite(bid) || Math.round(bid * 100) < 1) return setStatus('Bid must be at least ₹0.01');
    if (loading) return;
    loading = true;
    render();
    void client()
      .createAdCampaign({ storeId: sid, productId: pid, bidPaisa: Math.round(bid * 100) })
      .then((c) => {
        adCampaigns = [...adCampaigns, c];
        adBid = '';
        setStatus('Campaign created');
      })
      .catch((e) => setStatus(friendlyError(e)))
      .finally(() => {
        loading = false;
        render();
      });
  });
  document.querySelectorAll('[data-fb-reply-draft]').forEach((el) => {
    bindEvent(el, 'input', () => {
      const id = (el as HTMLElement).dataset['fbReplyDraft']!;
      feedbackReplyDrafts.set(id, (el as HTMLInputElement).value);
    });
  });
  document.querySelectorAll('[data-fb-reply]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const orderId = (btn as HTMLElement).dataset['fbReply']!;
      const reply = (feedbackReplyDrafts.get(orderId) ?? '').trim();
      if (!reply) return;
      feedbackActionError = '';
      void client()
        .replyStoreRating(String(me?.storeId ?? ''), orderId, reply)
        .then((updated) => {
          const idx = feedback.findIndex((f) => f.orderId === orderId);
          if (idx >= 0) feedback[idx] = updated;
          feedbackReplyDrafts.delete(orderId);
        })
        .catch((e) => { feedbackActionError = friendlyError(e); })
        .finally(() => render());
    });
  });
}

// Dark mode default (ops app)
document.documentElement.classList.toggle(
  'dark',
  darkModeDefault({ load: () => { try { return localStorage.getItem('faltu_restaurant_theme'); } catch { return null; } } }) === 'dark',
);

void restoreBrowserSession(API_BASE).then((restored) => {
  token = restored ?? '';
  render();
  if (token) {
    restartOpsSocket();
    void refresh().catch((e) => setStatus(friendlyError(e)));
  }
});
startTimer();

function restartOpsSocket(): void {
  const epoch = ++socketEpoch;
  backgroundRefresh.clear();
  opsSocket?.close();
  opsSocket = null;
  if (!token) return;
  opsSocket = connectOpsSocket({
    url: WS_URL,
    getToken: () => token || null,
    onEvent: () => { if (token && epoch === socketEpoch) void backgroundRefresh.request(); },
    onStatus: (state) => {
      if (epoch !== socketEpoch) return;
      wsLive = state === 'open';
      const badge = document.querySelector('#live');
      if (badge) badge.textContent = wsLive ? 'LIVE' : 'SYNCING';
    },
  });
}
restartOpsSocket();
setInterval(() => { if (token) void backgroundRefresh.request(); }, 120_000);
setInterval(chimeTick, 5_000);
