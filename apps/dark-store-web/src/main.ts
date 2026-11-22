/**
 * Faltu Dark Store — dark-store ops console.
 * JWT: pnpm mint-token partner  (includes storeId)
 * Tabs: JWT · Orders · Dispatch · Inventory · Store · Supply · Statements · Notifications
 */
import {
  createApiClient,
  type AuthUser,
  type InventoryLevel,
  type Order,
  type ReturnRequest,
  type StoreProduct,
  type DispatchQueueItem,
  type RiderLoad,
  type OrderTimeline,
  type Notification,
  type Store,
  type InventoryAdjustment,
  type ReconciliationReport,
} from '@faltu/api-client';
import { connectOpsSocket } from '@faltu/utils/ws';
import '@faltu/web-tokens/tokens.css';
import '@faltu/web-tokens/components.css';
import { escapeHtml, short, bindEvent, paisa, paisaShort, captureFocus, restoreFocus } from '@faltu/utils/ui';
import { LoginOtpError, clearLegacyAuthStorage, readCsrfHeader, restoreBrowserSession, sendLoginOtp, verifyLoginOtp } from '@faltu/utils/login-otp';
import { relativeTime } from '@faltu/utils/time';
import { createIdempotencyKeyStore, runIdempotentMutation } from '@faltu/utils/idempotency';
import { statusTone, summarizeOrders, stockAlerts, OPEN_ORDER_STATUSES, statusLabel, sortOrdersForOps, pendingAcceptance, surfaceFor, showsOpsMutations, slaUrgency, stockRank, orderGlance } from '@faltu/utils/ops';
import './style.css';
import { createRefreshScheduler } from './refresh-scheduler';
import { presentStockLevel } from './stock-presentation';
import { matchesOrderSearch } from './order-search';
import { todayOrdersQuery } from './today-orders-query';
import { canMutateScannedProduct, canMutateStock } from './inventory-actions';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';
const root = document.querySelector('#app');
if (!root) throw new Error('#app missing');

let token = '';
clearLegacyAuthStorage();
let me: AuthUser | null = null;
let orders: Order[] = [];
let ordersCapped = false;
let attentionOrders: Order[] = [];
let attentionOrdersCapped = false;
let acceptanceQueueUnavailable = false;
let buyerFilter = '';
let statusFilter = '';
let orderSearch = '';
let returnsById = new Map<string, ReturnRequest>();
let products: StoreProduct[] = [];
let inventory: InventoryLevel[] = [];
// Stock tab: server-paginated product search (not the full catalog).
let stockProducts: StoreProduct[] = [];
let stockQuery = '';
let stockOffset = 0;
let stockHasMore = false;
let stockLoading = false;
let stockError = '';
let stockLevelsError = '';
let stockLevelsSyncedAt: string | null = null;
let stockRequestId = 0;
let scanRequestId = 0;
let scanInventoryLevel: InventoryLevel | null = null;
let scanInventoryError = '';
let scanLookupError = '';
let stockDebounce: ReturnType<typeof setTimeout> | null = null;
let stockSummary: { totalProducts: number; outCount: number; lowCount: number } | null = null;
let dispatchQueue: DispatchQueueItem[] = [];
let riderLoads: RiderLoad[] = [];
let tokenDraft = token;
let authPhone = '';
let authCode = '';
let authPhase: 'phone' | 'otp' = 'phone';
let authError = '';
const LOW_STOCK_QTY = 5;
const stockMutationAttempts = createIdempotencyKeyStore();
let activeTab = 'orders';
let todayOrders: Order[] = [];
let todayOrdersCapped = false;
let sessionOpen = false;
const CANCELLABLE = ['CREATED', 'PENDING_PAYMENT', 'PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKED'];
let supplyOrders: { id: string; supplierId: string; storeId: string; status: string; grossPaisa: number; commissionPaisa: number; netPaisa: number; createdAt: string }[] = [];
let statements: { id: string; cycleStart: string; cycleEnd: string; grossPaisa: number; commissionPaisa: number; deductionsPaisa: number; netPaisa: number; status: string }[] = [];
let notifications: Notification[] = [];
let store: Store | null = null;
let myStores: Array<{ id: string; name: string }> = [];
let loading = false;
let loadFailed = false;
let refreshIssues: string[] = [];
let refreshPending = false;
let refreshWaiter: Promise<void> | null = null;
let releaseRefreshWaiter: (() => void) | null = null;
const realtimeRefresh = createRefreshScheduler(() => {
  if (token) void refresh({ quiet: true }).catch(() => undefined);
}, 180);
let refreshInFlightCount = 0;

let refreshedStoreId: string | null = null;
let supplyAvailable = true;
let statementsAvailable = true;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let wsLive = false;
let expandedOrder: string | null = null;
let timelineById = new Map<string, OrderTimeline>();
let picklistById = new Map<string, any>();
let invScanBarcode = '';
let invScanResult = '';
let invScanHit: { id: string; name: string } | null = null;
let invScanCount = '';
let countMode = false;
let countDraft = new Map<string, string>();
let lastSyncAt: string | null = null;
let adjustments: InventoryAdjustment[] = [];
let reconcileReport: ReconciliationReport | null = null;

/** Persistent live region — lives in index.html, never wiped by innerHTML renders. */
const statusEl = document.querySelector<HTMLElement>('#status');

/** Auto-dismissing toast; the node keeps role=status/aria-live for screen readers. */
function setStatus(msg: string) {
  if (statusEl) {
    statusEl.textContent = msg;
    statusEl.classList.remove('toast');
    if (msg) {
      void statusEl.offsetWidth;
      statusEl.classList.add('toast');
    }
  }
  render();
  if (toastTimer) clearTimeout(toastTimer);
  if (msg) {
    toastTimer = setTimeout(() => {
      toastTimer = null;
      setStatus('');
    }, 4500);
  }
}

function client() {
  return createApiClient({
    baseUrl: API_BASE,
    getToken: () => null,
    onUnauthorized: handleUnauthorized,
  });
}

/** 401 while a bearer token was sent (or explicit sign-out) → clear session, drop to login state. */
function handleUnauthorized(msg = 'Session expired — sign in again') {
  if (!token && msg !== 'Signed out') return;
  token = '';
  tokenDraft = '';
  stockMutationAttempts.clear();
  opsSocket?.close();
  opsSocket = null;
  wsLive = false;
  me = null;
  orders = [];
  todayOrders = [];
  products = [];
  inventory = [];
  dispatchQueue = [];
  riderLoads = [];
  notifications = [];
  adjustments = [];
  reconcileReport = null;
  lastSyncAt = null;
  stockSummary = null;
  inventory = [];
  stockProducts = [];
  clearLegacyAuthStorage();
  setStatus(msg);
}

/** Store scope comes from the JWT only — never a client fallback. */
function storeId(): string {
  return (me?.storeId as string | undefined) || '';
}

/** Local calendar day for the "Today" KPIs: local midnight → same time tomorrow. */
function todayRange(): { since: string; until: string } {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  return { since: start.toISOString(), until: new Date(start.getTime() + 86_400_000).toISOString() };
}

function maskToken(t: string): string {
  if (!t) return 'no token';
  return t.length <= 18 ? `${t.slice(0, 4)}…${t.slice(-4)}` : `${t.slice(0, 10)}…${t.slice(-6)}`;
}

function evidenceThumb(r: ReturnRequest | undefined): string {
  if (!r || !r.evidenceUrls.length) return '';
  return r.evidenceUrls.map((u) =>
    `<a href="${escapeHtml(u)}" target="_blank" rel="noopener noreferrer"><img src="${escapeHtml(u)}" alt="evidence" style="width:2rem;height:2rem;object-fit:cover;border-radius:4px;vertical-align:middle;margin-right:.4rem" /></a>`
  ).join('');
}

function refreshActionsBlocked(): boolean {
  if (refreshInFlightCount > 0) return true;

  const informationalReads = new Set(['Notifications', 'Supplier statements']);
  return refreshIssues.some((issue) => {
    if (informationalReads.has(issue)) return false;
    // Store-list access is optional for a single-store manager JWT, but it is
    // required to trust a multi-outlet partner's selected order scope.
    if (issue === 'Store list' && me?.role !== 'partner') return false;
    return true;
  });
}

function lock(): string {
  return loading || loadFailed || refreshActionsBlocked() ? ' disabled' : '';
}

async function loadStock(reset: boolean): Promise<void> {
  const sid = storeId();
  if (!sid) return;
  if (reset) {
    stockOffset = 0;
    stockProducts = [];
    inventory = [];
    stockHasMore = false;
    stockError = '';
    stockLevelsError = '';
    stockLevelsSyncedAt = null;
  }
  const reqId = ++stockRequestId;
  stockLoading = true;
  render();
  try {
    const page = await client().listStoreProducts(sid, {
      q: stockQuery.trim() || undefined,
      limit: 50,
      offset: stockOffset,
      sort: 'name',
    });
    if (reqId !== stockRequestId) return; // stale
    // Do not call the unfiltered inventory endpoint for an empty search page.
    if (page.length === 0) {
      if (reqId === stockRequestId) {
        if (reset) inventory = [];
        stockLevelsError = '';
        stockLevelsSyncedAt = new Date().toISOString();
      }
    } else {
      // Fetch inventory levels only for this page's products (bounded).
      try {
        const levels = await client().listStoreInventory(sid, { productIds: page.map((p) => p.id) });
        if (reqId === stockRequestId) {
          const merged = reset ? [] : [...inventory];
          for (const p of page) {
            const lvl = levels.find((l) => String(l.productId) === String(p.id));
            const idx = merged.findIndex((x) => String(x.productId) === String(p.id));
            if (lvl) {
              if (idx >= 0) merged[idx] = lvl; else merged.push(lvl);
            } else if (idx < 0) {
              merged.push({ storeId: sid, productId: String(p.id), available: 0, reserved: 0, consumed: 0 } as InventoryLevel);
            }
          }
          inventory = merged;
          stockLevelsError = '';
          stockLevelsSyncedAt = new Date().toISOString();
        }
      } catch (e) {
        if (reqId === stockRequestId) {
          stockLevelsError = e instanceof Error ? e.message : String(e);
          stockLevelsSyncedAt = null;
        }
      }
    }
    if (reqId !== stockRequestId) return;
    stockProducts = reset ? page : stockProducts.concat(page);
    stockOffset = stockProducts.length;
    stockHasMore = page.length === 50;
    stockError = '';
  } catch (e) {
    if (reqId !== stockRequestId) return;
    stockError = e instanceof Error ? e.message : String(e);
  } finally {
    if (reqId === stockRequestId) {
      stockLoading = false;
      render();
    }
  }
}

function scheduleStockSearch(): void {
  if (stockDebounce) clearTimeout(stockDebounce);
  stockDebounce = setTimeout(() => {
    stockDebounce = null;
    void loadStock(true);
  }, 300);
}

async function refresh(opts: { quiet?: boolean } = {}) {
  if (refreshPending) {
    realtimeRefresh.schedule();
    if (refreshWaiter) await refreshWaiter;
    return;
  }
  const api = client();
  refreshPending = true;
  realtimeRefresh.start();
  refreshWaiter = new Promise((resolve) => { releaseRefreshWaiter = resolve; });
  if (!opts.quiet) loading = true;
  refreshInFlightCount += 1;

  refreshIssues = [];
  try {
  me = await api.me();
  try {
    myStores = (await api.listMyStores()).stores;
  } catch { refreshIssues.push('Store list'); }
  const sid = storeId();
  if (sid !== refreshedStoreId) {
    // Store-scoped snapshots must never survive a JWT/store switch.
    orders = [];
    ordersCapped = false;
    attentionOrders = [];
    attentionOrdersCapped = false;
    acceptanceQueueUnavailable = false;
    todayOrders = [];
    todayOrdersCapped = false;
    returnsById = new Map();
    expandedOrder = null;
    timelineById.clear();
    picklistById.clear();
    lastSyncAt = null;
    products = [];
    inventory = [];
    stockProducts = [];
    stockSummary = null;
    stockOffset = 0;
    stockHasMore = false;
    stockRequestId += 1; // invalidate any stock page/level response from the previous store
    if (stockDebounce) clearTimeout(stockDebounce);
    stockDebounce = null;
    stockLoading = false;
    stockError = '';
    stockLevelsError = '';
    stockLevelsSyncedAt = null;
    stockQuery = '';
    orderSearch = '';
    buyerFilter = '';
    countDraft.clear();
    countMode = false;
    scanRequestId += 1;
    invScanHit = null;
    scanInventoryLevel = null;
    scanInventoryError = '';
    scanLookupError = '';
    invScanResult = '';
    invScanBarcode = '';
    invScanCount = '';
    store = null;
    dispatchQueue = [];
    riderLoads = [];
    supplyOrders = [];
    statements = [];
    adjustments = [];
    reconcileReport = null;
    supplyAvailable = true;
    statementsAvailable = true;
    refreshedStoreId = sid;
  }
  const q: { buyerId?: string; status?: string } = {};
  if (buyerFilter) q.buyerId = buyerFilter;
  if (statusFilter) q.status = statusFilter;
  // Urgency first: acceptance/picking queues before transit/terminal, FIFO inside.
  orders = sortOrdersForOps(await api.listOrders(Object.keys(q).length ? q : undefined));
  ordersCapped = orders.length >= 200;
  acceptanceQueueUnavailable = false;
  try {
    // Dashboard acceptance work must not inherit the Orders screen's buyer/status filters.
    attentionOrders = await api.listOrders({ status: 'PAYMENT_CONFIRMED', limit: 50, sort: 'created_asc' });
    attentionOrdersCapped = attentionOrders.length >= 50;
  } catch {
    attentionOrders = [];
    attentionOrdersCapped = false;
    acceptanceQueueUnavailable = true;
  }
  try {
    todayOrders = await api.listOrders(todayOrdersQuery(todayRange()));
    // listOrders is capped at 200; exactly 200 rows is ambiguous and cannot safely be treated as a complete day.
    todayOrdersCapped = todayOrders.length >= 200;
  } catch {
    todayOrdersCapped = false;
    refreshIssues.push('Today orders');
  }
  if (me && ['admin', 'support'].includes(me.role)) {
    try {
      const returns = await api.listReturnRequests({ limit: 200 });
      returnsById = new Map(returns.map((r) => [r.orderId, r]));
    } catch { refreshIssues.push('Return requests'); }
  }
  if (!sid) {
    // No store claim on the JWT → refuse store-scoped reads rather than guess.
    ordersCapped = false;
    attentionOrders = [];
    attentionOrdersCapped = false;
    acceptanceQueueUnavailable = false;
    products = [];
    inventory = [];
    stockRequestId += 1;
    if (stockDebounce) clearTimeout(stockDebounce);
    stockDebounce = null;
    stockLoading = false;
    stockProducts = [];
    stockError = '';
    stockLevelsError = '';
    stockLevelsSyncedAt = null;
    scanRequestId += 1;
    invScanHit = null;
    scanInventoryLevel = null;
    scanInventoryError = '';
    scanLookupError = '';
    invScanResult = '';
    invScanBarcode = '';
    invScanCount = '';
    countDraft.clear();
    countMode = false;
    stockQuery = '';
    orderSearch = '';
    buyerFilter = '';
    store = null;
    dispatchQueue = [];
    riderLoads = [];
    adjustments = [];
    reconcileReport = null;
    refreshedStoreId = null;
    if (!opts.quiet) loading = false;
    setStatus('Token has no storeId — mint a store-scoped partner token');
    render();
    return;
  }
  // Bounded inventory cache: only levels for products actually viewed (Stock tab).
  try { stockSummary = await api.getStoreInventorySummary(sid, { lowThreshold: LOW_STOCK_QTY }); } catch { refreshIssues.push('Stock summary'); }
  // Bounded name cache only (first 200) — Stock tab does its own server search.
  try { products = await api.listStoreProducts(sid, { limit: 200 }); } catch { refreshIssues.push('Product names'); }
  try { store = await api.getStore(sid); } catch { refreshIssues.push('Store details'); }
  if (showsOpsMutations(surfaceFor(me?.role))) {
    try { dispatchQueue = await api.listDispatchQueue(); } catch { refreshIssues.push('Dispatch queue'); }
    try { riderLoads = await api.listDispatchLoads(); } catch { refreshIssues.push('Rider availability'); }
    try { supplyOrders = await api.listSupplyOrders(); supplyAvailable = true; } catch { supplyAvailable = false; refreshIssues.push('Supply orders'); }
    try { statements = await api.listSupplierStatements(); statementsAvailable = true; } catch { statementsAvailable = false; refreshIssues.push('Supplier statements'); }
  } else {
    dispatchQueue = [];
    riderLoads = [];
    supplyOrders = [];
    supplyAvailable = false;
    statements = [];
    statementsAvailable = false;
  }
  try { notifications = await api.listNotifications({ limit: 40 }); } catch { refreshIssues.push('Notifications'); }
  // Reconciliation + audit trail (manager/partner/admin only; failures retain last-confirmed values).

  try { adjustments = await api.listInventoryAdjustments(sid, { limit: 50 }); } catch { refreshIssues.push('Inventory audit'); }
  try { reconcileReport = await api.reconcileStore(sid); } catch { refreshIssues.push('Stock reconciliation'); }
  loadFailed = false;
  if (refreshIssues.length === 0) lastSyncAt = new Date().toISOString();
  if (activeTab === 'inventory') void loadStock(true);
  } catch (e) {
    loadFailed = true;
    throw e;
  } finally {
    if (!opts.quiet) loading = false;
    refreshInFlightCount = Math.max(0, refreshInFlightCount - 1);
    refreshPending = false;
    realtimeRefresh.finish();
    const release = releaseRefreshWaiter;
    releaseRefreshWaiter = null;
    refreshWaiter = null;
    release?.();
    render();
  }
}

async function resolveStockBarcode(barcode: string): Promise<void> {
  const requestId = ++scanRequestId;
  invScanHit = null;
  scanInventoryLevel = null;
  scanInventoryError = '';
  scanLookupError = '';
  invScanResult = 'Looking up barcode…';
  const sid = storeId();
  if (!sid) {
    scanLookupError = 'Select a store before looking up inventory';
    invScanResult = 'Store unavailable';
    render();
    return;
  }
  render();
  try {
    const product = await client().scanStoreBarcode(sid, barcode);
    if (requestId !== scanRequestId) return;
    invScanHit = { id: String(product.id), name: product.name };
    invScanCount = '';
    invScanResult = `${product.name} · ${product.location ?? 'shelf unknown'}`;
    render();
    try {
      const level = await client().getInventory(sid, String(product.id));
      if (requestId !== scanRequestId) return;
      scanInventoryLevel = level;
    } catch (e) {
      if (requestId === scanRequestId) scanInventoryError = e instanceof Error ? e.message : String(e);
    }
  } catch (e) {
    if (requestId !== scanRequestId) return;
    invScanHit = null;
    scanInventoryLevel = null;
    scanInventoryError = '';
    const status = (e as { status?: unknown } | null)?.status;
    if (status === 404) {
      scanLookupError = '';
      invScanResult = 'Barcode not found in this store — check the GTIN or try again';
    } else {
      scanLookupError = friendlyError(e);
      invScanResult = 'Barcode lookup unavailable';
    }
  } finally {
    if (requestId === scanRequestId) render();
  }
}
function invFor(productId: string): InventoryLevel | undefined {
  return inventory.find((i) => i.productId === productId);
}

function skeletonRows(n: number, cols: number): string {
  return Array.from({ length: n }, () => `
    <tr class="skeleton-row" aria-hidden="true">
      ${Array.from({ length: cols }, () => '<td><span class="skeleton" style="width:5rem"></span></td>').join('')}
    </tr>`).join('');
}

function isStaleOrderVersion(e: unknown): boolean {
  const err = e as { code?: string; details?: { code?: string } } | null;
  const msg = e instanceof Error ? e.message : String(e);
  return err?.code === 'STALE_ORDER_VERSION' || err?.details?.code === 'STALE_ORDER_VERSION' || /STALE_ORDER_VERSION/.test(msg);
}

/** Friendly copy for errors the operator can act on. */
function friendlyError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (isStaleOrderVersion(e)) return 'Order was updated elsewhere — refreshing…';
  if (/403|forbidden/i.test(msg)) return 'Not permitted for this role/store';
  if (/401|unauthor/i.test(msg)) return 'Session expired — sign in again';
  if (/404/.test(msg)) return 'Not available on this backend version';
  return msg;
}

/** Error copy for order actions; stale CAS conflicts also trigger a refresh. */
function actionError(e: unknown): string {
  if (isStaleOrderVersion(e)) void refresh({ quiet: true }).catch(() => undefined);
  return friendlyError(e);
}

/** Filter selects/inputs apply immediately — no Apply button. */
function applyFilters(): void {
  void refresh()
    .then(() => setStatus(buyerFilter || statusFilter ? `Filtered${buyerFilter ? ` · buyer ${short(buyerFilter)}` : ''}${statusFilter ? ` · ${statusLabel(statusFilter)}` : ''}` : 'All store orders'))
    .catch((e) => setStatus(friendlyError(e)));
}

function notifOrderId(n: Notification): string {
  const data = n.data as { orderId?: unknown } | null | undefined;
  if (typeof data?.orderId === 'string') return data.orderId;
  return typeof n['orderId'] === 'string' ? (n['orderId'] as string) : '';
}

/** Jump to Orders, expanding the linked order timeline when the notification carries one. */
function openNotification(n: Notification | undefined): void {
  activeTab = 'orders';
  const oid = n ? notifOrderId(n) : '';
  if (oid) {
    expandedOrder = oid;
    if (!timelineById.has(oid)) {
      void client().getOrderTimeline(oid)
        .then((tl) => { timelineById.set(oid, tl); render(); })
        .catch(() => undefined);
    }
  }
  render();
  if (oid) document.getElementById(`tl-${short(oid)}`)?.scrollIntoView({ block: 'center' });
}

function renderTodayKpis(summary: ReturnType<typeof summarizeOrders>, deliveredToday: number, cancelledToday: number): string {
  if (refreshIssues.includes('Today orders')) {
    return '<p class="data-unavailable" role="alert">Today metrics could not be refreshed. Counts and sales are hidden rather than presented as zero. Retry to reload.</p>';
  }
  if (todayOrdersCapped) {
    return '<p class="data-unavailable" role="status">At least 200 orders matched today. This screen is capped at 200 records, so daily totals are hidden rather than presented as complete. Review the Orders view; use a server-side aggregate before relying on these KPIs.</p>';
  }
  return `
      <div class="kpi-strip" role="group" aria-label="Store summary">
        <div class="kpi"><span class="kpi-value">${summary.total}</span><span class="kpi-label">Orders</span></div>
        <div class="kpi"><span class="kpi-value">${escapeHtml(paisaShort(summary.revenuePaisa))}</span><span class="kpi-label">Revenue</span></div>
        <div class="kpi"><span class="kpi-value">${summary.total ? escapeHtml(paisa(summary.avgOrderPaisa)) : '—'}</span><span class="kpi-label">Avg order</span></div>
        <div class="kpi kpi-warn"><span class="kpi-value">${summary.unaccepted}</span><span class="kpi-label">To accept</span></div>
        <div class="kpi"><span class="kpi-value">${summary.preparing}</span><span class="kpi-label">Preparing</span></div>
        <div class="kpi"><span class="kpi-value">${summary.readyToDispatch}</span><span class="kpi-label">To dispatch</span></div>
        <div class="kpi"><span class="kpi-value">${summary.inDelivery}</span><span class="kpi-label">In delivery</span></div>
        <div class="kpi"><span class="kpi-value">${deliveredToday}</span><span class="kpi-label">Delivered</span></div>
        <div class="kpi"><span class="kpi-value">${cancelledToday}</span><span class="kpi-label">Cancelled</span></div>
      </div>
  `;
}
function renderDashboard(): string {
  const summary = summarizeOrders(todayOrders);
  const deliveredToday = todayOrders.filter((o) => o.status === 'DELIVERED').length;
  const cancelledToday = todayOrders.filter((o) => o.status === 'CANCELLED').length;
  const surface = surfaceFor(me?.role);
  const ops = showsOpsMutations(surface);
  const waiting = pendingAcceptance(attentionOrders);
  const recent = [...orders].sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''))).slice(0, 6);
  const stock = stockSummary
    ? {
        outCount: stockSummary.outCount,
        lowCount: stockSummary.lowCount,
        tone: stockSummary.outCount ? 'status-error' : stockSummary.lowCount ? 'status-warning' : 'status-success',
        label: stockSummary.outCount ? `${stockSummary.outCount} out of stock` : stockSummary.lowCount ? `${stockSummary.lowCount} low stock` : 'stock healthy',
        unavailable: refreshIssues.includes('Stock summary'),
      }
    : { outCount: 0, lowCount: 0, tone: 'status-warning', label: 'stock status unavailable', unavailable: true };

  const unread = notifications.filter((n) => !n.read).length;
  const queue = dispatchQueue.length;
  const freeRiders = riderLoads.filter((r) => r.active === 0).length;
  const attentionRows = ops ? waiting.slice(0, 5) : [];
  return `
    <section class="card" aria-busy="${loading}">
      <h2 style="margin:0 0 .6rem;font-size:1rem">${ops ? 'Needs attention' : 'Floor work'}${waiting.length ? ` · ${waiting.length}${attentionOrdersCapped ? '+' : ''}` : ''}</h2>
      ${ops ? '' : '<p class="muted" style="margin:0 0 .5rem">Picking, substitutions, picked quantities and packing are handled in the dedicated Faltu Picker app. This console is read-only for floor work.</p>'}
      ${ops && acceptanceQueueUnavailable
        ? '<p class="data-unavailable" role="alert">Acceptance queue unavailable. Retry before relying on this dashboard.</p>'
        : attentionOrdersCapped
          ? '<p class="data-unavailable" role="status">Showing the oldest 50 orders waiting for acceptance. More may be waiting; open Orders to review the full queue.</p>'
          : attentionRows.length === 0
            ? `<p class="muted" style="margin:0">${ops ? 'Nothing waiting for accept.' : 'Open the Faltu Picker app to view assigned floor work.'}</p>`
        : `<ul class="attn" style="list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:.4rem">
            ${attentionRows.map((o) => `
              <li class="row" style="justify-content:space-between;gap:.5rem;align-items:center">
                <span><strong>${escapeHtml(orderGlance(o.items, (id) => products.find((p) => p.id === id)?.name ?? undefined) || short(String(o.id)))}</strong> <code title="${o.id}">${short(String(o.id))}</code> <span class="badge ${statusTone(String(o.status)) ? `status-${statusTone(String(o.status))}` : ''}">${escapeHtml(statusLabel(String(o.status)))}</span> <span class="muted">${escapeHtml(paisa(o.totalPaisa ?? 0))}</span></span>
                ${ops && o.status === 'PAYMENT_CONFIRMED' && (me?.role === 'partner' || me?.role === 'manager' || me?.role === 'admin') ? `<button type="button" data-accept="${o.id}"${lock()}>Accept</button>` : ops && o.status === 'PAYMENT_CONFIRMED' ? '<span class="muted" style="font-size:.75rem">Awaiting authorized acceptance</span>' : ''}

              </li>`).join('')}
          </ul>`}
      <div class="row" style="gap:.4rem;flex-wrap:wrap;margin-top:.6rem">
        <span class="badge ${stock.unavailable ? 'status-warning' : stock.tone}">${stock.unavailable && stock.label !== 'stock status unavailable' ? 'Last confirmed · ' : ''}${stock.label}</span>
        ${ops && summary.readyToDispatch ? `<span class="badge status-warning">${summary.readyToDispatch} packed, not assigned</span>` : ''}
        ${(() => {
          const pickingDelayed = orders.filter((o) => o.status === 'PICKING' && o.createdAt && (Date.now() - Date.parse(String(o.createdAt))) > 15 * 60_000).length;
          return pickingDelayed ? `<span class="badge status-error">${pickingDelayed} picking delayed</span>` : '';
        })()}
        ${(() => {
          if (refreshIssues.includes('Dispatch queue')) return '<span class="badge status-warning">Handoff data unavailable</span>';
          const handoffDelayed = dispatchQueue.filter((q) => (q as { createdAt?: string }).createdAt && (Date.now() - Date.parse(String((q as { createdAt?: string }).createdAt))) > 10 * 60_000).length;
          return handoffDelayed ? `<span class="badge status-error">${handoffDelayed} handoff delayed</span>` : '';
        })()}
        ${(() => {
          if (refreshIssues.includes('Stock reconciliation')) return '<span class="badge status-warning">Reconciliation unavailable</span>';
          const exc = (reconcileReport?.discrepancies.length ?? 0) + (reconcileReport?.stuckOperations.length ?? 0);
          return exc ? `<span class="badge status-error">${exc} unresolved exception${exc > 1 ? 's' : ''}</span>` : '';
        })()}
        ${unread ? `<span class="badge status-error">${unread} unread</span>` : ''}
      </div>
    </section>
    ${ops ? `
    <section class="card" aria-busy="${loading}">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Today</h2>
${renderTodayKpis(summary, deliveredToday, cancelledToday)}
      <div class="row" style="gap:.4rem;flex-wrap:wrap">
${acceptanceQueueUnavailable || attentionOrdersCapped
          ? '<span class="badge status-warning">Acceptance actions unavailable: queue is unavailable or capped. Review the full Orders queue.</span>'
          : refreshIssues.includes('Today orders') || todayOrdersCapped
            ? '<span class="badge status-warning">Today quick actions unavailable: daily order set is incomplete</span>'
            : `
        <button type="button" id="dash-accept" class="ghost"${waiting.length === 0 || loading || loadFailed || refreshActionsBlocked() ? ' disabled' : ''}>Review ${waiting.length} to accept</button>
        <button type="button" id="dash-accept-all"${waiting.length === 0 || loading || loadFailed || refreshActionsBlocked() ? ' disabled' : ''} aria-label="Accept all ${waiting.length} orders waiting for acceptance">Accept all ${waiting.length}</button>
        `}
        <button type="button" id="auto-assign" class="ghost"${refreshIssues.includes('Dispatch queue') || summary.readyToDispatch === 0 || loading || loadFailed || refreshActionsBlocked() ? ' disabled' : ''}>Auto-assign ${summary.readyToDispatch}</button>
        <span class="badge ${stock.unavailable ? 'status-warning' : stock.tone}">${stock.unavailable && stock.label !== 'stock status unavailable' ? 'Last confirmed · ' : ''}${stock.label}</span>
        <span class="badge">${refreshIssues.includes('Dispatch queue') ? 'Dispatch queue unavailable' : `${queue} in dispatch queue`}</span>
        <span class="badge">${refreshIssues.includes('Rider availability') ? 'Rider availability unavailable' : `${freeRiders}/${riderLoads.length} riders idle`}</span>
        ${unread ? `<span class="badge status-error">${unread} unread notification${unread > 1 ? 's' : ''}</span>` : ''}
      </div>
    </section>

    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Recent orders</h2>
      <table aria-label="Recent orders">
        <thead><tr><th scope="col">Id</th><th scope="col">Status</th><th scope="col">Total</th><th scope="col">Placed</th></tr></thead>
        <tbody>
          ${recent.length
            ? recent.map((o) => `
              <tr>
                <td><code title="${o.id}">${short(String(o.id))}</code></td>
                <td><span class="badge ${statusTone(String(o.status)) ? `status-${statusTone(String(o.status))}` : ''}">${escapeHtml(statusLabel(String(o.status)))}</span></td>
                <td>${escapeHtml(paisa(o.totalPaisa ?? 0))}</td>
                <td class="muted">${escapeHtml(relativeTime(o.createdAt) || '—')}</td>
              </tr>`).join('')
            : '<tr><td colspan="4" class="muted">No orders yet</td></tr>'}
        </tbody>
      </table>
    </section>` : ''}`;
}

function render() {
  const focus = captureFocus();
  const unreadNotifs = notifications.filter((n) => !n.read).length;
  const surface = surfaceFor(me?.role);
  const ops = showsOpsMutations(surface);
  const tabs = [
    { id: 'dashboard', label: 'Home' },
    { id: 'orders', label: 'Orders' },
    ...(ops ? [
      { id: 'dispatch', label: 'Dispatch' },
      { id: 'store', label: 'Store' },
      { id: 'supply', label: 'Supply' },
      { id: 'statements', label: 'Earnings' },
      { id: 'audit', label: 'Audit' },
    ] : []),
    { id: 'inventory', label: 'Stock' },
    { id: 'notifications', label: activeTab === 'notifications' || !unreadNotifs ? 'Notifications' : `Notifications (${unreadNotifs})` },
  ];
  if (!tabs.some((t) => t.id === activeTab)) activeTab = 'dashboard';

  root!.innerHTML = `
    <a class="skip-link" href="#partner-main">Skip to content</a>
    <main class="wrap" id="partner-main" tabindex="-1" aria-busy="${loading}">
      <header class="ops-header">
        <div class="ops-brand"><span class="ops-mark" aria-hidden="true">F</span><div><h1>Faltu Dark Store</h1><p class="ops-subtitle">Grocery operations console</p></div></div>
      </header>
      ${myStores.length > 1 ? `<label class="field" style="margin-bottom:.25rem">Store
        <select id="storeSwitch" data-focus-key="storeSwitch">
          ${myStores.map((s) => `<option value="${escapeHtml(s.id)}"${s.id === storeId() ? ' selected' : ''}>${escapeHtml(s.name)}</option>`).join('')}
        </select>
      </label>` : ''}
      ${loadFailed ? '<p role="alert" class="badge status-error">Refresh failed. Reload before changing orders or stock.</p>' : ''}
      ${refreshIssues.length ? `<p role="alert" class="badge status-warning">Some data could not be refreshed: ${escapeHtml(refreshIssues.join(', '))}. Last confirmed values are retained; retry before treating these sections as empty.</p>` : ''}
      ${me && !storeId() ? '<p role="alert" class="badge status-error">No store is assigned to this account. Ask an admin before changing stock or orders.</p>' : ''}
      <div class="muted store-command">${store?.name ? escapeHtml(store.name) : 'Store ops'}${store?.intakeMode && store.intakeMode !== 'OPEN' ? ` · ${escapeHtml(store.intakeMode.toLowerCase())}` : store?.isOpen === false ? ' · Closed' : store?.openNow === false ? ' · Closed for hours' : store?.openNow === true ? ' · Open' : ''}${me ? ` · ${escapeHtml(me.role)}` : ''}${refreshIssues.includes('Store details') ? ' · Last confirmed' : ''}
        ${ops && storeId() ? `<button type="button" id="toggle-open"${lock()}>${store?.isOpen === false ? 'Reopen store' : 'Close store'}</button>
        <label class="field" style="display:inline-flex">Intake
          <select id="intakeMode"${lock()}>
            ${['OPEN', 'BUSY', 'PAUSED'].map((m) => `<option value="${m}"${store?.intakeMode === m ? ' selected' : ''}>${m === 'OPEN' ? 'Open' : m === 'BUSY' ? 'Busy' : 'Paused'}</option>`).join('')}
          </select>
        </label>` : ''}
        <span class="badge" id="live" role="status">${wsLive ? 'LIVE' : 'SYNCING'}</span>
        ${lastSyncAt ? `<span class="muted" style="font-size:.75rem">synced ${escapeHtml(relativeTime(lastSyncAt) || 'just now')}</span>` : ''}
        <button type="button" class="ghost" id="themeToggle">${document.documentElement.classList.contains('dark') ? 'Light mode' : 'Dark mode'}</button>
      </div>

      <section class="card">
        ${
          me
            ? `<div class="row" style="justify-content:space-between;align-items:center;gap:.5rem">
                <details id="sessionPanel" data-focus-key="sessionPanel"${sessionOpen ? ' open' : ''} style="flex:1;min-width:0">
                  <summary style="cursor:pointer">Session · <span class="badge">${escapeHtml(me.role)}</span> · <code>${escapeHtml(String(me.storeId ?? storeId()))}</code> · <code>${escapeHtml(maskToken(token))}</code></summary>
                  <label for="token" style="display:block;margin-top:.5rem">Partner JWT</label>
                  <textarea id="token" data-focus-key="tokenField" rows="2">${escapeHtml(tokenDraft)}</textarea>
                  <div class="row" style="margin-top:.4rem">
                    <button type="button" id="save">Save & load</button>
                    <button type="button" id="reload" class="ghost">Reload</button>
                  </div>
                </details>
                <button type="button" id="signout" class="ghost">Sign out</button>
              </div>`
            : `<h2 style="margin:0 0 .35rem;font-size:1rem">Store sign-in</h2>
              <p class="muted">Partner or manager number. A public sign-up cannot open a store.</p>
              ${authError ? `<p role="alert" class="badge status-error">${escapeHtml(authError)}</p>` : ''}
              ${authPhase === 'phone' ? `
                <label for="auth-phone">Mobile number</label>
                <div class="row"><span aria-hidden="true">+91</span>
                  <input id="auth-phone" data-focus-key="authPhone" inputmode="numeric" autocomplete="tel" maxlength="10" value="${escapeHtml(authPhone)}" placeholder="8888888888" ${loading ? 'disabled' : ''} />
                </div>
                <button type="button" id="auth-continue" ${loading ? 'disabled' : ''}>${loading ? 'Sending…' : 'Continue'}</button>
              ` : `
                <label for="auth-code">Code sent to +91 ${escapeHtml(authPhone)}</label>
                <input id="auth-code" data-focus-key="authCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" value="${escapeHtml(authCode)}" ${loading ? 'disabled' : ''} />
                <div class="row">
                  <button type="button" id="auth-continue" ${loading ? 'disabled' : ''}>${loading ? 'Checking…' : 'Verify'}</button>
                  <button type="button" id="auth-back" class="ghost">Change number</button>
                </div>
              `}
              <details>
                <summary>Paste a token (dev)</summary>
                <label for="token">Partner JWT</label>
                <textarea id="token" data-focus-key="tokenField" rows="2">${escapeHtml(tokenDraft)}</textarea>
                <div class="row">
                  <button type="button" id="save">Save & load</button>
                  <button type="button" id="reload" class="ghost">Reload</button>
                </div>
              </details>`
        }
      </section>

      <nav class="ops-nav" aria-label="Sections">
        ${tabs.map((t) => `<button type="button" id="tab-${t.id}" class="ghost tab-btn${activeTab === t.id ? ' active' : ''}" data-tab="${t.id}" aria-current="${activeTab === t.id ? 'page' : 'false'}">${t.label}</button>`).join('')}
      </nav>

      ${activeTab === 'dashboard' ? renderDashboard() : ''}
      ${activeTab === 'orders' ? renderOrders() : ''}
      ${activeTab === 'dispatch' ? renderDispatch() : ''}
      ${activeTab === 'inventory' ? renderInventory() : ''}
      ${activeTab === 'store' ? renderStore() : ''}
      ${activeTab === 'supply' ? renderSupply() : ''}
      ${activeTab === 'statements' ? renderStatements() : ''}
      ${activeTab === 'audit' ? renderAudit() : ''}
      ${activeTab === 'notifications' ? renderNotifications() : ''}
    </main>
  `;

  // Live-bind drafts: re-renders (WS/poll/timer) must never wipe in-progress typing.
  bindEvent(document.querySelector('#token'), 'input', () => {
    tokenDraft = (document.querySelector('#token') as HTMLTextAreaElement).value;
  });
  bindEvent(document.querySelector('#sessionPanel'), 'toggle', () => {
    sessionOpen = (document.querySelector('#sessionPanel') as HTMLDetailsElement | null)?.open ?? false;
  });
  bindEvent(document.querySelector('#invScanBarcode'), 'input', () => {
    invScanBarcode = (document.querySelector('#invScanBarcode') as HTMLInputElement).value;
  });
  const stockQueryInput = document.querySelector('#stockQuery') as HTMLInputElement | null;
  if (stockQueryInput) {
    stockQueryInput.addEventListener('input', () => {
      stockQuery = stockQueryInput.value;
      // Old rows belong to the previous query. Remove their count/restock affordances
      // immediately while the debounced server search is pending.
      stockRequestId += 1;
      stockProducts = [];
      inventory = [];
      stockOffset = 0;
      stockHasMore = false;
      stockLevelsSyncedAt = null;
      stockLevelsError = '';
      stockError = '';
      countDraft.clear();
      countMode = false;
      stockLoading = true;
      render();
      const next = document.querySelector('#stockQuery') as HTMLInputElement | null;
      if (next) { next.focus(); next.setSelectionRange(next.value.length, next.value.length); }
      scheduleStockSearch();
    });
  }
  bindEvent(document.querySelector('#invScanBtn'), 'click', () => {
    const b = invScanBarcode.trim();
    if (!b) return;
    void resolveStockBarcode(b);
  });
  bindEvent(document.querySelector('#scanCountQty'), 'input', () => {
    invScanCount = (document.querySelector('#scanCountQty') as HTMLInputElement).value.replace(/\D/g, '');
  });
  bindEvent(document.querySelector('#scanRestock10'), 'click', () => {
    const sid = storeId();
    const hit = invScanHit;
    if (!sid || !hit || !scanInventoryLevel) return;
    const scope = JSON.stringify(['restock', sid, hit.id, 10]);
    loading = true;
    render();
    void runIdempotentMutation(stockMutationAttempts, scope, (idempotencyKey) =>
      client().restockInventory(sid, hit.id, 10, { idempotencyKey }),
    ).then((result) => {
      if (!result) { setStatus('This stock update is already being submitted'); return; }
      return refresh().then(
        () => setStatus(`Restocked +10 ${hit.name}`),
        () => setStatus(`Restocked +10 ${hit.name} · stock refresh failed; retry refresh to confirm the latest level`),
      );
    }).catch((e) => setStatus(friendlyError(e))).finally(() => { loading = false; render(); });
  });
  bindEvent(document.querySelector('#scanCountPost'), 'click', () => {
    if (!invScanHit || invScanCount === '') return;
    if (!canMutateScannedProduct(scanInventoryLevel, scanInventoryError)) {
      setStatus('Confirm this item’s current stock before posting a count');
      return;
    }
    const hit = invScanHit;
    const sid = storeId();
    const qty = Number(invScanCount);
    if (!sid || !Number.isSafeInteger(qty) || qty < 0) { setStatus('Enter a valid whole-number count'); return; }
    const lines = [{ productId: hit.id, countedQty: qty }];
    const scope = JSON.stringify(['count', sid, lines]);
    loading = true;
    render();
    void runIdempotentMutation(stockMutationAttempts, scope, (idempotencyKey) =>
      client().postInventoryCount(sid, lines, { idempotencyKey }),
    ).then((result) => {
      if (!result) { setStatus('This count is already being submitted'); return; }
      invScanCount = '';
      return refresh().then(
        () => setStatus(`Count posted · ${hit.name}`),
        () => setStatus(`Count saved · stock refresh failed; retry refresh to confirm the latest level`),
      );
    }).catch((e) => setStatus(friendlyError(e))).finally(() => { loading = false; render(); });
  });
  bindEvent(document.querySelector('#storeSwitch'), 'change', () => {
    const sel = document.querySelector('#storeSwitch') as HTMLSelectElement;
    const val = sel?.value;
    if (!val || val === storeId()) return;
    loading = true;
    void client().switchStore(val).then((r) => {
      if (r.token) token = r.token;
      tokenDraft = '';
      // Store scope is server-side; reconnect with the same current credential.
      opsSocket?.reconnect();
      return refresh();
    }).then(() => setStatus(`Switched store`)).catch((e) => setStatus(friendlyError(e))).finally(() => { loading = false; render(); });
  });
  const barcodeSearch = document.querySelector('#invScanBarcode') as HTMLInputElement | null;
  if (barcodeSearch) barcodeSearch.value = invScanBarcode;
  bindEvent(document.querySelector('#signout'), 'click', () => handleUnauthorized('Signed out'));
  bindEvent(document.querySelector('#toggle-open'), 'click', () => {
    const next = store?.isOpen === false;
    if (!window.confirm(next ? 'Reopen store? New orders can arrive again.' : 'Close store? Stops new orders. Not a timed pause.')) return;
    loading = true;
    void client().setStoreOpen(storeId(), next).then((s) => { store = s; }).then(() => refresh()).then(() => setStatus(next ? 'Store open' : 'Store closed')).catch((e) => setStatus(friendlyError(e))).finally(() => { loading = false; render(); });
  });
  bindEvent(document.querySelector('#intakeMode'), 'change', () => {
    const sel = document.querySelector('#intakeMode') as HTMLSelectElement;
    const mode = sel?.value as 'OPEN' | 'BUSY' | 'PAUSED';
    if (!mode || mode === store?.intakeMode) return;
    const msg = mode === 'OPEN' ? 'Open intake? New orders can arrive again.' : mode === 'BUSY' ? 'Mark store busy? New orders pause.' : 'Pause store? New orders pause.';
    if (!window.confirm(msg)) { render(); return; }
    loading = true;
    void client().setStoreIntake(storeId(), mode).then((s) => { store = s; }).then(() => refresh()).then(() => setStatus(`Intake ${mode.toLowerCase()}`)).catch((e) => setStatus(friendlyError(e))).finally(() => { loading = false; render(); });
  });
  bindEvent(document.querySelector('#buyerFilter'), 'input', () => {
    buyerFilter = (document.querySelector('#buyerFilter') as HTMLInputElement).value;
  });
  bindEvent(document.querySelector('#buyerFilter'), 'change', () => {
    buyerFilter = buyerFilter.trim();
    applyFilters();
  });
  bindEvent(document.querySelector('#orderSearch'), 'input', () => {
    orderSearch = (document.querySelector('#orderSearch') as HTMLInputElement).value;
    render();
  });
  bindEvent(document.querySelector('#statusFilter'), 'change', () => {
    statusFilter = (document.querySelector('#statusFilter') as HTMLSelectElement).value;
    applyFilters();
  });
  bindEvent(document.querySelector('#auth-phone'), 'input', () => {
    authPhone = (document.querySelector('#auth-phone') as HTMLInputElement).value.replace(/\D/g, '').slice(0, 10);
  });
  bindEvent(document.querySelector('#auth-code'), 'input', () => {
    authCode = (document.querySelector('#auth-code') as HTMLInputElement).value.replace(/\D/g, '').slice(0, 6);
  });
  bindEvent(document.querySelector('#auth-continue'), 'click', () => {
    loading = true;
    authError = '';
    render();
    const run = authPhase === 'phone'
      ? sendLoginOtp(API_BASE, authPhone).then(() => { authPhase = 'otp'; })
      : verifyLoginOtp(API_BASE, authPhone, authCode, { acceptRoles: ['partner', 'manager'] }).then((session) => {
          if (session.role !== 'partner' && session.role !== 'manager') {
            throw new LoginOtpError(403, 'ROLE_MISMATCH', 'This phone is not a store account');
          }
          token = session.token;
          tokenDraft = session.token;
          /* cookie session; token kept in memory for the socket only */
          authCode = '';
          authPhase = 'phone';
          return refresh();
        });
    void run.then(() => setStatus(authPhase === 'otp' ? 'Code sent' : 'Signed in')).catch((e) => {
      authError = e instanceof LoginOtpError ? e.message : friendlyError(e);
    }).finally(() => { loading = false; render(); });
  });
  bindEvent(document.querySelector('#auth-back'), 'click', () => { authPhase = 'phone'; authCode = ''; authError = ''; render(); });
  bindEvent(document.querySelector('#save'), 'click', () => {
    token = (document.querySelector('#token') as HTMLTextAreaElement).value.trim();
    tokenDraft = token;
    /* pasted token is not a cookie session */
    void refresh().then(() => setStatus('Loaded')).catch((e) => setStatus(friendlyError(e)));
  });
  bindEvent(document.querySelector('#reload'), 'click', () => {
    void refresh().then(() => setStatus('Reloaded')).catch((e) => setStatus(friendlyError(e)));
  });
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      activeTab = (btn as HTMLElement).dataset['tab']!;
      render();
      if (activeTab === 'inventory' && stockProducts.length === 0 && !stockLoading && !stockError) {
        void loadStock(true);
      }
    });
  });
  bindEvent(document.querySelector('#stockMore'), 'click', () => { void loadStock(false); });
  bindEvent(document.querySelector('#stockRetry'), 'click', () => { void loadStock(true); });
  document.querySelectorAll('[data-accept]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      if (!me || !['partner', 'manager', 'admin'].includes(me.role)) {
        setStatus('This role cannot accept grocery orders');
        return;
      }
      const id = (btn as HTMLElement).dataset['accept']!;
      loading = true;
      void client().transitionOrderStatus(id, 'STORE_ACCEPTED').then(() => refresh()).then(() => setStatus(`Accepted ${short(id)}`)).catch((e) => {
        setStatus(actionError(e));
        return undefined;
      }).finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-decline]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['decline']!;
      if (!window.confirm('Decline this order? Paid orders trigger auto-refund.')) return;
      loading = true;
      void client().cancelOrder(id, { reason: 'Declined by store' })
        .then(() => refresh())
        .then(() => setStatus(`Declined ${short(id)}`))
        .catch((e) => setStatus(actionError(e)))
        .finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-complete-return]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['completeReturn']!;
      loading = true;
      void client().completeOrderReturn(id).then((o) => {
        const refund = o.refund?.paymentStatus === 'REFUNDED' ? ` · refunded ${o.refund.amountPaisa}p` : '';
        return refresh().then(() => setStatus(`Return complete ${short(id)} · ${o.status}${refund}`));
      }).catch((e) => setStatus(actionError(e))).finally(() => { loading = false; render(); });
    });
  });
  // NOTE: rider assignment is owned by Dispatch (rider/dispatch surfaces), not the
  // partner console — see the Dispatch tab for the ops queue. Removed the inline
  // "Assign" action that walked PICKING→PACKED→assign from the Orders tab.
  document.querySelectorAll('[data-restock]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const sid = storeId();
      const productId = (btn as HTMLElement).dataset['restock']!;
      const name = products.find((p) => p.id === productId)?.name ?? short(productId);
      if (!sid || !window.confirm(`Add 10 units of ${name}?`)) return;
      const scope = JSON.stringify(['restock', sid, productId, 10]);
      loading = true;
      render();
      void runIdempotentMutation(stockMutationAttempts, scope, (idempotencyKey) =>
        client().restockInventory(sid, productId, 10, { idempotencyKey }),
      ).then((result) => {
        if (!result) { setStatus('This stock update is already being submitted'); return; }
        return refresh().then(
          () => setStatus(`Restocked +10 ${short(productId)}`),
          () => setStatus(`Restocked +10 ${short(productId)} · stock refresh failed; retry refresh to confirm the latest level`),
        );
      }).catch((e) => setStatus(friendlyError(e))).finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-restock50]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const sid = storeId();
      const productId = (btn as HTMLElement).dataset['restock50']!;
      const name = products.find((p) => p.id === productId)?.name ?? short(productId);
      if (!sid || !window.confirm(`Add 50 units of ${name}?`)) return;
      const scope = JSON.stringify(['restock', sid, productId, 50]);
      loading = true;
      render();
      void runIdempotentMutation(stockMutationAttempts, scope, (idempotencyKey) =>
        client().restockInventory(sid, productId, 50, { idempotencyKey }),
      ).then((result) => {
        if (!result) { setStatus('This stock update is already being submitted'); return; }
        return refresh().then(
          () => setStatus(`Restocked +50 ${short(productId)}`),
          () => setStatus(`Restocked +50 ${short(productId)} · stock refresh failed; retry refresh to confirm the latest level`),
        );
      }).catch((e) => setStatus(friendlyError(e))).finally(() => { loading = false; render(); });
    });
  });
  bindEvent(document.querySelector('#countToggle'), 'click', () => {
    countMode = !countMode;
    if (!countMode) countDraft.clear();
    render();
  });
  document.querySelectorAll('[data-count]').forEach((inp) => {
    bindEvent(inp, 'input', () => {
      const el = inp as HTMLInputElement;
      countDraft.set(el.dataset['count']!, el.value);
      const post = document.querySelector('#countPost');
      if (post) post.textContent = `Post count (${[...countDraft.values()].filter((v) => v !== '').length} lines)`;
    });
  });
  bindEvent(document.querySelector('#countPost'), 'click', () => {
    if (!canMutateStock(stockLevelsSyncedAt !== null, Boolean(storeId()), stockLevelsError)) {
      setStatus('Stock levels are not confirmed for this store. Retry before posting counts');
      return;
    }
    const allLines = [...countDraft.entries()]
      .filter(([, v]) => v !== '')
      .map(([productId, v]) => ({ productId, countedQty: Number(v) }))
      .sort((a, b) => a.productId.localeCompare(b.productId));
    if (allLines.length === 0) { setStatus('Type a counted qty first — blank lines stay unchanged'); return; }
    const lines = allLines.slice(0, 50);
    const remainingCount = allLines.length - lines.length;
    if (lines.some((line) => !Number.isSafeInteger(line.countedQty) || line.countedQty < 0)) {
      setStatus('Every count must be a whole number at or above zero');
      return;
    }
    if (!window.confirm(`Post ${lines.length} count line(s)? ${remainingCount ? `${remainingCount} additional line(s) will remain in this draft.` : 'Uncounted lines stay as they are.'}`)) return;
    const sid = storeId();
    if (!sid) { setStatus('Select a store before posting counts'); return; }
    const scope = JSON.stringify(['count', sid, lines]);
    loading = true;
    render();
    void runIdempotentMutation(stockMutationAttempts, scope, (idempotencyKey) =>
      client().postInventoryCount(sid, lines, { idempotencyKey }),
    ).then((result) => {
      if (!result) { setStatus('This count is already being submitted'); return; }
      for (const line of lines) countDraft.delete(line.productId);
      if (remainingCount === 0) {
        countDraft.clear();
        countMode = false;
      }
      return refresh().then(
        () => setStatus(`Count posted for ${result.counted} line(s)${remainingCount ? `; ${remainingCount} line(s) remain in the draft` : ''}`),
        () => setStatus(`Count saved for ${result.counted} line(s)${remainingCount ? `; ${remainingCount} line(s) remain in the draft` : ''} · stock refresh failed; retry refresh to confirm the latest level`),
      );
    }).catch((e) => setStatus(friendlyError(e)))
      .finally(() => { loading = false; render(); });
  });
  bindEvent(document.querySelector('#invCamBtn'), 'click', () => {
    // Native BarcodeDetector only — no JS scanner lib. Unsupported browser says so.
    const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> } }).BarcodeDetector;
    if (!BD || !navigator.mediaDevices?.getUserMedia) {
      setStatus('Camera scan needs BarcodeDetector (Chrome/Android) — type the GTIN instead');
      return;
    }
    const video = document.createElement('video');
    video.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;object-fit:cover;z-index:99;background:#000';
    const close = () => { stream?.getTracks().forEach((t) => t.stop()); video.remove(); btnClose?.remove(); };
    let stream: MediaStream | null = null;
    let btnClose: HTMLButtonElement | null = null;
    const detector = new BD({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code', 'itf'] });
    void navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }).then((s) => {
      stream = s;
      video.srcObject = s;
      document.body.appendChild(video);
      void video.play();
      btnClose = document.createElement('button');
      btnClose.textContent = 'Close camera';
      btnClose.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);z-index:100';
      btnClose.addEventListener('click', close);
      document.body.appendChild(btnClose);
      const tick = () => {
        if (!video.isConnected) return;
        void detector.detect(video).then((codes) => {
          const hit = codes[0]?.rawValue?.trim();
          if (hit) {
            close();
            invScanBarcode = hit;
            loading = true;
            void resolveStockBarcode(hit).finally(() => { loading = false; render(); });
            return;
          }
          requestAnimationFrame(tick);
        }).catch(() => requestAnimationFrame(tick));
      };
      requestAnimationFrame(tick);
    }).catch(() => setStatus('Camera permission denied — type the GTIN instead'));
  });
  bindEvent(document.querySelector('#clearFilters'), 'click', () => {
    buyerFilter = '';
    statusFilter = '';
    orderSearch = '';
    void refresh().then(() => setStatus('Filters cleared')).catch((e) => setStatus(friendlyError(e)));
  });
  bindEvent(document.querySelector('#dash-accept'), 'click', () => {
    activeTab = 'orders';
    statusFilter = 'PAYMENT_CONFIRMED';
    void refresh().then(() => setStatus('Showing orders waiting to be accepted')).catch((e) => setStatus(friendlyError(e)));
  });
  bindEvent(document.querySelector('#dash-accept-all'), 'click', () => {
    if (!me || !['partner', 'manager', 'admin'].includes(me.role)) {
      setStatus('This role cannot accept grocery orders');
      return;
    }
    if (acceptanceQueueUnavailable || attentionOrdersCapped) {
      setStatus('Acceptance queue is unavailable or capped. Review Orders before using bulk acceptance.');
      return;
    }
    const ids = pendingAcceptance(attentionOrders).map((o) => String(o.id));
    if (!ids.length) return;
    if (!window.confirm(`Accept all ${ids.length} orders waiting for acceptance?`)) return;
    loading = true;
    render();
    void Promise.allSettled(
      ids.map((id) => client().transitionOrderStatus(id, 'STORE_ACCEPTED')),
    )
      .then((results) => {
        const ok = results.filter((r) => r.status === 'fulfilled').length;
        const fail = results.length - ok;
        return refresh().then(() => setStatus(`Accepted ${ok} order(s)${fail ? ` · ${fail} failed (already handled or stale)` : ''}`));
      })
      .catch((e) => setStatus(friendlyError(e)))
      .finally(() => { loading = false; render(); });
  });
  bindEvent(document.querySelector('#auto-assign'), 'click', () => {
    loading = true;
    void client().autoAssignDispatch().then((r) => refresh().then(() => r)).then((r) => setStatus(`Auto-assigned ${r.count} order(s)`)).catch((e) => setStatus(friendlyError(e))).finally(() => { loading = false; render(); });
  });
  document.querySelectorAll('[data-offer]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['offer']!;
      loading = true;
      void client().createDispatchOffers(id).then((r) => refresh().then(() => r)).then((r) => setStatus(`Offered ${short(id)} to ${r.count} rider(s)`)).catch((e) => setStatus(friendlyError(e))).finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-dispatch]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['dispatch']!;
      loading = true;
      void client().assignDispatch(id).then((a) => refresh().then(() => a)).then((a) => setStatus(`Dispatched ${short(id)} · rider ${short(String(a.riderId ?? '—'))}`)).catch((e) => setStatus(friendlyError(e))).finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-timeline]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['timeline']!;
      if (expandedOrder === id) {
        expandedOrder = null;
        render();
        return;
      }
      expandedOrder = id;
      if (timelineById.has(id)) {
        render();
        return;
      }
      loading = true;
      render();
      void client().getOrderTimeline(id)
        .then((tl) => { timelineById.set(id, tl); })
        .then(() => client().getOrderPicklist(id).then((p) => { picklistById.set(id, p); }).catch(() => undefined))
        .catch((e) => setStatus(friendlyError(e)))
        .finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-supply-accept]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['supplyAccept']!;
      loading = true;
      void client().transitionSupplyOrder(id, 'ACCEPTED').then(() => refresh()).then(() => setStatus(`Supply ${short(id)} accepted`)).catch((e) => setStatus(friendlyError(e))).finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-supply-reject]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['supplyReject']!;
      loading = true;
      void client().transitionSupplyOrder(id, 'REJECTED').then(() => refresh()).then(() => setStatus(`Supply ${short(id)} rejected`)).catch((e) => setStatus(friendlyError(e))).finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-supply-fulfill]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['supplyFulfill']!;
      loading = true;
      void client().transitionSupplyOrder(id, 'FULFILLED').then(() => refresh()).then(() => setStatus(`Supply ${short(id)} fulfilled`)).catch((e) => setStatus(friendlyError(e))).finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-markread]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['markread']!;
      const n = notifications.find((x) => String(x.id) === id);
      loading = true;
      void client().markNotificationRead(id)
        .then(() => refresh())
        .then(() => { setStatus(`Marked ${short(id)} read`); openNotification(n); })
        .catch((e) => setStatus(friendlyError(e)))
        .finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-open-notif]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['openNotif']!;
      const n = notifications.find((x) => String(x.id) === id);
      if (!n) { openNotification(undefined); return; }
      if (n.read) { openNotification(n); return; }
      loading = true;
      void client().markNotificationRead(id)
        .then(() => refresh())
        .then(() => { setStatus(`Marked ${short(id)} read`); openNotification(n); })
        .catch((e) => setStatus(friendlyError(e)))
        .finally(() => { loading = false; render(); });
    });
  });
  bindEvent(document.querySelector('#markall'), 'click', () => {
    loading = true;
    void client().markAllNotificationsRead().then((r) => refresh().then(() => r)).then((r) => setStatus(`Marked ${r.updated} notification(s) read`)).catch((e) => setStatus(friendlyError(e))).finally(() => { loading = false; render(); });
  });
  bindEvent(document.querySelector('#themeToggle'), 'click', () => {
    const dark = document.documentElement.classList.toggle('dark');
    try { localStorage.setItem('faltu_partner_theme', dark ? 'dark' : 'light'); } catch { /* private mode */ }
    render();
  });

  restoreFocus(focus);
}

function renderOrders(): string {
  const statusChoices = ['', ...OPEN_ORDER_STATUSES, 'DELIVERED', 'CANCELLED', 'RETURN_REQUESTED'];
  const filtered = sortOrdersForOps(orders).filter((o) => matchesOrderSearch(orderSearch, [
    o.id,
    o.buyerId,
    (o as Order & { userId?: string }).userId,
    ...(o.items ?? []).flatMap((item) => [
      item.productId,
      item.name,
      products.find((p) => p.id === item.productId)?.name,
      products.find((p) => p.id === item.productId)?.brand,
      products.find((p) => p.id === item.productId)?.barcode,
      products.find((p) => p.id === item.productId)?.category,
      products.find((p) => p.id === item.productId)?.variantLabel,
      products.find((p) => p.id === item.productId)?.packSize,
    ]),
  ]));
  const shown = filtered.slice(0, 50);
  return `
    <section class="card" aria-busy="${loading}">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Orders (${filtered.length})${buyerFilter ? ` · buyer <code>${short(buyerFilter)}</code>` : ''}${statusFilter ? ` · ${escapeHtml(statusLabel(statusFilter))}` : ''}</h2>
      ${ordersCapped ? '<p class="data-unavailable" role="status">This result reached the 200-order limit. Older matching orders may be omitted; narrow the status or buyer filter before assuming an order is missing.</p>' : ''}
      <div class="row" style="gap:.35rem;align-items:end;flex-wrap:wrap">
        <label class="field">Search orders
          <input id="orderSearch" data-focus-key="orderSearch" value="${escapeHtml(orderSearch)}" placeholder="Order ID, buyer, product or barcode" autocomplete="off" />
        </label>
        <label class="field">Status
          <select id="statusFilter" data-focus-key="statusFilter">
            ${statusChoices.map((s) => `<option value="${s}"${s === statusFilter ? ' selected' : ''}>${s ? statusLabel(s) : 'All'}</option>`).join('')}
          </select>
        </label>
        <label class="field">Buyer id
          <input id="buyerFilter" data-focus-key="buyerFilter" value="${escapeHtml(buyerFilter)}" placeholder="empty = all" style="min-width:14rem" />
        </label>
        ${(buyerFilter || statusFilter || orderSearch.trim()) ? '<button type="button" class="ghost" id="clearFilters">Clear</button>' : ''}
      </div>
      <div class="table-scroll">
      <table aria-label="Store orders">
        <thead><tr><th scope="col">Id</th><th scope="col">Status</th><th scope="col">Items</th><th scope="col">Total</th><th scope="col">Placed</th><th scope="col">Actions</th></tr></thead>
        <tbody>
          ${shown.length ? shown.map((o) => {
            const subCount = (o.items ?? []).filter((it) => it.substituteOfProductId).length;
            const lines = (o.items ?? []).map((it) => {
              const p = products.find((x) => x.id === it.productId);
              const name = String(p?.name ?? short(it.productId));
              return `${it.quantity}× ${name}${it.substituteOfProductId ? ' ⇄' : ''}`;
            }).join(' · ');
            const tone = statusTone(String(o.status));
            const sla = store?.slaMinutes && store.slaMinutes > 0 ? store.slaMinutes : 0;
            const ageMin = o.status === 'PAYMENT_CONFIRMED' && o.createdAt
              ? Math.max(0, Math.round((Date.now() - Date.parse(String(o.createdAt))) / 60_000))
              : 0;
            const urgency = slaUrgency(ageMin, sla);
            const open = expandedOrder === String(o.id);
            const tl = timelineById.get(String(o.id));
            const oid = String(o.id);
            return `
            <tr>
              <td><strong>${escapeHtml(orderGlance(o.items, (id) => products.find((p) => p.id === id)?.name ?? undefined) || short(oid))}</strong><br/><code title="${o.id}">${short(oid)}</code></td>
              <td class="nowrap"><span class="badge${tone ? ` status-${tone}` : ''}">${escapeHtml(statusLabel(String(o.status)))}</span>${urgency.label ? ` <span class="badge ${urgency.kind === 'over' ? 'status-error' : 'status-warning'}">${escapeHtml(urgency.label)}</span>` : ''}${subCount > 0 ? ` <span class="badge">${subCount} sub</span>` : ''}</td>
              <td class="muted" style="max-width:24rem">${escapeHtml(lines || '—')}${o.deliveryNote ? ` · "${escapeHtml(String(o.deliveryNote).slice(0, 30))}"` : ''}</td>
              <td class="nowrap">${escapeHtml(paisa(o.totalPaisa ?? 0))}</td>
              <td class="muted nowrap">${escapeHtml(relativeTime(o.createdAt) || '—')}</td>
              <td class="row">
                ${showsOpsMutations(surfaceFor(me?.role)) && o.status === 'PAYMENT_CONFIRMED' && (me?.role === 'partner' || me?.role === 'manager' || me?.role === 'admin') ? `<button type="button" data-accept="${o.id}" aria-label="Accept order ${short(oid)}"${lock()}>Accept</button>` : ''}

                ${showsOpsMutations(surfaceFor(me?.role)) && o.status === 'STORE_ACCEPTED' ? '<span class="badge status-info">Waiting for picker</span>' : ''}
                ${showsOpsMutations(surfaceFor(me?.role)) && o.status === 'PICKING' ? '<span class="badge status-info">Picking in progress</span>' : ''}
                ${showsOpsMutations(surfaceFor(me?.role)) && o.status === 'PACKING' ? '<span class="badge status-info">Packing in progress</span>' : ''}
                ${showsOpsMutations(surfaceFor(me?.role)) && CANCELLABLE.includes(String(o.status)) ? `<button type="button" class="danger" data-decline="${o.id}" aria-label="Decline order ${short(oid)}"${lock()}>Decline</button>` : ''}
                ${o.status === 'RETURN_REQUESTED' ? `${evidenceThumb(returnsById.get(oid))}<button type="button" data-complete-return="${o.id}" aria-label="Complete return for order ${short(oid)}"${lock()}>Complete return</button>` : ''}
                <button type="button" class="ghost" data-timeline="${o.id}" aria-expanded="${open}"${open ? ` aria-controls="tl-${short(oid)}"` : ''} aria-label="Timeline — order ${short(oid)}"${lock()}>Timeline</button>
              </td>
            </tr>
            ${
              open
                ? `<tr id="tl-${short(oid)}"><td colspan="6">
                     <h3 style="margin:.2rem 0 .4rem;font-size:.85rem">Status timeline</h3>
                     ${
                       tl
                         ? `<p class="muted" style="margin:0 0 .3rem">current: <span class="badge">${escapeHtml(statusLabel(tl.status))}</span></p>
                            <ol class="muted" style="margin:0;padding-left:1.2rem;font-size:.85rem">
                              ${tl.events.map((e) => `<li>${escapeHtml(statusLabel(e.fromStatus))} → ${escapeHtml(statusLabel(e.toStatus))}${(e as { createdAt?: string }).createdAt ? ` · ${escapeHtml(relativeTime((e as { createdAt?: string }).createdAt) || '')}` : ''}</li>`).join('') || '<li>no events yet</li>'}
                            </ol>`
                         : '<p class="muted" style="margin:0">Loading timeline…</p>'
                     }
                     ${(() => {
                       const pl = picklistById.get(oid);
                       if (!pl || !pl.items?.length) return '<p class="muted" style="margin:.4rem 0 0;font-size:.85rem">No picklist</p>';
                       const done = pl.items.reduce((s: number, it: any) => s + (it.pickedQty ?? 0), 0);
                       const total = pl.items.reduce((s: number, it: any) => s + (it.quantity ?? 0), 0);
                       return `<p class="muted" style="margin:.4rem 0 0;font-size:.85rem">Picklist: ${done}/${total} units picked</p>
                               <table><tbody>${pl.items.map((it: any) => `<tr><td>${escapeHtml((o.items?.find((x) => x.productId === it.productId)?.name ?? short(it.productId)))}</td><td>${it.pickedQty}/${it.quantity}</td></tr>`).join('')}</tbody></table>`;
                     })()}
                   </td></tr>`
                : ''
            }`;
          }).join('') : loading
            ? skeletonRows(5, 6)
            : (buyerFilter || statusFilter)
              ? `<tr><td colspan="6" class="muted">${orderSearch.trim() ? 'No orders match this search' : 'No orders match — clear filters'}</td></tr>`
              : '<tr><td colspan="6" class="muted">No store orders yet</td></tr>'}
        </tbody>
      </table>
      </div>
      ${filtered.length > 50 ? `<p class="muted" style="margin:.5rem 0 0;font-size:.85rem">Showing 50 of ${filtered.length} matches — refine search or status</p>` : ''}
    </section>`;
}

function renderDispatch(): string {
  return `
    <section class="card" aria-busy="${loading}">
      <h2 style="margin:0 0 .5rem;font-size:1rem">Rider loads${refreshIssues.includes('Rider availability') ? ' · unavailable' : ` (${riderLoads.length})`}</h2>
      <table aria-label="Rider loads">
        <thead><tr><th scope="col">Rider</th><th scope="col">Active</th><th scope="col">km</th><th scope="col">Vehicle</th></tr></thead>
        <tbody>
          ${refreshIssues.includes('Rider availability') ? '<tr><td colspan="4" class="muted">Rider availability is unavailable. Retry refresh before assigning deliveries.</td></tr>' : riderLoads.length ? riderLoads.map((r) => `
            <tr>
              <td><code>${short(r.riderId)}</code></td>
              <td><span class="badge${r.active > 0 ? ' status-info' : ''}">${r.active}</span></td>
              <td class="muted">${r.distanceKm != null ? r.distanceKm : '—'}</td>
              <td class="muted">${r.vehicleType ? escapeHtml(r.vehicleType) : '—'}</td>
            </tr>`).join('') : '<tr><td colspan="4" class="muted">No riders online</td></tr>'}
        </tbody>
      </table>
    </section>
    <section class="card" aria-busy="${loading}">
      <div class="row" style="justify-content:space-between;align-items:center;margin:0 0 .6rem">
        <h2 style="margin:0;font-size:1rem">Dispatch queue${refreshIssues.includes('Dispatch queue') ? ' · unavailable' : ` (${dispatchQueue.length})`}</h2>
        <button type="button" id="auto-assign" class="ghost"${lock()}>Auto-assign</button>
      </div>
      <table aria-label="Dispatch queue">
        <thead><tr><th scope="col">Order</th><th scope="col">Status</th><th scope="col">Rider</th><th scope="col">Actions</th></tr></thead>
        <tbody>
          ${refreshIssues.includes('Dispatch queue') ? '<tr><td colspan="4" class="muted">Dispatch queue unavailable. Retry refresh before assigning deliveries.</td></tr>' : dispatchQueue.length ? dispatchQueue.map((q) => {
            const rider = q.assignment?.riderId ? short(String(q.assignment.riderId)) : '—';
            const canAssign = String(q.status) === 'PACKED';
            const tone = statusTone(String(q.status));
            return `
            <tr>
              <td><code>${short(String(q.id))}</code></td>
              <td><span class="badge${tone ? ` status-${tone}` : ''}">${escapeHtml(statusLabel(String(q.status)))}</span></td>
              <td class="muted">${escapeHtml(rider)}</td>
              <td>
                ${canAssign ? `<button type="button" data-dispatch="${q.id}" aria-label="Dispatch order ${short(String(q.id))}"${lock()}>Dispatch</button><button type="button" class="ghost" data-offer="${q.id}" aria-label="Offer order ${short(String(q.id))} to riders"${lock()}>Offer</button>` : q.assignment ? '<span class="badge status-success">assigned</span>' : ''}
              </td>
            </tr>`;
          }).join('') : loading ? skeletonRows(3, 4) : '<tr><td colspan="4" class="muted">Empty (pack orders first)</td></tr>'}
        </tbody>
      </table>
    </section>`;
}

function renderInventory(): string {
  const stockLevelsReady = canMutateStock(stockLevelsSyncedAt !== null, Boolean(storeId()), stockLevelsError);
  return `
    <section class="card" aria-busy="${loading}">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Stock</h2>
      <p class="muted" style="margin:0 0 .5rem">Out, then low (≤${LOW_STOCK_QTY} on this screen, not a server rule). +10/+50 is a restock, not a count. Count mode posts an absolute shelf count for the lines you type; lines you leave blank are unchanged.</p>
      <div class="row" style="gap:.35rem;align-items:end;flex-wrap:wrap;margin-bottom:.5rem">
        <label class="field">Search
          <input id="stockQuery" data-focus-key="stockQuery" value="${escapeHtml(stockQuery)}" placeholder="name, SKU, barcode, category" style="min-width:12rem" />
        </label>
      </div>
      <div class="row" style="gap:.35rem;align-items:end;flex-wrap:wrap;margin-bottom:.5rem">
        <label class="field">Scan barcode
          <input id="invScanBarcode" data-focus-key="invScanBarcode" value="${escapeHtml(invScanBarcode)}" placeholder="GTIN" />
        </label>
        <button type="button" id="invScanBtn"${lock()}>Find</button>
        <button type="button" id="invCamBtn" class="ghost"${lock()}>Camera</button>
        ${invScanResult ? `<span class="badge">${escapeHtml(invScanResult)}</span>` : ''}${scanLookupError ? `<span role="alert" class="muted">${escapeHtml(scanLookupError)}</span>` : ''}
        ${invScanHit ? `<span class="badge">${scanInventoryLevel ? `${scanInventoryLevel.available} avail` : scanInventoryError ? 'Availability unavailable' : 'Loading availability…'}</span>${scanInventoryError ? `<span role="status" class="muted">${escapeHtml(scanInventoryError)}</span>` : ''}<button type="button" id="scanRestock10"${lock() || !scanInventoryLevel ? ' disabled' : ''}>+10</button><input id="scanCountQty" value="${escapeHtml(invScanCount)}" placeholder="count" inputmode="numeric" style="width:5rem" /><button type="button" id="scanCountPost"${lock() || !scanInventoryLevel || !!scanInventoryError ? ' disabled' : ''}>Post count</button>` : ''}
        <button type="button" id="countToggle" class="${countMode ? '' : 'ghost'}"${lock() || !stockLevelsReady ? ' disabled' : ''}>${countMode ? 'Count mode: on' : 'Count mode'}</button>
        ${countMode ? `<button type="button" id="countPost"${lock() || !stockLevelsReady ? ' disabled' : ''}>Post count (${[...countDraft.values()].filter((v) => v !== '').length} lines)</button>` : ''}
      </div>
      ${stockLevelsError ? `<p class="data-unavailable" role="alert">Stock quantities could not be loaded: ${escapeHtml(stockLevelsError)}. Quantities and stock adjustments are disabled until you retry.</p><button type="button" class="ghost" id="stockRetry"${stockLoading ? ' disabled' : ''}>Retry stock levels</button>` : ''}
      <table aria-label="Store inventory">
        <thead><tr><th scope="col">Product</th><th scope="col">On hand</th><th scope="col">Avail</th><th scope="col">Reserved</th><th scope="col">Consumed</th><th scope="col">Actions</th></tr></thead>
        <tbody>
          ${stockLoading && stockProducts.length === 0 ? skeletonRows(4, 6) : stockError ? `<tr><td colspan="6" class="muted">Failed to load stock — ${escapeHtml(stockError)} <button type="button" class="ghost" id="stockRetry">Retry</button></td></tr>` : stockProducts.length ? [...stockProducts].map((p) => {
            const level = presentStockLevel(invFor(String(p.id)), stockLevelsReady, LOW_STOCK_QTY);
            const actionLock = lock() || !stockLevelsReady || level.state !== 'ready' ? ' disabled' : '';
            return `
            <tr>
              <td>${escapeHtml(p.name)}<br/><span class="muted">${escapeHtml([p.brand, p.packSize, p.pricePaisa != null ? paisa(p.pricePaisa) : '', p.location, p.barcode ? `scan:${p.barcode}` : ''].filter(Boolean).join(' · ') || 'No pack or price on file')}</span></td>
              <td>${level.state === 'ready' ? level.onHand : '—'}</td>
              <td>${level.state === 'ready' ? `<span class="badge ${level.tone === 'error' ? 'status-error' : level.tone === 'warning' ? 'status-warning' : 'status-success'}">${level.available} ${level.label}</span>` : '<span class="badge status-warning">Unavailable</span>'}</td>
              <td>${level.state === 'ready' ? level.reserved : '—'}</td>
              <td class="muted">${level.state === 'ready' ? level.consumed : '—'}</td>
              <td>${
                countMode
                  ? `<input type="number" min="0" step="1" inputmode="numeric" data-count="${p.id}" data-focus-key="count-${p.id}" value="${escapeHtml(countDraft.get(String(p.id)) ?? '')}" placeholder="counted" aria-label="Counted quantity for ${escapeHtml(p.name)}"${actionLock}/>`
                  : `<button type="button" data-restock="${p.id}" aria-label="+10, restock 10 units of ${escapeHtml(p.name)}"${actionLock}>+10</button>
                <button type="button" class="ghost" data-restock50="${p.id}" aria-label="+50, restock 50 units of ${escapeHtml(p.name)}"${actionLock}>+50</button>`
              }</td>
            </tr>`;
          }).join('') : stockLoading ? '' : stockQuery.trim() ? '<tr><td colspan="6" class="muted">No products match — clear search</td></tr>' : '<tr><td colspan="6" class="muted">No products</td></tr>'}
        </tbody>
      </table>
      ${stockHasMore ? `<div class="row" style="margin-top:.5rem"><button type="button" id="stockMore"${lock() || stockLoading ? ' disabled' : ''}>Load more</button>${stockLoading ? '<span class="muted">Loading…</span>' : ''}</div>` : ''}
      ${stockProducts.length ? `<p class="muted" style="margin:.4rem 0 0;font-size:.75rem">Showing ${stockProducts.length} · stock levels ${stockLevelsSyncedAt && !stockLevelsError ? `updated ${escapeHtml(relativeTime(stockLevelsSyncedAt) || 'just now')}` : 'not confirmed'}</p>` : ''}
    </section>`;
}

function renderStore(): string {
  const summary = summarizeOrders(orders);
  const stock = stockSummary
    ? {
        outCount: stockSummary.outCount,
        lowCount: stockSummary.lowCount,
        tone: stockSummary.outCount ? 'status-error' : stockSummary.lowCount ? 'status-warning' : 'status-success',
        label: stockSummary.outCount ? `${stockSummary.outCount} out of stock` : stockSummary.lowCount ? `${stockSummary.lowCount} low stock` : 'stock healthy',
        unavailable: refreshIssues.includes('Stock summary'),
      }
    : { outCount: 0, lowCount: 0, tone: 'status-warning', label: 'stock status unavailable', unavailable: true };

  return `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Store summary</h2>
      ${
        me?.storeId
          ? `<dl class="row" style="gap:1.4rem;flex-wrap:wrap;margin:0 0 .6rem">
              <div><dt class="muted" style="font-size:.75rem">Store</dt><dd style="margin:.1rem 0 0">${store?.name ? escapeHtml(store.name) : `<code title="${escapeHtml(String(me.storeId))}">${short(String(me.storeId))}</code>`}${store?.openNow === true ? ' · Open' : store?.openNow === false ? ' · Closed' : ''}</dd></div>
              <div><dt class="muted" style="font-size:.75rem">Role</dt><dd style="margin:.1rem 0 0"><span class="badge">${escapeHtml(me.role)}</span></dd></div>
              <div><dt class="muted" style="font-size:.75rem">Catalog</dt><dd style="margin:.1rem 0 0">${products.length} product(s)</dd></div>
              <div><dt class="muted" style="font-size:.75rem">Inventory</dt><dd style="margin:.1rem 0 0">${stock.unavailable ? '<span class="badge status-warning">unavailable</span>' : `${inventory.length} tracked${stock.outCount ? ` · <span class="badge status-error">${stock.outCount} out</span>` : stock.lowCount ? ` · <span class="badge status-warning">${stock.lowCount} low</span>` : ' · <span class="badge status-success">healthy</span>'}`}</dd></div>
              <div><dt class="muted" style="font-size:.75rem">Orders</dt><dd style="margin:.1rem 0 0">${summary.total} total · ${summary.unaccepted} to accept</dd></div>
              <div><dt class="muted" style="font-size:.75rem">Dispatch</dt><dd style="margin:.1rem 0 0">${refreshIssues.includes('Dispatch queue') ? 'Queue unavailable' : `${dispatchQueue.length} queued`} · ${refreshIssues.includes('Rider availability') ? 'rider data unavailable' : `${riderLoads.length} riders`}</dd></div>
            </dl>`
          : '<p class="muted">Token has no storeId — mint a store-scoped partner token</p>'
      }
      <p class="muted" style="margin:0;font-size:.85rem">Store editing coming soon — catalog edits go through the catalog service.</p>
    </section>`;
}

function renderSupply(): string {
  if (!supplyAvailable) {
    return `
      <section class="card">
        <h2 style="margin:0 0 .6rem;font-size:1rem">Supply orders · unavailable</h2>
        <p class="data-unavailable" role="status">Supply data could not be loaded in this session. This may be an unavailable endpoint or a temporary request failure; retry before treating the queue as empty.</p>
      </section>`;
  }
  return `
    <section class="card" aria-busy="${loading}">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Supply orders (${supplyOrders.length})</h2>
      <p class="muted" style="margin:0 0 .5rem">Incoming stock from suppliers</p>
      <table aria-label="Supply orders">
        <thead><tr><th scope="col">Id</th><th scope="col">Supplier</th><th scope="col">Status</th><th scope="col">Gross</th><th scope="col">Commission</th><th scope="col">Net</th><th scope="col">Actions</th></tr></thead>
        <tbody>
          ${supplyOrders.length ? supplyOrders.map((s) => `
            <tr>
              <td><code title="${s.id}">${short(String(s.id))}</code></td>
              <td><code title="${s.supplierId}">${short(String(s.supplierId))}</code></td>
              <td><span class="badge">${escapeHtml(s.status)}</span></td>
              <td>${escapeHtml(paisa(s.grossPaisa))}</td>
              <td class="muted">${escapeHtml(paisa(s.commissionPaisa))}</td>
              <td>${escapeHtml(paisa(s.netPaisa))}</td>
              <td class="row">
                ${s.status === 'PENDING' ? `<button type="button" data-supply-accept="${s.id}" aria-label="Accept supply order ${short(String(s.id))}"${lock()}>Accept</button><button type="button" class="ghost" data-supply-reject="${s.id}" aria-label="Reject supply order ${short(String(s.id))}"${lock()}>Reject</button>` : ''}
                ${s.status === 'ACCEPTED' ? `<button type="button" data-supply-fulfill="${s.id}" aria-label="Fulfill — supply order ${short(String(s.id))}"${lock()}>Fulfill</button>` : ''}
              </td>
            </tr>`).join('') : loading ? skeletonRows(3, 7) : '<tr><td colspan="7" class="muted">No supply orders</td></tr>'}
        </tbody>
      </table>
    </section>`;
}

function renderStatements(): string {
  if (!statementsAvailable) {
    return `
      <section class="card">
        <h2 style="margin:0 0 .6rem;font-size:1rem">Supplier statements · unavailable</h2>
        <p class="data-unavailable" role="status">Settlement data could not be loaded in this session. This may be an unavailable endpoint or a temporary request failure; retry before assuming there are no statements.</p>
      </section>`;
  }
  return `
    <section class="card" aria-busy="${loading}">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Supplier statements (${statements.length})</h2>
      <p class="muted" style="margin:0 0 .5rem">Settlement cycles — gross, commission, net</p>
      <table aria-label="Settlement statements">
        <thead><tr><th scope="col">Id</th><th scope="col">Period</th><th scope="col">Gross</th><th scope="col">Commission</th><th scope="col">Deductions</th><th scope="col">Net</th><th scope="col">Status</th></tr></thead>
        <tbody>
          ${statements.length ? statements.map((s) => `
            <tr>
              <td><code title="${s.id}">${short(String(s.id))}</code></td>
              <td class="muted">${s.cycleStart.slice(0, 10)} → ${s.cycleEnd.slice(0, 10)}</td>
              <td>${escapeHtml(paisa(s.grossPaisa))}</td>
              <td class="muted">${escapeHtml(paisa(s.commissionPaisa))}</td>
              <td class="muted">${escapeHtml(paisa(s.deductionsPaisa))}</td>
              <td>${escapeHtml(paisa(s.netPaisa))}</td>
              <td><span class="badge">${escapeHtml(s.status)}</span></td>
            </tr>`).join('') : loading ? skeletonRows(3, 7) : '<tr><td colspan="7" class="muted">No statements yet</td></tr>'}
        </tbody>
      </table>
    </section>`;
}

function renderAudit(): string {
  const disc = reconcileReport?.discrepancies ?? [];
  const stuck = reconcileReport?.stuckOperations ?? [];
  return `
    <section class="card" aria-busy="${loading}">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Reconciliation (read-only)</h2>
      <p class="muted" style="margin:0 0 .5rem">Never mutates stock. Stale data? Last sync ${lastSyncAt ? escapeHtml(relativeTime(lastSyncAt) || 'just now') : 'unknown'}.</p>
      ${reconcileReport && !refreshIssues.includes('Stock reconciliation') ? `<p class="muted" style="margin:0 0 .5rem;font-size:.8rem">Checked ${escapeHtml(relativeTime(reconcileReport.checkedAt) || reconcileReport.checkedAt)}</p>` : ''}${refreshIssues.includes('Stock reconciliation') ? '<p class="data-unavailable" role="alert">Reconciliation could not be refreshed. Existing values are not treated as current.</p>' : ''}
      <h3 style="margin:.4rem 0 .3rem;font-size:.9rem">Discrepancies${refreshIssues.includes('Stock reconciliation') ? ' (unavailable)' : ` (${disc.length})`}</h3>
      ${refreshIssues.includes('Stock reconciliation') ? '<p class="muted">Discrepancies unavailable</p>' : disc.length ? `<ul style="margin:0;padding-left:1.2rem">${disc.map((d) => `<li><span class="badge status-error">${escapeHtml(d.kind)}</span> ${escapeHtml(d.detail)}</li>`).join('')}</ul>` : '<p class="muted" style="margin:0">No discrepancies detected.</p>'}
      <h3 style="margin:.6rem 0 .3rem;font-size:.9rem">Stuck operations${refreshIssues.includes('Stock reconciliation') ? ' (unavailable)' : ` (${stuck.length})`}</h3>
      ${refreshIssues.includes('Stock reconciliation') ? '<p class="muted">Stuck operations unavailable</p>' : stuck.length ? `<ul style="margin:0;padding-left:1.2rem">${stuck.map((s) => `<li><code>${escapeHtml(s.operationKey)}</code> · ${escapeHtml(s.kind)} · ${s.createdAt === null ? 'no source event (legacy)' : escapeHtml(relativeTime(s.createdAt) || s.createdAt)}</li>`).join('')}</ul>` : '<p class="muted" style="margin:0">No stuck operations.</p>'}
      <p class="muted" style="margin:.6rem 0 0;font-size:.8rem">Recovery is manual — the UI never silently overwrites inventory to hide a discrepancy.</p>
    </section>
    <section class="card" aria-busy="${loading}">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Adjustment audit${refreshIssues.includes('Inventory audit') ? ' (unavailable)' : ` (${adjustments.length})`}</h2>
      <table aria-label="Inventory adjustments">
        <thead><tr><th scope="col">When</th><th scope="col">Product</th><th scope="col">From</th><th scope="col">To</th><th scope="col">Delta</th></tr></thead>
        <tbody>
          ${refreshIssues.includes('Inventory audit') ? '<tr><td colspan="5" class="muted">Inventory adjustment history is unavailable. Retry refresh before treating this as empty.</td></tr>' : adjustments.length ? adjustments.map((a) => `
            <tr>
              <td class="muted">${escapeHtml(relativeTime(a.createdAt) || a.createdAt)}</td>
              <td><code title="${a.productId}">${escapeHtml(short(a.productId))}</code></td>
              <td>${a.fromQty}</td>
              <td>${a.toQty}</td>
              <td class="${a.delta >= 0 ? 'status-success' : 'status-error'}">${a.delta >= 0 ? '+' : ''}${a.delta}</td>
            </tr>`).join('') : '<tr><td colspan="5" class="muted">No adjustments recorded</td></tr>'}
        </tbody>
      </table>
    </section>`;
}

function renderNotifications(): string {
  const unread = notifications.filter((n) => !n.read);
  return `
    <section class="card" aria-busy="${loading}">
      <div class="row" style="justify-content:space-between;align-items:center;margin:0 0 .6rem">
        <h2 style="margin:0;font-size:1rem">Notifications${refreshIssues.includes('Notifications') ? ` · last confirmed ${notifications.length}` : ` (${notifications.length}${unread.length ? ` · ${unread.length} unread` : ''})`}</h2>
        ${unread.length ? `<button type="button" id="markall"${lock()}>Mark all read</button>` : ''}
      </div>
      ${refreshIssues.includes('Notifications') ? '<p class="data-unavailable" role="alert">Notifications could not be refreshed. Previously loaded items are retained; this is not an empty inbox.</p>' : ''}
      <table aria-label="Notifications">
        <thead><tr><th scope="col">When</th><th scope="col">Title</th><th scope="col">Body</th><th scope="col">Actions</th></tr></thead>
        <tbody>
          ${notifications.length ? notifications.map((n) => {
            const when = relativeTime(n.createdAt) || '—';
            const oid = notifOrderId(n);
            return `
            <tr>
              <td class="muted">${escapeHtml(when)}</td>
              <td>${escapeHtml(n.title)}${n.read ? '' : ' <span class="badge">new</span>'} <span class="badge status-info">${escapeHtml(statusLabel(String(n.type)))}</span></td>
              <td class="muted" style="max-width:24rem">${escapeHtml(n.body)}</td>
              <td class="row">
                <code class="muted">${short(String(n.id))}</code>
                ${n.read ? '' : `<button type="button" class="ghost" data-markread="${n.id}" aria-label="Mark read — ${escapeHtml(n.title)}"${lock()}>Mark read</button>`}
                ${oid ? `<button type="button" class="ghost" data-open-notif="${n.id}" aria-label="Open, order ${short(oid)}"${lock()}>Open</button>` : ''}
              </td>
            </tr>`;
          }).join('') : refreshIssues.includes('Notifications') ? '<tr><td colspan="4" class="muted">Notification contents unavailable</td></tr>' : '<tr><td colspan="4" class="muted">No notifications yet</td></tr>'}
        </tbody>
      </table>
    </section>`;
}

const WS_URL = (import.meta.env.VITE_WS_URL as string | undefined) ?? 'ws://localhost:3001';
let opsSocket: ReturnType<typeof connectOpsSocket> | null = null;

function restartOpsSocket(): void {
  opsSocket?.close();
  opsSocket = null;
  if (!token) return;
  opsSocket = connectOpsSocket({
    url: WS_URL,
    getToken: () => token || null,
    onEvent: () => realtimeRefresh.schedule(),
    onStatus: (state) => {
      wsLive = state === 'open';
      const badge = document.querySelector('#live');
      if (badge) badge.textContent = wsLive ? 'LIVE' : 'SYNCING';
    },
  });
}

void restoreBrowserSession(API_BASE).then((restored) => {
  token = restored ?? '';
  render();
  if (token) {
    restartOpsSocket();
    void refresh().catch((e) => setStatus(friendlyError(e)));
  }
});
setInterval(() => {
  if (token) void refresh({ quiet: true }).catch(() => undefined);
}, 120_000);
