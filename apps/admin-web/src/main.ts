/**
 * Minimal admin ops UI for Stage 1.
 * JWT from: pnpm mint-token admin
 */
import {
  createApiClient,
  type Order,
  type Payment,
  type AuthUser,
  type ReturnRequest,
  type Notification,
  type DispatchQueueItem,
  type RiderLoad,
  type FeatureFlag,
  type CityConfig,
  type Store,
  type InventoryLevel,
  type PromoCode,
  type OrderTimeline,
  type InventoryAdjustment,
  type ReconciliationReport,
  type SupportCase,
  type SupportTimelineEntry,
  type ModerationQueueItem,
  type ModerationQueueStatus,
  type PayoutSettlement,
  type FinancialMismatch,
} from '@faltu/api-client';
import { createIdempotencyKeyStore, runIdempotentMutation } from '@faltu/utils/idempotency';
import { darkModeDefault } from '@faltu/utils/ui';
import { connectOpsSocket } from '@faltu/utils/ws';
import '@faltu/web-tokens/tokens.css';
import '@faltu/web-tokens/components.css';
import './style.css';
import { escapeHtml, short, bindEvent, connStatus } from '@faltu/utils/ui';
import { LoginOtpError, clearLegacyAuthStorage, readCsrfHeader, restoreBrowserSession, sendLoginOtp, verifyLoginOtp } from '@faltu/utils/login-otp';
import { createOpsSection } from './sections/ops-section.js';
import { actionImpact, shortTarget, type AdminActionKind } from './lib/action-safety.js';
import { createCookieSessionFetch } from './lib/cookie-session-fetch.js';
import { captureActiveControl, captureFocusLocator, captureFormControls, focusDialog, handleDialogKeydown, restoreActiveControl, restoreFocusLocator, restoreFormControls, setDialogBackgroundInert } from './lib/dom-interaction.js';
import { createLatestRequestGuard } from './lib/latest-request.js';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';
const root = document.querySelector('#app');
if (!root) throw new Error('#app missing');

let token = '';
clearLegacyAuthStorage();
let authPhone = '';
let authCode = '';
let authPhase: 'phone' | 'otp' = 'phone';
let authBusy = false;
let authError = '';
let resendIn = 0;
let resendTimer: ReturnType<typeof setInterval> | null = null;
let me: AuthUser | null = null;
let orders: Order[] = [];
let lookupOrder: (Order & { returnWindowMsRemaining?: number }) | null = null;
let orderSearch = '';
let orderServiceFilter: 'all' | 'food' | 'grocery' = 'all';
let storeSearch = '';
let storeServiceFilter: 'all' | 'food' | 'grocery' = 'all';
let activeOrderTimelineId = '';
let orderTimeline: OrderTimeline | null = null;
let orderTimelineLoading = false;
let returnsById = new Map<string, ReturnRequest>();
let payments: Payment[] = [];
let staleSettlements: PayoutSettlement[] = [];
let financialMismatches: FinancialMismatch[] = [];
let financeQueueError = '';
let notifications: Notification[] = [];
let dispatchQueue: DispatchQueueItem[] = [];
let riderLoads: RiderLoad[] = [];
let featureFlags: FeatureFlag[] = [];
let statusFilter = '';
let buyerFilter = '';
let statusMsg = '';
let cities: CityConfig[] = [];
let stores: Store[] = [];
let inventoryByStore = new Map<string, InventoryLevel[]>();
let inventoryStoreId = '';
let restockAttempts = createIdempotencyKeyStore();
let restockBusy = false;
let confirmingRestock = false;
let stockReady = false;
let promos: PromoCode[] = [];
let returnRequests: ReturnRequest[] = [];
let supportCases: SupportCase[] = [];
let supportCasesError = '';
let supportCaseFilter: 'all' | 'OPEN' | 'RESOLVED' | 'CLOSED' = 'OPEN';
let supportMutationBusy = false;
let activeSupportCase: SupportCase | null = null;
let activeSupportTimeline: SupportTimelineEntry[] = [];
let supportCaseLoadingId = '';
let moderationQueue: ModerationQueueItem[] = [];
let moderationQueueError = '';
let moderationQueueLoading = false;
let moderationStatusFilter: ModerationQueueStatus = 'PENDING';
let moderationQueueRequestId = 0;
let inventorySummary: { storeId: string; totalProducts: number; outCount: number; lowCount: number } | null = null;
let inventoryAdjustments: InventoryAdjustment[] = [];
let inventoryReconciliation: ReconciliationReport | null = null;
let inventoryReconLoading = false;
let svcLat = '';
let svcLng = '';
/** Timestamp of the last successful authoritative refresh (control-plane freshness). */
let loadedAt = 0;
let loading = false;
let loadError = '';
/** Data older than this is flagged stale in the header. */
const STALE_MS = 90_000;
const refreshRequestGuard = createLatestRequestGuard();
const reconciliationGuard = createLatestRequestGuard();

let modalHtml = '';
let modalReturnFocus: ReturnType<typeof captureFocusLocator> = null;
let modalResolve: ((value: string | null) => void) | null = null;

function restoreModalReturnFocus(): void {
  const target = modalReturnFocus ? restoreFocusLocator(root as HTMLElement, modalReturnFocus) : null;
  modalReturnFocus = null;
  target?.focus();
}

function dismissInputModal(value: string | null): void {
  const resolve = modalResolve;
  modalResolve = null;
  modalHtml = '';
  render();
  restoreModalReturnFocus();
  resolve?.(value);
}

function dismissConfirmation(value: boolean): void {
  const resolve = confirmResolve;
  confirmResolve = null;
  modalHtml = '';
  render();
  restoreModalReturnFocus();
  resolve?.(value);
}

function dismissActiveModal(): void {
  if (modalResolve) dismissInputModal(null);
  else if (confirmResolve) dismissConfirmation(false);
}

function showModal(title: string, fields: { label: string; placeholder?: string; defaultValue?: string }[]): Promise<string | null> {
  return new Promise((resolve) => {
    modalReturnFocus = captureFocusLocator(root as HTMLElement, document.activeElement);
    modalResolve = resolve;
    modalHtml = `
      <div class="modal-overlay" data-admin-modal style="position:fixed;inset:0;background:var(--color-scrim,#000c);display:flex;align-items:center;justify-content:center;z-index:9999">
        <section class="card" role="dialog" aria-modal="true" aria-labelledby="admin-input-modal-title" tabindex="-1" style="max-width:24rem;width:90%">
          <h3 id="admin-input-modal-title" style="margin:0 0 .6rem">${escapeHtml(title)}</h3>
          ${fields.map((f, i) => `
            <label for="modal-field-${i}">${escapeHtml(f.label)}</label>
            <input id="modal-field-${i}" value="${escapeHtml(f.defaultValue ?? '')}" placeholder="${escapeHtml(f.placeholder ?? '')}" />
          `).join('')}
          <div class="row" style="justify-content:flex-end;gap:.5rem;margin-top:.8rem">
            <button type="button" class="ghost" id="modal-cancel">Cancel</button>
            <button type="button" id="modal-ok">OK</button>
          </div>
        </section>
      </div>`;
    render();
    bindEvent(document.querySelector('#modal-cancel'), 'click', () => dismissInputModal(null));
    bindEvent(document.querySelector('#modal-ok'), 'click', () => {
      const values = fields.map((_, i) => (document.querySelector(`#modal-field-${i}`) as HTMLInputElement)?.value ?? '');
      dismissInputModal(values.join('\n'));
    });
  });
}

let confirmResolve: ((value: boolean) => void) | null = null;

/**
 * Explicit confirmation for privileged admin mutations. The Admin App is a
 * control plane — no one-tap destructive actions (prompt §2 / §31).
 */
function confirmModal(kind: AdminActionKind, target: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    setStatus('Offline — privileged actions are blocked until the connection returns.');
    return Promise.resolve(false);
  }
  if (!loadedAt || Date.now() - loadedAt > STALE_MS) {
    setStatus('Admin data is stale. Refresh and verify the current state before retrying this action.');
    return Promise.resolve(false);
  }
  const impact = actionImpact(kind, shortTarget(target));
  return new Promise((resolve) => {
    modalReturnFocus = captureFocusLocator(root as HTMLElement, document.activeElement);
    confirmResolve = resolve;
    modalHtml = `
      <div class="modal-overlay" data-admin-modal style="position:fixed;inset:0;background:var(--color-scrim,#000c);display:flex;align-items:center;justify-content:center;z-index:9999">
        <section class="card" role="dialog" aria-modal="true" aria-labelledby="admin-confirm-modal-title" aria-describedby="admin-confirm-modal-description" tabindex="-1" style="max-width:26rem;width:90%">
          <h3 id="admin-confirm-modal-title" style="margin:0 0 .4rem">${escapeHtml(impact.title)}</h3>
          <p id="admin-confirm-modal-description" class="muted" style="margin:0 0 .8rem">${escapeHtml(impact.message)}</p>
          <div class="row" style="justify-content:flex-end;gap:.5rem">
            <button type="button" class="ghost" id="confirm-no">Cancel</button>
            <button type="button" class="${impact.tone === 'danger' ? 'danger' : ''}" id="confirm-yes">${escapeHtml(impact.confirmLabel)}</button>
          </div>
        </section>
      </div>`;
    render();
    // A detached button must never resolve a later confirmation.
    bindEvent(document.querySelector('#confirm-no'), 'click', () => {
      if (confirmResolve === resolve) dismissConfirmation(false);
    });
    bindEvent(document.querySelector('#confirm-yes'), 'click', () => {
      if (confirmResolve === resolve) dismissConfirmation(true);
    });
  });
}

function clearInventoryDetails(): void {
  reconciliationGuard.invalidate();
  inventorySummary = null;
  inventoryAdjustments = [];
  inventoryReconciliation = null;
  inventoryReconLoading = false;
}

function clearAdminView(): void {
  me = null;
  orders = [];
  lookupOrder = null;
  orderSearch = '';
  orderServiceFilter = 'all';
  activeOrderTimelineId = '';
  orderTimeline = null;
  orderTimelineLoading = false;
  returnsById.clear();
  payments = [];
  staleSettlements = [];
  financialMismatches = [];
  financeQueueError = '';
  notifications = [];
  dispatchQueue = [];
  riderLoads = [];
  featureFlags = [];
  cities = [];
  stores = [];
  inventoryByStore.clear();
  stockReady = false;
  restockAttempts = createIdempotencyKeyStore();
  restockBusy = false;
  inventoryStoreId = '';
  promos = [];
  returnRequests = [];
  supportCases = [];
  supportCasesError = '';
  supportCaseFilter = 'OPEN';
  supportMutationBusy = false;
  activeSupportCase = null;
  activeSupportTimeline = [];
  supportCaseLoadingId = '';
  moderationQueueRequestId += 1;
  moderationQueue = [];
  moderationQueueError = '';
  moderationQueueLoading = false;
  moderationStatusFilter = 'PENDING';
  clearInventoryDetails();
  storeSearch = '';
  storeServiceFilter = 'all';
  loadedAt = 0;
}

function handleSessionExpired(): void {
  if (!token) return;
  refreshRequestGuard.invalidate();
  token = '';
  clearAdminView();
  authPhase = 'phone';
  authCode = '';
  authBusy = false;
  authError = 'Your admin session expired. Sign in again.';
  if (resendTimer) window.clearInterval(resendTimer);
  resendTimer = null;
  resendIn = 0;
  setStatus('Session expired');
}

function client() {
  return createApiClient({
    baseUrl: API_BASE,
    // Browser admin sessions are HttpOnly-cookie based. Do not attach a
    // bearer token from JS; the API client sends credentials and the server
    // enforces CSRF on cookie-authenticated mutations. The API client's
    // onUnauthorized hook intentionally ignores cookie-only requests, so
    // observe 401 at fetchImpl instead.
    getSupportActor: () => me?.sub ?? null,
    getToken: () => null,
    fetchImpl: createCookieSessionFetch(fetch, () => Boolean(token), handleSessionExpired),
  });
}

const opsSection = createOpsSection({
  fetchMetrics: () => client().getOpsMetrics(),
  fetchAlerts: () => client().getOpsAlerts(),
});



function setStatus(msg: string) {
  statusMsg = msg;
  render();
}

function restockDisabled() {
  return restockBusy || loading || !stockReady;
}

async function restock(storeId: string, productId: string, quantity: 10 | 50) {
  const operator = me?.sub;
  const attempts = restockAttempts;
  const current = () => attempts === restockAttempts && operator === me?.sub && storeId === inventoryStoreId;
  if (!operator || !storeId || !productId || !current() || restockDisabled() || confirmResolve) return;
  confirmingRestock = true;
  const confirmed = await confirmModal('RESTOCK_INVENTORY', `${short(storeId)} · ${short(productId)} +${quantity} units`);
  confirmingRestock = false;
  if (!confirmed || !current() || restockDisabled()) return;

  const scope = JSON.stringify(['restock', operator, storeId, productId, quantity]);
  restockBusy = true;
  setStatus('Submitting restock…');
  try {
    const result = await runIdempotentMutation(attempts, scope, async (idempotencyKey) => {
      const level = await client().restockInventory(storeId, productId, quantity, { idempotencyKey });
      if (level?.storeId !== storeId || level.productId !== productId || !Number.isInteger(level.available)) {
        throw new Error('Missing or mismatched stock confirmation');
      }
      return level;
    });
    if (!result || !current()) return;
    // A failed read after a confirmed write must never prompt another addition.
    const refreshed = await refresh().then(() => stockReady && !loading, () => false);
    if (current()) statusMsg = `Restocked ${short(productId)} +${quantity}${refreshed ? '' : '. Refresh inventory to see the new level.'}`;
  } catch {
    if (current()) statusMsg = 'Restock unconfirmed. Retry the same product and quantity in this tab.';
  } finally {
    if (attempts === restockAttempts) {
      restockBusy = false;
      render();
    }
  }
}

function startResend(seconds: number) {
  if (resendTimer) window.clearInterval(resendTimer);
  resendIn = seconds;
  resendTimer = window.setInterval(() => {
    resendIn = Math.max(0, resendIn - 1);
    const btn = document.querySelector('#auth-resend');
    if (btn) {
      btn.textContent = resendIn > 0 ? `Resend in ${resendIn}s` : 'Resend code';
      (btn as HTMLButtonElement).disabled = resendIn > 0;
    }
    if (resendIn <= 0 && resendTimer) {
      window.clearInterval(resendTimer);
      resendTimer = null;
    }
  }, 1000);
}

async function sendAdminOtp() {
  authPhone = (document.querySelector('#auth-phone') as HTMLInputElement | null)?.value.replace(/\D/g, '').slice(0, 10) ?? authPhone;
  authBusy = true;
  authError = '';
  render();
  try {
    const policy = await sendLoginOtp(API_BASE, authPhone, { role: 'admin' });
    authPhase = 'otp';
    startResend(policy.resendAfter);
  } catch (e) {
    authError = e instanceof LoginOtpError ? e.message : 'Could not send OTP';
  } finally {
    authBusy = false;
    render();
  }
}

async function verifyAdminOtp() {
  authCode = (document.querySelector('#auth-code') as HTMLInputElement | null)?.value.replace(/\D/g, '').slice(0, 6) ?? authCode;
  authBusy = true;
  authError = '';
  render();
  try {
    const session = await verifyLoginOtp(API_BASE, authPhone, authCode, { role: 'admin' });
    if (session.role !== 'admin') throw new LoginOtpError(403, 'ROLE_MISMATCH', 'This phone is not an admin account');
    // The browser session is established by the HttpOnly cookie.
    // The returned access token is used only for the WebSocket handshake.
    token = session.token;
    authError = '';
    authCode = '';
    authPhase = 'phone';
    authBusy = false;
    await refresh();
    setStatus('Signed in');
  } catch (e) {
    authError = e instanceof LoginOtpError ? e.message : 'Verification failed';
    authBusy = false;
    render();
  }
}

async function adminLogout() {
  refreshRequestGuard.invalidate();
  try {
    await fetch(`${API_BASE}/auth/logout`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...readCsrfHeader() },
      body: '{}',
    });
  } catch { /* still clear local session and operator data */ }
  token = '';
  clearAdminView();
  authPhase = 'phone';
  authCode = '';
  authError = '';
  authBusy = false;
  if (resendTimer) window.clearInterval(resendTimer);
  resendTimer = null;
  resendIn = 0;
  setStatus('Signed out');
  render();
}

async function loadModerationQueue(
  api = client(),
  shouldRender = true,
  isParentCurrent: () => boolean = () => true,
): Promise<void> {
  const requestId = ++moderationQueueRequestId;
  const requestedStatus = moderationStatusFilter;
  moderationQueueError = '';
  moderationQueueLoading = true;
  if (shouldRender) render();
  try {
    const rows = await api.listModerationQueue(requestedStatus);
    if (requestId !== moderationQueueRequestId || !isParentCurrent()) return;
    moderationQueue = rows;
  } catch (error) {
    if (requestId !== moderationQueueRequestId || !isParentCurrent()) return;
    moderationQueue = [];
    moderationQueueError = error instanceof Error ? error.message : 'Moderation queue could not be loaded';
  } finally {
    if (requestId === moderationQueueRequestId) {
      moderationQueueLoading = false;
      if (shouldRender && isParentCurrent()) render();
    }
  }
}

async function refresh() {
  stockReady = false;
  if (!token) return;
  // A confirmation belongs to the operator and stock view that opened it.
  if (confirmingRestock && confirmResolve) dismissConfirmation(false);
  const isCurrentRefresh = refreshRequestGuard.begin();
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    loading = false;
    loadError = 'Offline — showing the last loaded snapshot. Reconnect before making admin changes.';
    render();
    throw new Error(loadError);
  }

  loading = true;
  loadError = '';
  document.querySelectorAll<HTMLButtonElement>('[data-restock], [data-restock50]').forEach((button) => {
    button.disabled = true;
  });
  updateConnStatus();
  const api = client();
  try {
    const refreshedUser = await api.me();
    if (!isCurrentRefresh()) return;
    if (me && me.sub !== refreshedUser.sub) {
      inventoryByStore.clear();
      clearInventoryDetails();
      statusMsg = '';
    }
    me = refreshedUser;

    const refreshedOrders = await api.listOrders({
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(buyerFilter ? { buyerId: buyerFilter } : {}),
    });
    if (!isCurrentRefresh()) return;
    orders = refreshedOrders;

    try {
      const returns = await api.listReturnRequests({ limit: 200 });
      if (!isCurrentRefresh()) return;
      returnsById = new Map(returns.map((r) => [r.orderId, r]));
    } catch {
      if (!isCurrentRefresh()) return;
      returnsById = new Map();
    }

    const refreshedPayments = await api.listPayments();
    if (!isCurrentRefresh()) return;
    payments = refreshedPayments;

    financeQueueError = '';
    staleSettlements = [];
    try {
      const mismatches = await api.listFinancialMismatches(50);
      if (!isCurrentRefresh()) return;
      financialMismatches = mismatches;
    } catch (error) {
      if (!isCurrentRefresh()) return;
      financialMismatches = [];
      financeQueueError = error instanceof Error ? error.message : 'PSP mismatch queue could not be loaded';
    }

    try {
      const latestNotifications = await api.listNotifications({ limit: 40 });
      if (!isCurrentRefresh()) return;
      notifications = latestNotifications;
    } catch {
      if (!isCurrentRefresh()) return;
      notifications = [];
    }
    try {
      const latestDispatchQueue = await api.listDispatchQueue();
      if (!isCurrentRefresh()) return;
      dispatchQueue = latestDispatchQueue;
    } catch {
      if (!isCurrentRefresh()) return;
      dispatchQueue = [];
    }
    try {
      const latestRiderLoads = await api.listDispatchLoads();
      if (!isCurrentRefresh()) return;
      riderLoads = latestRiderLoads;
    } catch {
      if (!isCurrentRefresh()) return;
      riderLoads = [];
    }
    try {
      const latestFeatureFlags = await api.listFlags();
      if (!isCurrentRefresh()) return;
      featureFlags = latestFeatureFlags;
    } catch {
      if (!isCurrentRefresh()) return;
      featureFlags = [];
    }

    await opsSection.load();
    if (!isCurrentRefresh()) return;
    await pollServiceHealth();
    if (!isCurrentRefresh()) return;

    try {
      const latestCities = await api.listCities({});
      if (!isCurrentRefresh()) return;
      cities = latestCities;
    } catch {
      if (!isCurrentRefresh()) return;
      cities = [];
    }
    try {
      const latestStores = await api.listStores({ limit: 100 });
      if (!isCurrentRefresh()) return;
      stores = latestStores;
    } catch {
      if (!isCurrentRefresh()) return;
      stores = [];
    }
    try {
      const latestPromos = await api.listPromos({ limit: 100 });
      if (!isCurrentRefresh()) return;
      promos = latestPromos;
    } catch {
      if (!isCurrentRefresh()) return;
      promos = [];
    }
    try {
      const latestReturnRequests = await api.listReturnRequests({ limit: 200 });
      if (!isCurrentRefresh()) return;
      returnRequests = latestReturnRequests;
    } catch {
      if (!isCurrentRefresh()) return;
      returnRequests = [];
    }

    supportCasesError = '';
    try {
      const latestSupportCases = await api.listSupportCases({ limit: 100 });
      if (!isCurrentRefresh()) return;
      supportCases = latestSupportCases;
    } catch (error) {
      if (!isCurrentRefresh()) return;
      supportCases = [];
      supportCasesError = error instanceof Error ? error.message : 'Support cases could not be loaded';
    }

    await loadModerationQueue(api, false, isCurrentRefresh);
    if (!isCurrentRefresh()) return;

    inventorySummary = null;
    inventoryReconciliation = null;
    try {
      if (inventoryStoreId) {
        const inv = await api.listStoreInventory(inventoryStoreId, { limit: 200 });
        if (!isCurrentRefresh()) return;
        inventoryByStore.set(inventoryStoreId, inv);
        stockReady = true;
        try {
          const latestInventorySummary = await api.getStoreInventorySummary(inventoryStoreId);
          if (!isCurrentRefresh()) return;
          inventorySummary = latestInventorySummary;
        } catch {
          if (!isCurrentRefresh()) return;
          inventorySummary = null;
        }
        try {
          const latestInventoryAdjustments = await api.listInventoryAdjustments(inventoryStoreId, { limit: 20 });
          if (!isCurrentRefresh()) return;
          inventoryAdjustments = latestInventoryAdjustments;
        } catch {
          if (!isCurrentRefresh()) return;
          inventoryAdjustments = [];
        }
      } else {
        inventoryAdjustments = [];
      }
    } catch {
      if (!isCurrentRefresh()) return;
      if (inventoryStoreId) inventoryByStore.delete(inventoryStoreId);
      inventoryAdjustments = [];
    }

    loadedAt = Date.now();
    return true;
  } catch (error) {
    if (!isCurrentRefresh()) return;
    stockReady = false;
    loadError = (error instanceof Error && error.message) || 'Could not refresh admin data';
    throw error;
  } finally {
    if (isCurrentRefresh()) {
      loading = false;
      render();
      updateConnStatus();
    }
  }
}

/**
 * Control-plane freshness signal. Updates in place (no full re-render) so a
 * background refresh never yanks the operator's scroll or focus. Admin data must
 * never be mistaken for authoritative current state when it is stale (prompt §28/§29).
 */
function updateConnStatus() {
  const el = document.querySelector('#connStatus');
  if (!el) return;
  const s = connStatus({ loadedAt: loadedAt || null, staleMs: STALE_MS, offlineLabel: 'Offline — privileged writes blocked; showing last loaded data' });
  el.textContent = s.text;
  el.className = s.className;
}

function evidenceThumb(r: ReturnRequest | undefined): string {
  if (!r || !r.evidenceUrls.length) return '';
  return r.evidenceUrls
    .map(
      (u) =>
        `<a href="${escapeHtml(u)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(r.reasonCode)} — ${escapeHtml(r.description ?? '')}"><img src="${escapeHtml(u)}" alt="return evidence" style="width:2rem;height:2rem;object-fit:cover;border-radius:4px;vertical-align:middle;margin-right:.4rem" /></a>`,
    )
    .join('');
}

function fmtWindow(ms: number): string {
  if (ms <= 0) return 'closed';
  const h = Math.floor(ms / 3_600_000);
  const m = Math.ceil((ms % 3_600_000) / 60_000);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function fmtMoney(amountPaisa: number): string {
  if (!Number.isFinite(amountPaisa)) return '—';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(amountPaisa / 100);
}

function shortHtml(id: string): string {
  return escapeHtml(short(id));
}

function getStoreService(store: Store | undefined): 'food' | 'grocery' | 'unknown' {
  if (!store) return 'unknown';
  if (store.cuisine === null) return 'grocery';
  if (typeof store.cuisine === 'string' && store.cuisine.trim()) return 'food';
  return 'unknown';
}

async function loadOrderTimeline(id: string): Promise<void> {
  activeOrderTimelineId = id;
  orderTimeline = null;
  orderTimelineLoading = true;
  render();
  try {
    const timeline = await client().getOrderTimeline(id);
    if (activeOrderTimelineId !== id) return;
    orderTimeline = timeline;
  } catch (error) {
    if (activeOrderTimelineId === id) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
  } finally {
    if (activeOrderTimelineId === id) {
      orderTimelineLoading = false;
      render();
    }
  }
}

async function loadSupportCase(id: string): Promise<void> {
  supportCaseLoadingId = id;
  activeSupportCase = null;
  activeSupportTimeline = [];
  render();
  try {
    const [supportCase, timeline] = await Promise.all([
      client().getSupportCase(id),
      client().getSupportCaseTimeline(id),
    ]);
    if (supportCaseLoadingId !== id) return;
    activeSupportCase = supportCase;
    activeSupportTimeline = timeline.entries;
  } catch (error) {
    if (supportCaseLoadingId === id) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
  } finally {
    if (supportCaseLoadingId === id) {
      supportCaseLoadingId = '';
      render();
    }
  }
}

let renderTimer: ReturnType<typeof setTimeout> | null = null;
/** Coalesce ping-driven re-renders — a full innerHTML rebuild per GPS frame thrashes the DOM. */
function scheduleRender(): void {
  if (renderTimer) return;
  renderTimer = setTimeout(() => {
    renderTimer = null;
    render();
  }, 400);
}

/** Service health row pings (doc cadence: every 10s). Delegates to the ops section. */
async function pollServiceHealth(): Promise<void> {
  await opsSection.pollServiceHealth({ apiBase: API_BASE, wsHttpBase: WS_URL.replace(/^ws/, 'http') });
}

function render() {
  const formControls = captureFormControls(root as HTMLElement);
  const activeWasInModal = Boolean((document.activeElement as HTMLElement | null)?.closest('[data-admin-modal]'));
  const activeControl = captureActiveControl(root as HTMLElement);
  const focusLocator = captureFocusLocator(root as HTMLElement, document.activeElement);
  const storesById = new Map(stores.map((store) => [store.id, store]));
  const orderNeedle = orderSearch.trim().toLowerCase();
  const visibleOrders = orders.filter((order) => {
    const store = storesById.get(order.storeId);
    const service = getStoreService(store);
    if (orderServiceFilter !== 'all' && service !== orderServiceFilter) return false;
    if (!orderNeedle) return true;
    const searchable = [
      order.id,
      order.status,
      order.buyerId ?? '',
      order.storeId,
      store?.name ?? '',
      ...(order.items ?? []).map((item) => item.name ?? item.productId),
    ].join(' ').toLowerCase();
    return searchable.includes(orderNeedle);
  });
  const storeNeedle = storeSearch.trim().toLowerCase();
  const visibleStores = stores.filter((store) => {
    const service = getStoreService(store);
    if (storeServiceFilter !== 'all' && service !== storeServiceFilter) return false;
    if (!storeNeedle) return true;
    return [store.name, store.location ?? '', store.cuisine ?? ''].join(' ').toLowerCase().includes(storeNeedle);
  });
  const visibleSupportCases = supportCases.filter((supportCase) =>
    supportCaseFilter === 'all' || supportCase.status === supportCaseFilter,
  );

  root!.innerHTML = `
    <main class="wrap">
      ${token ? `<section class="card admin-load-state" aria-live="polite" aria-busy="${loading}">
        ${loading ? '<span class="admin-spinner" aria-hidden="true"></span><span>Refreshing live operations data…</span>' : ''}
        ${loadError ? `<div class="admin-load-error" role="alert"><strong>Refresh failed.</strong> ${escapeHtml(loadError)} <button type="button" id="retry-refresh" class="ghost">Retry</button></div>` : ''}
        ${!loading && !loadError && loadedAt ? `<span class="muted">Snapshot refreshed ${Math.max(0, Math.floor((Date.now() - loadedAt) / 1000))}s ago</span>` : ''}
      </section>` : ''}
      <header class="admin-header">
        <a class="admin-brand" href="${me ? '#panel-overview' : '#'}" aria-label="Faltu Admin home">
          <span class="admin-brand-mark" aria-hidden="true">F</span>
          <span><strong>faltu</strong><small>OPERATIONS CONSOLE</small></span>
        </a>
        <div class="admin-header-right">
          ${me ? '<span class="scope-label">GLOBAL SCOPE</span>' : ''}
          <div class="admin-session">
            <span class="admin-session-user">${me ? escapeHtml(me.role) : 'Secure administrator access'}</span>
            <p id="connStatus" role="status" aria-live="polite" class="muted"></p>
            ${me ? '<button type="button" id="reload" class="ghost">Refresh</button><button type="button" id="signout" class="ghost">Sign out</button>' : ''}
          </div>
        </div>
      </header>

      ${me ? `
      <div class="admin-workspace">
        <aside class="admin-sidebar" aria-label="Primary navigation">
          <div class="admin-sidebar-label">WORKSPACE</div>
          <a class="admin-nav-link is-active" href="#panel-overview"><span aria-hidden="true">◫</span> Overview</a>
          <div class="admin-sidebar-label">FULFILMENT</div>
          <a class="admin-nav-link" href="#panel-orders"><span aria-hidden="true">▤</span> Orders <b>${orders.length}</b></a>
          <a class="admin-nav-link" href="#panel-dispatch"><span aria-hidden="true">⌁</span> Dispatch</a>
          <a class="admin-nav-link" href="#panel-returns"><span aria-hidden="true">↩</span> Returns</a>
          <a class="admin-nav-link" href="#panel-support"><span aria-hidden="true">✉</span> Support cases <b>${supportCases.length}</b></a>
          <div class="admin-sidebar-label">TRUST & SAFETY</div>
          <a class="admin-nav-link" href="#panel-moderation"><span aria-hidden="true">⚑</span> Moderation <b>${moderationQueue.length}</b></a>
          <div class="admin-sidebar-label">MARKETPLACE</div>
          <a class="admin-nav-link" href="#panel-stores"><span aria-hidden="true">▦</span> Stores & outlets</a>
          <a class="admin-nav-link" href="#panel-inventory"><span aria-hidden="true">▥</span> Inventory</a>
          <a class="admin-nav-link" href="#panel-promos"><span aria-hidden="true">◇</span> Promotions</a>
          <div class="admin-sidebar-label">FINANCE & CONTROL</div>
          <a class="admin-nav-link" href="#panel-finance"><span aria-hidden="true">₹</span> Payments</a>
          <a class="admin-nav-link" href="#panel-config"><span aria-hidden="true">⚙</span> Configuration</a>
          <div class="admin-sidebar-foot"><span class="admin-sidebar-dot"></span> Protected admin workspace</div>
        </aside>
        <div class="admin-content">
          <div class="admin-page-intro">
            <div><p class="admin-eyebrow">BIHAR-FIRST COMMERCE OPERATIONS</p><h1>Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 17 ? 'afternoon' : 'evening'}, Admin</h1><p class="muted">Monitor food delivery, grocery fulfilment and marketplace reliability.</p></div>
            <div class="admin-page-actions"><span class="admin-updated">${loadedAt ? `Updated ${Math.max(0, Math.floor((Date.now() - loadedAt) / 1000))}s ago` : 'Waiting for data'}</span></div>
          </div>
          <nav class="admin-mobile-nav" aria-label="Admin sections">
            <a href="#panel-overview">Overview</a><a href="#panel-orders">Orders</a><a href="#panel-dispatch">Dispatch</a><a href="#panel-returns">Returns</a><a href="#panel-support">Support</a><a href="#panel-moderation">Moderation</a><a href="#panel-stores">Stores</a><a href="#panel-inventory">Inventory</a><a href="#panel-promos">Promotions</a><a href="#panel-finance">Payments</a><a href="#panel-config">Configuration</a>
          </nav>` : ''}
      ${!me ? '<section class="card admin-login">' : ''}
      ${!me ? '<div class="admin-login-copy"><span class="admin-eyebrow">SECURE CONTROL PLANE</span><h1>Administrator sign in</h1><p class="muted">Access is limited to provisioned administrator accounts. Customer accounts cannot enter this workspace.</p></div>' : ''}
      ${!me ? '<section class="card admin-login-card">' : ''}
        ${!me ? `
        <h2 style="margin:0 0 .4rem;font-size:1rem">Verify your identity</h2>
        <p class="muted">We text a code to a provisioned admin number. A customer phone cannot become an admin here.</p>
        ${authError ? `<p role="alert" class="badge status-error">${escapeHtml(authError)}</p>` : ''}
        ${authPhase === 'phone' ? `
          <label for="auth-phone">Mobile number</label>
          <div class="row">
            <span aria-hidden="true">+91</span>
            <input id="auth-phone" inputmode="numeric" autocomplete="tel" maxlength="10" value="${escapeHtml(authPhone)}" placeholder="9999999999" ${authBusy ? 'disabled' : ''} />
          </div>
          <button type="button" id="auth-send" ${authBusy ? 'disabled' : ''}>${authBusy ? 'Sending…' : 'Continue'}</button>
        ` : `
          <label for="auth-code">Code sent to +91 ${escapeHtml(authPhone)}</label>
          <input id="auth-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" value="${escapeHtml(authCode)}" ${authBusy ? 'disabled' : ''} />
          <div class="row">
            <button type="button" id="auth-verify" ${authBusy ? 'disabled' : ''}>${authBusy ? 'Checking…' : 'Verify'}</button>
            <button type="button" id="auth-resend" class="ghost" ${resendIn > 0 || authBusy ? 'disabled' : ''}>${resendIn > 0 ? `Resend in ${resendIn}s` : 'Resend code'}</button>
            <button type="button" id="auth-back" class="ghost">Change number</button>
          </div>
        `}

        ${import.meta.env.DEV ? `
        <details class="dev-auth">
          <summary>Developer access (local development only)</summary>
          <label for="token">Short-lived admin JWT</label>
          <textarea id="token" rows="2" autocomplete="off" spellcheck="false">${escapeHtml(token)}</textarea>
          <div class="row">
            <button type="button" id="save">Connect with token</button>
          </div>
          <p class="muted">Never paste production credentials into shared devices or save them in browser storage.</p>
        </details>
        ` : ''}
        ` : ''}
${!me ? '</section>' : ''}
      ${!me ? '</section>' : ''}

      ${me ? `
      <section class="card admin-filterbar">
        <div class="admin-filter-title"><div><strong>Order search & filters</strong><small class="muted">Narrow the global order queue</small></div></div>
        <div class="row" style="align-items:end">
          <div style="flex:1">
            <label for="statusFilter">Order status filter</label>
            <input id="statusFilter" value="${escapeHtml(statusFilter)}" placeholder="e.g. PAYMENT_CONFIRMED" />
          </div>
          <button type="button" id="applyFilter" class="ghost">Apply</button>
          <div style="flex:1">
            <label for="buyerFilter">Buyer filter</label>
            <input id="buyerFilter" value="${escapeHtml(buyerFilter)}" placeholder="buyer id (empty = all)" />
          </div>
          <button type="button" id="applyBuyer" class="ghost">Buyer</button>
        </div>
        <label for="lookupId">Order UUID (lookup)</label>
        <div class="row">
          <input id="lookupId" placeholder="order uuid" />
          <button type="button" id="lookupBtn" class="ghost">Lookup</button>
        </div>
      </section>

${opsSection.render(new Set(riderLoads.filter((l) => l.active > 0).map((l) => l.riderId)))}

      ${
        lookupOrder
          ? `<section class="card">
        <h2 style="margin:0 0 .5rem;font-size:1rem">Lookup <code>${shortHtml(String(lookupOrder.id))}</code>
          <span class="badge">${escapeHtml(String(lookupOrder.status))}</span>
          · ${lookupOrder.totalPaisa ?? '—'} paisa</h2>
        <p class="muted" style="margin:0 0 .5rem">
          ${(lookupOrder.items ?? []).length} line(s) · buyer <code>${shortHtml(String(lookupOrder.buyerId))}</code>
          ${lookupOrder.deliveryNote ? ` · note “${escapeHtml(String(lookupOrder.deliveryNote).slice(0, 60))}”` : ''}
          ${
            typeof lookupOrder.returnWindowMsRemaining === 'number'
              ? ` · return window ${fmtWindow(lookupOrder.returnWindowMsRemaining)}`
              : ''
          }
        </p>
        <div class="row">
          <button type="button" class="ghost" id="lookupClear">Clear</button>
        </div>
      </section>`
          : ''
      }

      ${orderTimelineLoading ? `
        <section class="card admin-order-timeline" aria-live="polite" aria-busy="true"><span class="admin-spinner" aria-hidden="true"></span> Loading order timeline…</section>` : ''}
      ${orderTimeline && activeOrderTimelineId ? `
        <section class="card admin-order-timeline">
          <div class="admin-section-heading"><div><h2>Order timeline <code>${shortHtml(activeOrderTimelineId)}</code></h2><p class="muted">Authoritative status and event history</p></div><button type="button" class="ghost" id="closeOrderTimeline">Close</button></div>
          <p><span class="badge">${escapeHtml(orderTimeline.status)}</span></p>
          <ol class="admin-timeline">
            ${orderTimeline.events.length ? orderTimeline.events.map((event) => `
              <li><strong>${escapeHtml(event.toStatus)}</strong><time>${escapeHtml(new Date(event.createdAt).toLocaleString('en-IN'))}</time><p class="muted">${escapeHtml(event.fromStatus)} → ${escapeHtml(event.toStatus)}${event.note ? ` · ${escapeHtml(event.note)}` : ''}</p></li>
            `).join('') : '<li class="muted">No events recorded for this order.</li>'}
          </ol>
        </section>` : ''}

      <section class="card admin-data-card admin-orders">
        <div class="admin-section-heading">
          <div><h2 style="margin:0;font-size:1.05rem" id="panel-orders">Orders</h2><p class="muted">Search loaded orders and separate food from grocery fulfilment</p></div>
          <span class="admin-count-label">${visibleOrders.length} shown / ${orders.length} loaded</span>
        </div>
        <div class="admin-table-toolbar">
          <label class="admin-search-field" for="orderSearchQuery">Search orders<input id="orderSearchQuery" value="${escapeHtml(orderSearch)}" placeholder="Order ID, buyer, store or item" /></label>
          <label for="orderServiceFilter">Service<select id="orderServiceFilter">
            <option value="all" ${orderServiceFilter === 'all' ? 'selected' : ''}>All services</option>
            <option value="food" ${orderServiceFilter === 'food' ? 'selected' : ''}>Food</option>
            <option value="grocery" ${orderServiceFilter === 'grocery' ? 'selected' : ''}>Grocery</option>
          </select></label>
          <button type="button" id="applyOrderSearch" class="ghost">Apply</button>
        </div>
        <p class="muted admin-filter-hint">Food and grocery are classified from the linked store record. Unknown store types remain unclassified.</p>
        <table>
          <thead><tr><th>Order</th><th>Service</th><th>Store</th><th>Status</th><th>Items</th><th>Total</th><th>Actions</th></tr></thead>
          <tbody>
            ${visibleOrders.length
              ? visibleOrders.map((o) => {
                  const store = storesById.get(o.storeId);
                  const service = getStoreService(store);
                  const serviceLabel = service === 'grocery' ? 'Grocery' : service === 'food' ? 'Food' : 'Unknown';
                  const isStuck = !['DELIVERED', 'CANCELLED', 'RETURNED', 'REFUNDED', 'SETTLED', 'FAILED_DELIVERY'].includes(String(o.status)) &&
                    !!o.updatedAt && Date.now() - new Date(String(o.updatedAt)).getTime() > 45 * 60 * 1000;
                  return `
              <tr>
                <td><strong><code title="${escapeHtml(o.id)}">${shortHtml(String(o.id))}</code></strong><small class="muted admin-cell-sub">${escapeHtml(String(o.createdAt ?? '').slice(0, 16).replace('T', ' ') || 'Date unavailable')}</small></td>
                <td><span class="admin-service-tag ${service}">${serviceLabel}</span></td>
                <td><strong>${escapeHtml(store?.name ?? 'Store unavailable')}</strong><small class="muted admin-cell-sub">${shortHtml(String(o.storeId))}</small></td>
                <td><span class="badge">${escapeHtml(String(o.status))}</span>${isStuck ? '<span class="badge status-error">stuck</span>' : ''}</td>
                <td>${(o.items ?? []).length}</td>
                <td class="admin-money">${fmtMoney(o.totalPaisa)}</td>
                <td class="admin-action-cell">
                  <button type="button" class="ghost" data-events="${escapeHtml(o.id)}">Timeline</button>
                  ${['CREATED','PENDING_PAYMENT','PAYMENT_CONFIRMED','STORE_ACCEPTED','PICKING','PACKED'].includes(String(o.status))
                    ? `<button type="button" class="danger" data-cancel="${escapeHtml(o.id)}">Cancel</button>` : ''}
                  ${String(o.status) === 'RETURN_REQUESTED'
                    ? `${evidenceThumb(returnsById.get(String(o.id)))}<button type="button" data-complete-return="${escapeHtml(o.id)}">Complete return</button>` : ''}
                  ${['RETURNED', 'REFUNDED', 'SETTLEMENT_PENDING'].includes(String(o.status))
                    ? `<button type="button" data-settle="${escapeHtml(o.id)}">Settle</button>` : ''}
                </td>
              </tr>`;
                }).join('')
              : '<tr><td colspan="7" class="muted admin-empty-state">No orders match these filters. Clear the search or change the service selection.</td></tr>'}
          </tbody>
        </table>
      </section>

      <section class="card admin-data-card">
        <h2 style="margin:0 0 .6rem;font-size:1rem" id="panel-dispatch">Rider loads (${riderLoads.length})</h2>
        <p class="muted" style="margin:0 0 .5rem"><code>GET /dispatch/loads</code> · load + km when GPS known</p>
        <table>
          <thead><tr><th>Rider</th><th>Active</th><th>km</th><th>Vehicle</th></tr></thead>
          <tbody>
            ${
              riderLoads.length
                ? riderLoads
                    .map(
                      (r) => `
              <tr>
                <td><code>${shortHtml(r.riderId)}</code></td>
                <td><span class="badge">${r.active}</span></td>
                <td class="muted">${r.distanceKm != null ? r.distanceKm : '—'}</td>
                <td class="muted">${r.vehicleType ? escapeHtml(r.vehicleType) : '—'}</td>
              </tr>`,
                    )
                    .join('')
                : '<tr><td colspan="4" class="muted">—</td></tr>'
            }
          </tbody>
        </table>
      </section>

      <section class="card admin-data-card">
        <h2 style="margin:0 0 .6rem;font-size:1rem" id="panel-config">City config (hot-update · Redis overlay)</h2>
        <p class="muted" style="margin:0 0 .5rem">PATCH /config/cities/:slug — effective immediately, no restart. Anchors/timezone stay code-bound.</p>
        <table>
          <thead>
            <tr><th>City</th><th>Fee (paisa)</th><th>Free ≥ (paisa)</th><th>SLA (min)</th><th>Hours</th><th>Radius (km)</th><th></th></tr>
          </thead>
          <tbody>
            ${
              cities.length
                ? cities
                    .map((c) => {
                      const slug = escapeHtml(String(c.slug));
                      return `
              <tr>
                <td><strong>${escapeHtml(String(c.name ?? c.slug))}</strong><br/><code class="muted">${slug}</code></td>
                <td><input class="city-input" data-city="${slug}" data-f="deliveryFeePaisa" type="number" min="0" step="100" value="${c.deliveryFeePaisa ?? 0}" /></td>
                <td><input class="city-input" data-city="${slug}" data-f="freeDeliveryAbovePaisa" type="number" min="0" step="100" value="${c.freeDeliveryAbovePaisa ?? 0}" /></td>
                <td><input class="city-input" data-city="${slug}" data-f="slaMinutes" type="number" min="1" value="${c.slaMinutes ?? 10}" /></td>
                <td><input class="city-input" data-city="${slug}" data-f="openLocal" type="time" value="${escapeHtml(String(c.openLocal ?? ''))}" />
                    <input class="city-input" data-city="${slug}" data-f="closeLocal" type="time" value="${escapeHtml(String(c.closeLocal ?? ''))}" /></td>
                <td><input class="city-input" data-city="${slug}" data-f="radiusKm" type="number" min="0" step="0.5" value="${c.radiusKm ?? 0}" /></td>
                <td><button type="button" class="ghost" data-city-save="${slug}">Apply</button></td>
              </tr>`;
                    })
                    .join('')
                : '<tr><td colspan="7" class="muted">No cities</td></tr>'
            }
          </tbody>
        </table>
      </section>





      <section class="card">
        <h2 style="margin:0 0 .6rem;font-size:1rem">Feature flags (${featureFlags.length})</h2>
        <p class="muted" style="margin:0 0 .5rem">
          <code>GET/PATCH /config/flags</code> · Redis <code>faltu:flags</code> · admin write
        </p>
        <table>
          <thead>
            <tr><th>Key</th><th>On</th><th>Kill</th><th></th></tr>
          </thead>
          <tbody>
            ${
              featureFlags.length
                ? featureFlags
                    .map(
                      (f) => `
              <tr>
                <td>
                  <code>${escapeHtml(f.key)}</code>
                  <div class="muted" style="font-size:.8rem">${escapeHtml(f.description ?? '')}</div>
                </td>
                <td><span class="badge">${f.enabled ? 'on' : 'off'}</span></td>
                <td><span class="badge">${f.killSwitch ? 'kill' : '—'}</span></td>
                <td class="row">
                  <button type="button" class="ghost" data-flag-on="${escapeHtml(f.key)}">On</button>
                  <button type="button" class="ghost" data-flag-off="${escapeHtml(f.key)}">Off</button>
                  <button type="button" class="danger" data-flag-kill="${escapeHtml(f.key)}">Kill</button>
                  <button type="button" class="ghost" data-flag-unkill="${escapeHtml(f.key)}">Unkill</button>
                </td>
              </tr>`,
                    )
                    .join('')
                : '<tr><td colspan="4" class="muted">—</td></tr>'
            }
          </tbody>
        </table>
      </section>

      <section class="card">
        <div class="row" style="justify-content:space-between;align-items:center;margin:0 0 .6rem">
          <h2 style="margin:0;font-size:1rem">Dispatch queue (${dispatchQueue.length})</h2>
          <button type="button" id="auto-assign" class="ghost" title="FIFO all PACKED">Auto-assign</button>
        </div>
        <p class="muted" style="margin:0 0 .5rem">All stores · <code>GET /dispatch/queue</code></p>
        <table>
          <thead><tr><th>Order</th><th>Status</th><th>Rider</th><th></th></tr></thead>
          <tbody>
            ${
              dispatchQueue.length
                ? dispatchQueue
                    .map((q) => {
                      const rider = q.assignment?.riderId
                        ? short(String(q.assignment.riderId))
                        : '—';
                      return `
              <tr>
                <td><code>${shortHtml(String(q.id))}</code></td>
                <td><span class="badge">${escapeHtml(String(q.status))}</span></td>
                <td class="muted">${escapeHtml(rider)}</td>
                <td>
                  ${
                    String(q.status) === 'PACKED'
                      ? `<button type="button" data-dispatch="${q.id}">Dispatch</button>`
                      : q.assignment
                        ? `<span class="badge">assigned</span>`
                        : ''
                  }
                </td>
              </tr>`;
                    })
                    .join('')
                : '<tr><td colspan="4" class="muted">Empty</td></tr>'
            }
          </tbody>
        </table>
      </section>

      <section class="card admin-data-card" id="panel-finance">
        <div class="admin-section-heading">
          <div><h2 style="margin:0;font-size:1.05rem">Finance & reconciliation</h2><p class="muted">Payment ledger snapshot and PSP report exceptions · not proof of bank settlement</p></div>
          <span class="admin-count-label">${payments.length} payments · ${financialMismatches.length} PSP exceptions</span>
        </div>
        ${financeQueueError ? `<div class="admin-load-error" role="alert"><strong>PSP mismatch queue unavailable.</strong> ${escapeHtml(financeQueueError)} <button type="button" class="ghost" id="retryFinanceQueue">Retry</button></div>` : ''}
        <div class="admin-finance-contract-gap" role="note"><strong>YouPI: advisory only</strong><p class="muted">${payments.filter(p => p.provider === 'youpi' && p.status === 'PENDING').length} pending YouPI records in this snapshot. Independent bank evidence is required. Do not collect again, mark paid, or issue a refund from gateway notifications alone. This is not a complete bank reconciliation queue.</p></div>
        <h3 class="admin-subheading">Payments (${payments.length})</h3>
        <table>
          <thead><tr><th>Payment</th><th>Order</th><th>Provider</th><th>Ledger status</th><th>Amount</th><th>Refund</th></tr></thead>
          <tbody>
            ${payments.length ? payments.map((p) => `
              <tr>
                <td><code>${shortHtml(String(p.id))}</code></td>
                <td><code>${shortHtml(String(p.orderId))}</code></td>
                <td>${escapeHtml(typeof p.provider === 'string' ? p.provider : 'Unknown')}</td>
                <td><span class="badge">${escapeHtml(String(p.status))}</span></td>
                <td class="admin-money">${fmtMoney(p.amountPaisa)}</td>
                <td>${p.status === 'CONFIRMED' ? (!import.meta.env.PROD && p.provider === 'mock' ? `<button type="button" class="danger" data-refund="${escapeHtml(p.id)}">Test refund</button>` : '<span class="muted">Manual reconciliation required</span>') : ''}</td>
              </tr>`).join('') : '<tr><td colspan="6" class="muted">No payments returned for this snapshot.</td></tr>'}
          </tbody>
        </table>

        <h3 class="admin-subheading">PSP reconciliation mismatches (${financialMismatches.length})</h3>
        <table>
          <thead><tr><th>Report date</th><th>Provider</th><th>Batch</th><th>Variance</th><th>Status</th></tr></thead>
          <tbody>
            ${financialMismatches.length ? financialMismatches.map((m) => `
              <tr>
                <td>${escapeHtml(m.reportDate)}</td>
                <td>${escapeHtml(m.provider)}</td>
                <td><code>${shortHtml(m.pspBatchId)}</code></td>
                <td class="admin-money">${fmtMoney(m.variancePaisa)}</td>
                <td><span class="badge ${m.status.startsWith('MISMATCH') ? 'status-error' : 'status-warning'}">${escapeHtml(m.status)}</span></td>
              </tr>`).join('') : '<tr><td colspan="5" class="muted">No PSP mismatch or pending-review batches.</td></tr>'}
          </tbody>
        </table>

        <div class="admin-finance-contract-gap" role="note">
          <strong>Stale settlements are not available in this admin view yet.</strong>
          <p class="muted">The existing attention=stale route also requires a payee ID and type, so it cannot safely return a platform-wide queue. Do not enter or guess a payee ID here. A dedicated admin-only global stale-settlement read endpoint is required.</p>
        </div>
        <p class="muted">Read-only reconciliation. This console does not create payouts, ingest PSP reports, change settlement status or expose bank/account snapshots.</p>
      </section>

      <section class="card">
        <h2 style="margin:0 0 .6rem;font-size:1rem">Notifications (global · ${notifications.length})</h2>
        <p class="muted" style="margin:0 0 .5rem">Admin/support see newest system-wide (in-process buffer).</p>
        <table>
          <thead>
            <tr><th>When</th><th>User</th><th>Title</th><th>Body</th><th></th></tr>
          </thead>
          <tbody>
            ${
              notifications.length
                ? notifications
                    .map((n) => {
                      const when = String(n.createdAt ?? '').slice(11, 19) || '—';
                      return `
              <tr>
                <td class="muted">${escapeHtml(when)}</td>
                <td><code>${shortHtml(String(n.userId))}</code></td>
                <td>${escapeHtml(n.title)}${n.read ? '' : ' <span class="badge">new</span>'}</td>
                <td class="muted">${escapeHtml(n.body)}</td>
                <td><code class="muted">${shortHtml(String(n.id))}</code></td>
              </tr>`;
                    })
                    .join('')
                : '<tr><td colspan="5" class="muted">No notifications yet (drive order status changes)</td></tr>'
            }
          </tbody>
        </table>
      </section>



      <section class="card admin-data-card" id="panel-stores">
        <div class="admin-section-heading">
          <div><h2 style="margin:0;font-size:1.05rem">Stores & outlets</h2><p class="muted">Food restaurants and grocery stores across the configured marketplace</p></div>
          <span class="admin-count-label">${visibleStores.length} shown / ${stores.length} loaded</span>
        </div>
        <div class="admin-table-toolbar">
          <label class="admin-search-field" for="storeSearchQuery">Find a store<input id="storeSearchQuery" value="${escapeHtml(storeSearch)}" placeholder="Store name, location or cuisine" /></label>
          <label for="storeServiceFilter">Service<select id="storeServiceFilter">
            <option value="all" ${storeServiceFilter === 'all' ? 'selected' : ''}>All services</option>
            <option value="food" ${storeServiceFilter === 'food' ? 'selected' : ''}>Food</option>
            <option value="grocery" ${storeServiceFilter === 'grocery' ? 'selected' : ''}>Grocery</option>
          </select></label>
          <button type="button" id="applyStoreSearch" class="ghost">Apply</button>
        </div>
        <table>
          <thead><tr><th>Outlet</th><th>Service</th><th>Rating</th><th>Availability</th><th>Intake mode</th><th>ETA</th><th>Delivery fee</th></tr></thead>
          <tbody>
            ${visibleStores.length
              ? visibleStores.map((s) => {
                  const service = getStoreService(s);
                  const serviceLabel = service === 'grocery' ? 'Grocery' : service === 'food' ? 'Food' : 'Unknown';
                  const availability = s.openNow === true ? 'Open' : s.openNow === false ? 'Closed' : 'Unknown';
                  const intakeMode = s.intakeMode ?? (s.isOpen === false ? 'MANUAL_PAUSE' : '—');
                  return `
              <tr>
                <td><strong>${escapeHtml(s.name)}</strong><small class="muted admin-cell-sub">${escapeHtml(s.location ?? short(String(s.id)))}</small></td>
                <td><span class="admin-service-tag ${service}">${serviceLabel}</span></td>
                <td>${s.rating ? `${s.rating.average.toFixed(1)} (${s.rating.count})` : '—'}</td>
                <td><span class="badge">${availability}</span></td>
                <td><span class="admin-intake-mode">${escapeHtml(String(intakeMode).replaceAll('_', ' '))}</span></td>
                <td>${s.etaMinutes != null ? `${s.etaMinutes} min` : '—'}</td>
                <td class="admin-money">${s.deliveryFeePaisa != null ? fmtMoney(s.deliveryFeePaisa) : '—'}</td>
              </tr>`;
                }).join('')
              : '<tr><td colspan="7" class="muted admin-empty-state">No stores match these filters, or no store data is available.</td></tr>'}
          </tbody>
        </table>
      </section>

      <section class="card admin-data-card" id="panel-inventory">
        <div class="admin-section-heading"><div><h2 style="margin:0;font-size:1.05rem">Inventory & reconciliation</h2><p class="muted">Facility-scoped stock levels, adjustment history and discrepancy checks</p></div></div>
        <div class="row" style="gap:.35rem;align-items:end">
          <div style="flex:1">
            <label for="invStoreId">Store ID</label>
            <input id="invStoreId" value="${escapeHtml(inventoryStoreId)}" placeholder="store uuid" />
          </div>
          <button type="button" id="loadInv" class="ghost">Load</button>
        </div>
        ${inventorySummary ? `
          <div class="admin-inventory-summary" aria-label="Inventory summary">
            <div><small>Total SKUs</small><strong>${inventorySummary.totalProducts}</strong></div>
            <div><small>Out of stock</small><strong>${inventorySummary.outCount}</strong></div>
            <div><small>Low stock</small><strong>${inventorySummary.lowCount}</strong><small class="muted">Uses server policy threshold</small></div>
          </div>` : ''}
        ${inventoryStoreId && inventoryByStore.has(inventoryStoreId)
            ? (() => {
                const inv = inventoryByStore.get(inventoryStoreId)!;
                return `
                <p class="muted" style="margin:.5rem 0">${inv.length} products</p>
                <table>
                  <thead>
                    <tr><th>Product</th><th>Available</th><th>Reserved</th><th>Consumed</th><th></th></tr>
                  </thead>
                  <tbody>
                    ${inv.length ? inv.map((i) => `
                      <tr>
                        <td><code title="${escapeHtml(i.productId)}">${shortHtml(String(i.productId))}</code></td>
                        <td><span class="badge">${i.available}</span></td>
                        <td class="muted">${i.reserved}</td>
                        <td class="muted">${i.consumed ?? '—'}</td>
                        <td>
                          <button type="button" class="ghost" data-restock="${escapeHtml(i.productId)}" data-store="${escapeHtml(inventoryStoreId)}"${restockDisabled() ? ' disabled' : ''}>+10</button>
                          <button type="button" class="ghost" data-restock50="${escapeHtml(i.productId)}" data-store="${escapeHtml(inventoryStoreId)}"${restockDisabled() ? ' disabled' : ''}>+50</button>
                        </td>
                      </tr>`).join('') : '<tr><td colspan="5" class="muted">No inventory</td></tr>'}
                  </tbody>
                </table>`;
              })()
            : '<p class="muted" style="margin:.5rem 0">Enter a store ID to view inventory</p>'
        }
        ${inventoryStoreId ? `
          <div class="admin-inventory-recon-tools">
            <button type="button" id="runInvReconciliation" class="ghost" ${inventoryReconLoading ? 'disabled' : ''}>${inventoryReconLoading ? 'Checking…' : 'Run reconciliation'}</button>
            <span class="muted">Read-only check · ${inventoryAdjustments.length} recent adjustments loaded</span>
          </div>` : ''}
        ${inventoryReconciliation ? `
          <div class="admin-recon-report">
            <div class="admin-section-heading"><strong>Reconciliation result</strong><small class="muted">Checked ${escapeHtml(new Date(inventoryReconciliation.checkedAt).toLocaleString('en-IN'))}</small></div>
            <div class="admin-inventory-summary">
              <div><small>Discrepancies</small><strong>${inventoryReconciliation.discrepancies.length}</strong></div>
              <div><small>Stuck operations</small><strong>${inventoryReconciliation.stuckOperations.length}</strong></div>
            </div>
            ${inventoryReconciliation.discrepancies.length ? `<h3>Discrepancies</h3><ul class="admin-issue-list">${inventoryReconciliation.discrepancies.map((item) => `<li><strong>${escapeHtml(item.kind)}</strong> · ${escapeHtml(item.detail)}</li>`).join('')}</ul>` : ''}
            ${inventoryReconciliation.stuckOperations.length ? `<h3>Stuck stock operations</h3><ul class="admin-issue-list">${inventoryReconciliation.stuckOperations.map((item) => `<li><strong>${escapeHtml(item.kind)}</strong> · <code>${escapeHtml(item.operationKey)}</code> · ${item.createdAt === null ? 'no source event (legacy)' : escapeHtml(item.createdAt)}</li>`).join('')}</ul>` : ''}
            ${inventoryReconciliation.discrepancies.length === 0 && inventoryReconciliation.stuckOperations.length === 0 ? '<p class="muted">No discrepancies or stuck operations were returned.</p>' : ''}
          </div>` : ''}
        ${inventoryStoreId ? `
          <h3 class="admin-subheading">Recent inventory adjustments</h3>
          <table><thead><tr><th>When</th><th>Product</th><th>From</th><th>To</th><th>Change</th></tr></thead>
            <tbody>${inventoryAdjustments.length ? inventoryAdjustments.slice(0, 10).map((adjustment) => `
              <tr><td class="muted">${escapeHtml(new Date(adjustment.createdAt).toLocaleString('en-IN'))}</td><td><code>${shortHtml(adjustment.productId)}</code></td><td>${adjustment.fromQty}</td><td>${adjustment.toQty}</td><td>${adjustment.delta > 0 ? '+' : ''}${adjustment.delta}</td></tr>
            `).join('') : '<tr><td colspan="5" class="muted">No inventory adjustments returned for this facility.</td></tr>'}</tbody>
          </table>` : ''}
      </section>

      <section class="card" id="panel-promos">
        <h2 style="margin:0 0 .6rem;font-size:1rem">Promos (${promos.length})</h2>
        <p class="muted" style="margin:0 0 .5rem">Promo codes — toggle enabled/disabled</p>
        <table>
          <thead>
            <tr><th>Code</th><th>Type</th><th>Discount</th><th>Min</th><th>On</th><th></th></tr>
          </thead>
          <tbody>
            ${
              promos.length
                ? promos.map((p) => `
              <tr>
                <td><code>${escapeHtml(p.code)}</code></td>
                <td class="muted">${escapeHtml(p.kind)}</td>
                <td>${p.kind === 'percent_discount' ? `${p.discountPercent ?? 0}%` : `${p.discountPaisa}p`}</td>
                <td class="muted">${p.minSubtotalPaisa}p</td>
                <td><span class="badge">${p.enabled ? 'on' : 'off'}</span></td>
                <td>
                  <button type="button" class="ghost" data-promo-on="${escapeHtml(p.code)}">On</button>
                  <button type="button" class="ghost" data-promo-off="${escapeHtml(p.code)}">Off</button>
                </td>
              </tr>`).join('')
                : '<tr><td colspan="6" class="muted">No promos</td></tr>'
            }
          </tbody>
        </table>
      </section>

      <section class="card admin-data-card">
        <h2 style="margin:0 0 .6rem;font-size:1rem" id="panel-returns">Returns (${returnRequests.length})</h2>
        <p class="muted" style="margin:0 0 .5rem">Return requests — inspect and resolve</p>
        <table>
          <thead>
            <tr><th>Id</th><th>Order</th><th>Reason</th><th>Status</th><th>Resolution</th><th></th></tr>
          </thead>
          <tbody>
            ${
              returnRequests.length
                ? returnRequests.map((r) => `
              <tr>
                <td><code title="${escapeHtml(r.id)}">${shortHtml(String(r.id))}</code></td>
                <td><code title="${escapeHtml(r.orderId)}">${shortHtml(String(r.orderId))}</code></td>
                <td class="muted">${escapeHtml(r.reasonCode)}</td>
                <td><span class="badge">${escapeHtml(r.status)}</span></td>
                <td class="muted">${r.resolutionType ? `${escapeHtml(r.resolutionType)} ${r.resolutionAmountPaisa ?? ''}p` : '—'}</td>
                <td class="row">
                  ${
                    r.status === 'PENDING'
                      ? `<button type="button" class="ghost" data-inspect-return="${r.id}">Inspect</button>
                         <button type="button" data-resolve-return="${r.id}" data-resolve-type="REFUND">Refund</button>
                         <button type="button" class="danger" data-resolve-return="${r.id}" data-resolve-type="REJECTED">Reject</button>`
                      : ''
                  }
                </td>
              </tr>`).join('')
                : '<tr><td colspan="6" class="muted">No return requests</td></tr>'
            }
          </tbody>
        </table>
      </section>

      <section class="card admin-data-card" id="panel-support">
        <div class="admin-section-heading">
          <div><h2 style="margin:0;font-size:1.05rem">Support cases</h2><p class="muted">Buyer and rider complaints, linked order history and response trail</p></div>
          <span class="admin-count-label">${visibleSupportCases.length} ${supportCaseFilter === 'all' ? 'cases' : supportCaseFilter.toLowerCase() + ' cases'}</span>
        </div>
        <div class="admin-table-toolbar">
          <label for="supportCaseFilter">Queue status<select id="supportCaseFilter">
            <option value="OPEN" ${supportCaseFilter === 'OPEN' ? 'selected' : ''}>Open</option>
            <option value="RESOLVED" ${supportCaseFilter === 'RESOLVED' ? 'selected' : ''}>Resolved</option>
            <option value="CLOSED" ${supportCaseFilter === 'CLOSED' ? 'selected' : ''}>Closed</option>
            <option value="all" ${supportCaseFilter === 'all' ? 'selected' : ''}>All cases</option>
          </select></label>
          <button type="button" id="applySupportFilter" class="ghost">Apply</button>
        </div>
        ${supportCasesError ? `<div class="admin-load-error" role="alert"><strong>Support queue unavailable.</strong> ${escapeHtml(supportCasesError)} <button type="button" class="ghost" id="retrySupportCases">Retry</button></div>` : ''}
        <table>
          <thead><tr><th>Case</th><th>Intent</th><th>Order</th><th>Status</th><th>Last updated</th><th></th></tr></thead>
          <tbody>
            ${visibleSupportCases.length ? visibleSupportCases.map((supportCase) => `
              <tr>
                <td><strong>${escapeHtml(supportCase.subject)}</strong><small class="muted admin-cell-sub">${shortHtml(supportCase.id)}</small></td>
                <td>${escapeHtml(supportCase.intent.replaceAll('_', ' '))}</td>
                <td>${supportCase.orderId ? `<code>${shortHtml(supportCase.orderId)}</code>` : '—'}</td>
                <td><span class="badge">${escapeHtml(supportCase.status)}</span></td>
                <td class="muted">${escapeHtml(new Date(supportCase.updatedAt).toLocaleString('en-IN'))}</td>
                <td><button type="button" class="ghost" data-support-view="${escapeHtml(supportCase.id)}">Review</button></td>
              </tr>`).join('') : supportCasesError
                ? '<tr><td colspan="6" class="muted admin-empty-state">Support case rows could not be loaded. Use Retry above.</td></tr>'
                : '<tr><td colspan="6" class="muted admin-empty-state">No support cases in this queue.</td></tr>'}
          </tbody>
        </table>
      </section>

      <section class="card admin-data-card" id="panel-moderation">
        <div class="admin-section-heading">
          <div>
            <span class="admin-eyebrow">TRUST & SAFETY</span>
            <h2 style="margin:0;font-size:1.05rem">Content moderation queue</h2>
            <p class="muted">Admin-only review metadata for marketplace content and reports</p>
          </div>
          <span class="admin-count-label">${moderationQueue.length} loaded / up to 100</span>
        </div>
        <div class="admin-table-toolbar">
          <label for="moderationStatusFilter">Queue status
            <select id="moderationStatusFilter">
              <option value="PENDING" ${moderationStatusFilter === 'PENDING' ? 'selected' : ''}>Pending</option>
              <option value="ESCALATED" ${moderationStatusFilter === 'ESCALATED' ? 'selected' : ''}>Escalated</option>
              <option value="APPROVED" ${moderationStatusFilter === 'APPROVED' ? 'selected' : ''}>Approved</option>
              <option value="REJECTED" ${moderationStatusFilter === 'REJECTED' ? 'selected' : ''}>Rejected</option>
              <option value="ALL" ${moderationStatusFilter === 'ALL' ? 'selected' : ''}>All statuses</option>
            </select>
          </label>
          <button type="button" id="applyModerationFilter" class="ghost" ${moderationQueueLoading ? 'disabled' : ''}>Apply filter</button>
          <button type="button" id="retryModerationQueue" class="ghost" ${moderationQueueLoading ? 'disabled' : ''}>Retry</button>
        </div>
        ${moderationQueueError ? `<div class="admin-load-error" role="alert"><strong>Moderation queue unavailable.</strong> ${escapeHtml(moderationQueueError)} Use Retry to reload.</div>` : ''}
        <p class="admin-moderation-note muted">
          This API currently returns metadata only (no original content or review context). This screen is read-only; approval, rejection and escalation actions are intentionally not exposed here.
        </p>
        ${moderationQueueLoading ? '<div class="admin-load-state" role="status"><span class="admin-spinner" aria-hidden="true"></span> Loading moderation queue…</div>' : ''}
        <table>
          <thead><tr><th>Created</th><th>Content reference</th><th>Priority</th><th>Status</th><th>Rule</th><th>Reason(s)</th><th>Reviewer / escalation</th></tr></thead>
          <tbody>
            ${moderationQueue.length ? moderationQueue.map((review) => {
              const createdAt = new Date(review.createdAt);
              const createdLabel = Number.isNaN(createdAt.getTime()) ? '—' : createdAt.toLocaleString('en-IN');
              const escalatedAt = review.escalatedAt ? new Date(review.escalatedAt) : null;
              const escalatedLabel = escalatedAt && !Number.isNaN(escalatedAt.getTime()) ? escalatedAt.toLocaleString('en-IN') : '';
              const reasons = review.reasons.length ? review.reasons.join(' · ') : 'No reason supplied';
              return `
                <tr>
                  <td class="muted">${escapeHtml(createdLabel)}</td>
                  <td><strong><code title="${escapeHtml(review.contentId)}">${escapeHtml(short(review.contentId))}</code></strong><small class="muted admin-cell-sub">${escapeHtml(review.contentType)}</small></td>
                  <td><span class="admin-moderation-priority">${escapeHtml(review.priority)}</span></td>
                  <td><span class="badge">${escapeHtml(review.status)}</span></td>
                  <td>${review.rule ? `<code>${escapeHtml(review.rule)}</code>` : '—'}</td>
                  <td class="admin-moderation-reasons">${escapeHtml(reasons)}</td>
                  <td>${review.reviewedBy ? `<code title="${escapeHtml(review.reviewedBy)}">${escapeHtml(short(review.reviewedBy))}</code>` : '—'}${escalatedLabel ? `<small class="muted admin-cell-sub">Escalated ${escapeHtml(escalatedLabel)}</small>` : ''}</td>
                </tr>`;
            }).join('') : moderationQueueError
              ? '<tr><td colspan="7" class="muted admin-empty-state">Queue data could not be loaded. Use Retry above.</td></tr>'
              : moderationQueueLoading
                ? '<tr><td colspan="7" class="muted admin-empty-state">Loading moderation reviews…</td></tr>'
                : '<tr><td colspan="7" class="muted admin-empty-state">No reviews match this status.</td></tr>'}
          </tbody>
        </table>
      </section>

      ${supportCaseLoadingId ? `<section class="card admin-support-detail" aria-live="polite" aria-busy="true"><span class="admin-spinner" aria-hidden="true"></span> Loading support case…</section>` : ''}
      ${activeSupportCase ? `
        <section class="card admin-support-detail">
          <div class="admin-section-heading"><div><span class="admin-eyebrow">CASE REVIEW</span><h2>${escapeHtml(activeSupportCase.subject)}</h2><p class="muted">Case ${shortHtml(activeSupportCase.id)} · ${escapeHtml(activeSupportCase.intent.replaceAll('_', ' '))}${activeSupportCase.orderId ? ` · Order ${shortHtml(activeSupportCase.orderId)}` : ''}</p></div><button type="button" class="ghost" id="closeSupportCaseDetail">Close panel</button></div>
          <p><span class="badge">${escapeHtml(activeSupportCase.status)}</span></p>
          <div class="admin-support-columns">
            <div><h3>Conversation</h3>
              <div class="admin-support-messages">
                ${activeSupportCase.messages?.length ? activeSupportCase.messages.map((message) => `
                  <article class="admin-support-message"><div><strong>${escapeHtml(message.authorRole)}</strong><time>${escapeHtml(new Date(message.createdAt).toLocaleString('en-IN'))}</time></div><p>${escapeHtml(message.body)}</p></article>
                `).join('') : '<p class="muted">No message history was returned for this case.</p>'}
              </div>
              ${activeSupportCase.status !== 'CLOSED' ? `
                <label for="support-reply-body">Reply to customer or rider</label>
                <textarea id="support-reply-body" rows="3" placeholder="Write a clear response. Do not include internal-only notes."></textarea>
                <button type="button" id="sendSupportReply" ${supportMutationBusy ? 'disabled' : ''}>Send reply</button>` : '<p class="muted">This case is closed. Reopen it before sending another reply.</p>'}
            </div>
            <aside><h3>Order & case timeline</h3>
              <ol class="admin-timeline">
                ${activeSupportTimeline.length ? activeSupportTimeline.map((entry) => `
                  <li><strong>${escapeHtml(entry.label)}</strong><time>${escapeHtml(new Date(entry.at).toLocaleString('en-IN'))}</time><p class="muted">${escapeHtml(entry.kind)}${entry.note ? ` · ${escapeHtml(entry.note)}` : ''}</p></li>
                `).join('') : '<li class="muted">No timeline entries returned.</li>'}
              </ol>
            </aside>
          </div>
          <div class="admin-support-actions">
            ${activeSupportCase.status !== 'RESOLVED' ? `<button type="button" class="ghost" data-support-status="RESOLVED" ${supportMutationBusy ? 'disabled' : ''}>Mark resolved</button>` : ''}
            ${activeSupportCase.status !== 'CLOSED' ? `<button type="button" class="ghost" data-support-status="CLOSED" ${supportMutationBusy ? 'disabled' : ''}>Close case</button>` : ''}
            ${activeSupportCase.status !== 'OPEN' ? `<button type="button" class="ghost" data-support-status="OPEN" ${supportMutationBusy ? 'disabled' : ''}>Reopen case</button>` : ''}
          </div>
        </section>` : ''}

      <section class="card">
        <h2 style="margin:0 0 .6rem;font-size:1rem">Serviceability checker</h2>
        <p class="muted" style="margin:0 0 .5rem">Test coordinates against configured Bihar city coverage (Patna example)</p>
        <div class="row" style="gap:.35rem;align-items:end">
          <div style="flex:1">
            <label for="svcLat">Latitude</label>
            <input id="svcLat" type="number" step="any" value="${escapeHtml(svcLat)}" placeholder="25.5941" />
          </div>
          <div style="flex:1">
            <label for="svcLng">Longitude</label>
            <input id="svcLng" type="number" step="any" value="${escapeHtml(svcLng)}" placeholder="85.1376" />
          </div>
          <button type="button" id="checkSvc" class="ghost">Check</button>
        </div>
        <div id="svcResult" style="margin-top:.5rem"></div>
      </section>

      ` : ''}
      <p class="status admin-status" role="status" aria-live="polite">${escapeHtml(statusMsg)}</p>
      ${me ? '</div></div>' : ''}
    </main>
  `;
  if (modalHtml) root!.insertAdjacentHTML('beforeend', modalHtml);

  bindEvent(document.querySelector('#auth-phone'), 'input', () => {
    authPhone = (document.querySelector('#auth-phone') as HTMLInputElement).value.replace(/\D/g, '').slice(0, 10);
  });
  bindEvent(document.querySelector('#auth-code'), 'input', () => {
    authCode = (document.querySelector('#auth-code') as HTMLInputElement).value.replace(/\D/g, '').slice(0, 6);
  });
  bindEvent(document.querySelector('#auth-send'), 'click', () => { void sendAdminOtp(); });
  bindEvent(document.querySelector('#auth-verify'), 'click', () => { void verifyAdminOtp(); });
  bindEvent(document.querySelector('#auth-resend'), 'click', () => { if (resendIn <= 0) void sendAdminOtp(); });
  bindEvent(document.querySelector('#auth-back'), 'click', () => { authPhase = 'phone'; authCode = ''; authError = ''; render(); });
  bindEvent(document.querySelector('#signout'), 'click', () => { void adminLogout(); });
  bindEvent(document.querySelector('#retry-refresh'), 'click', () => {
    void refresh().catch((e) => setStatus(e instanceof Error ? e.message : String(e)));
  });
bindEvent(document.querySelector('#save'), 'click', () => {
    token = (document.querySelector('#token') as HTMLTextAreaElement).value.trim();
    setStatus('Loading…');
    void refresh()
      .then(() => setStatus('Loaded'))
      .catch((e) => setStatus(String(e)));
  });
bindEvent(document.querySelector('#reload'), 'click', () => {
    void refresh()
      .then((refreshed) => { if (refreshed) setStatus('Reloaded'); })
      .catch((e) => setStatus(String(e)));
  });
  bindEvent(document.querySelector('#retryFinanceQueue'), 'click', () => {
    void refresh().then(() => setStatus('Finance queues refreshed')).catch((error) => setStatus(error instanceof Error ? error.message : String(error)));
  });
  bindEvent(document.querySelector('#applyOrderSearch'), 'click', () => {
    orderSearch = (document.querySelector('#orderSearchQuery') as HTMLInputElement | null)?.value.trim() ?? '';
    orderServiceFilter = (document.querySelector('#orderServiceFilter') as HTMLSelectElement | null)?.value as typeof orderServiceFilter ?? 'all';
    render();
  });
  bindEvent(document.querySelector('#applyStoreSearch'), 'click', () => {
    storeSearch = (document.querySelector('#storeSearchQuery') as HTMLInputElement | null)?.value.trim() ?? '';
    storeServiceFilter = (document.querySelector('#storeServiceFilter') as HTMLSelectElement | null)?.value as typeof storeServiceFilter ?? 'all';
    render();
  });
    document.querySelectorAll('.admin-nav-link, .admin-mobile-nav a').forEach((link) => {
    bindEvent(link, 'click', () => {
      document.querySelectorAll('.admin-nav-link').forEach((item) => item.classList.remove('is-active'));
      const target = (link as HTMLAnchorElement).getAttribute('href');
      document.querySelectorAll(`.admin-nav-link[href="${target}"]`).forEach((item) => item.classList.add('is-active'));
    });
  });
  bindEvent(document.querySelector('#retrySupportCases'), 'click', () => {
    void refresh().catch((error) => setStatus(error instanceof Error ? error.message : String(error)));
  });
  bindEvent(document.querySelector('#retryModerationQueue'), 'click', () => {
    void loadModerationQueue();
  });
  bindEvent(document.querySelector('#applyModerationFilter'), 'click', () => {
    moderationStatusFilter =
      (document.querySelector('#moderationStatusFilter') as HTMLSelectElement | null)?.value as ModerationQueueStatus ??
      'PENDING';
    void loadModerationQueue();
  });
  bindEvent(document.querySelector('#applySupportFilter'), 'click', () => {
    supportCaseFilter = (document.querySelector('#supportCaseFilter') as HTMLSelectElement | null)?.value as typeof supportCaseFilter ?? 'OPEN';
    render();
  });
  document.querySelectorAll('[data-support-view]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['supportView']!;
      void loadSupportCase(id);
    });
  });
  bindEvent(document.querySelector('#closeSupportCaseDetail'), 'click', () => {
    activeSupportCase = null;
    activeSupportTimeline = [];
    render();
  });
  bindEvent(document.querySelector('#sendSupportReply'), 'click', () => {
    void (async () => {
      const caseId = activeSupportCase?.id;
      const body = (document.querySelector('#support-reply-body') as HTMLTextAreaElement | null)?.value.trim() ?? '';
      if (!caseId || !body) {
        setStatus('Enter a reply before sending.');
        return;
      }
      if (!(await confirmModal('REPLY_SUPPORT_CASE', short(caseId)))) return;
      supportMutationBusy = true;
      render();
      try {
        await client().replySupportCase(caseId, { body });
        await refresh();
        await loadSupportCase(caseId);
        setStatus(`Reply sent on case ${short(caseId)}`);
      } catch (error) {
        setStatus(error instanceof Error ? error.message : String(error));
      } finally {
        supportMutationBusy = false;
        render();
      }
    })();
  });
  document.querySelectorAll('[data-support-status]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      void (async () => {
        const caseId = activeSupportCase?.id;
        const status = (btn as HTMLElement).dataset['supportStatus'] as 'OPEN' | 'RESOLVED' | 'CLOSED';
        if (!caseId || !['OPEN', 'RESOLVED', 'CLOSED'].includes(status)) return;
        const kind = status === 'OPEN' ? 'REOPEN_SUPPORT_CASE' : status === 'RESOLVED' ? 'RESOLVE_SUPPORT_CASE' : 'CLOSE_SUPPORT_CASE';
        if (!(await confirmModal(kind, short(caseId)))) return;
        supportMutationBusy = true;
        render();
        try {
          await client().updateSupportCase(caseId, { status });
          await refresh();
          await loadSupportCase(caseId);
          setStatus(`Support case ${short(caseId)} → ${status}`);
        } catch (error) {
          setStatus(error instanceof Error ? error.message : String(error));
        } finally {
          supportMutationBusy = false;
          render();
        }
      })();
    });
  });
bindEvent(document.querySelector('#applyBuyer'), 'click', () => {
    buyerFilter = (document.querySelector('#buyerFilter') as HTMLInputElement | null)?.value.trim() ?? '';
    void refresh()
      .then(() => setStatus(buyerFilter ? `Orders for buyer ${short(buyerFilter)}` : 'All orders'))
      .catch((e: unknown) => setStatus(e instanceof Error ? e.message : String(e)));
  });
bindEvent(document.querySelector('#applyFilter'), 'click', () => {
    statusFilter = (document.querySelector('#statusFilter') as HTMLInputElement).value.trim();
    void refresh().catch((e) => setStatus(String(e)));
  });
bindEvent(document.querySelector('#lookupBtn'), 'click', () => {
    const id = (document.querySelector('#lookupId') as HTMLInputElement).value.trim();
    if (!id) return;
    void client()
      .getOrder(id)
      .then((o) => {
        lookupOrder = o;
        render();
        setStatus(`Loaded ${short(o.id)} · ${o.status}`);
      })
      .catch((e: unknown) => setStatus(e instanceof Error ? e.message : String(e)));
  });

  const lookupClearBtn = document.querySelector('#lookupClear');
  if (lookupClearBtn) {
    bindEvent(lookupClearBtn, 'click', () => {
      lookupOrder = null;
      render();
    });
  }

  document.querySelectorAll('[data-cancel]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      void (async () => {
        const id = (btn as HTMLElement).dataset['cancel']!;
        const reason = (await showModal('Cancel reason (annotated on event)', [{ label: 'Reason', placeholder: 'ops-initiated', defaultValue: 'ops-initiated' }]))?.trim();
        if (reason === undefined) return; // dismissed
        if (!(await confirmModal('CANCEL_ORDER', id))) return;
        void client()
          .cancelOrder(id, reason ? { reason } : undefined)
          .then((o) => refresh().then(() => o))
          .then((o) =>
            setStatus(
              o.refund?.paymentStatus === 'REFUNDED'
                ? `Cancelled ${short(id)} · refunded · ${o.status}`
                : `Cancelled ${short(id)} · ${o.status}`,
            ),
          )
          .catch((e) => setStatus(String(e)));
      })();
    });
  });
  document.querySelectorAll('[data-complete-return]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      void (async () => {
        const id = (btn as HTMLElement).dataset['completeReturn']!;
        if (!(await confirmModal('COMPLETE_RETURN', id))) return;
        void client()
          .completeOrderReturn(id)
          .then((o) => refresh().then(() => o))
          .then((o) => setStatus(`Return complete ${short(id)} · ${o.status}`))
          .catch((e) => setStatus(String(e)));
      })();
    });
  });
  document.querySelectorAll('[data-settle]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      void (async () => {
        const id = (btn as HTMLElement).dataset['settle']!;
        if (!(await confirmModal('SETTLE_ORDER', id))) return;
        void client()
          .settleOrder(id)
          .then((o) => refresh().then(() => o))
          .then((o) => setStatus(`Settled ${short(id)} · ${o.status}`))
          .catch((e) => setStatus(String(e)));
      })();
    });
  });
  document.querySelectorAll('[data-events]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['events']!;
      void loadOrderTimeline(id);
    });
  });
  bindEvent(document.querySelector('#closeOrderTimeline'), 'click', () => {
    activeOrderTimelineId = '';
    orderTimeline = null;
    orderTimelineLoading = false;
    render();
  });
  document.querySelectorAll('[data-refund]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      void (async () => {
        const id = (btn as HTMLElement).dataset['refund']!;
        if (import.meta.env.PROD || !payments.some(p => p.id === id && p.provider === 'mock' && p.status === 'CONFIRMED')) {
          setStatus('Refund executor unavailable. Finance reconciliation required.');
          return;
        }
        if (!(await confirmModal('REFUND_PAYMENT', id))) return;
        void client()
          .refundPayment(id)
          .then(async (result) => {
            await refresh();
            setStatus(`Test refund ledger: ${short(id)} · ${result.status}. No bank refund asserted.`);
          })
          .catch((e) => setStatus(String(e)));
      })();
    });
  });
bindEvent(document.querySelector('#auto-assign'), 'click', () => {
    void (async () => {
      const packed = dispatchQueue.filter((q) => String(q.status) === 'PACKED').length;
      if (!(await confirmModal('AUTO_ASSIGN', `${packed} packed orders`))) return;
      await client().autoAssignDispatch()
        .then((r) => refresh().then(() => r))
        .then((r) => setStatus(`Auto-assigned ${r.count} order(s)`))
        .catch((e) => setStatus(String(e)));
    })();
  });

  document.querySelectorAll('[data-city-save]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      void (async () => {
        const slug = (btn as HTMLElement).dataset['citySave']!;
        const patch: Record<string, number | string> = {};
        document
          .querySelectorAll(`[data-city="${slug}"]`)
          .forEach((el) => {
            const f = (el as HTMLElement).dataset['f']!;
            const v = (el as HTMLInputElement).value.trim();
            patch[f] = f === 'openLocal' || f === 'closeLocal' ? v : Number(v);
          });
        if (!(await confirmModal('CITY_CONFIG', slug))) return;
        void client()
          .updateCity(slug, patch)
          .then((c) =>
            refresh().then(() =>
              setStatus(`City ${slug} updated (fee ${c.deliveryFeePaisa}p, SLA ${c.slaMinutes}m)`),
            ),
          )
          .catch((e) => setStatus(String(e)));
      })();
    });
  });
  document.querySelectorAll('[data-flag-on]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      void (async () => {
        const key = (btn as HTMLElement).dataset['flagOn']!;
        if (!(await confirmModal('FLAG_ENABLE', key))) return;
        void client()
          .updateFlag(key, { enabled: true, killSwitch: false })
          .then(() => refresh())
          .then(() => setStatus(`Flag ${key} → on`))
          .catch((e) => setStatus(String(e)));
      })();
    });
  });
  document.querySelectorAll('[data-flag-off]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      void (async () => {
        const key = (btn as HTMLElement).dataset['flagOff']!;
        if (!(await confirmModal('FLAG_DISABLE', key))) return;
        void client()
          .updateFlag(key, { enabled: false })
          .then(() => refresh())
          .then(() => setStatus(`Flag ${key} → off`))
          .catch((e) => setStatus(String(e)));
      })();
    });
  });
  document.querySelectorAll('[data-flag-kill]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      void (async () => {
        const key = (btn as HTMLElement).dataset['flagKill']!;
        if (!(await confirmModal('FLAG_KILL', key))) return;
        void client()
          .updateFlag(key, { killSwitch: true })
          .then(() => refresh())
          .then(() => setStatus(`Flag ${key} kill switch on`))
          .catch((e) => setStatus(String(e)));
      })();
    });
  });
  document.querySelectorAll('[data-flag-unkill]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      void (async () => {
        const key = (btn as HTMLElement).dataset['flagUnkill']!;
        if (!(await confirmModal('FLAG_UNKILL', key))) return;
        await client()
          .updateFlag(key, { killSwitch: false, enabled: true })
          .then(() => refresh())
          .then(() => setStatus(`Flag ${key} kill switch off`))
          .catch((e) => setStatus(String(e)));
      })();
    });
  });

  document.querySelectorAll('[data-dispatch]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['dispatch']!;
      void (async () => {
        if (!(await confirmModal('ASSIGN_RIDER', id))) return;
        await client()
          .assignDispatch(id)
          .then((a) => refresh().then(() => a))
          .then((a) => setStatus(`Dispatched ${short(id)} · rider ${short(String(a.riderId ?? '—'))}`))
          .catch((e) => setStatus(String(e)));
      })();
    });
  });

  bindEvent(document.querySelector('#loadInv'), 'click', () => {
    const storeId = (document.querySelector('#invStoreId') as HTMLInputElement | null)?.value.trim() ?? '';
    statusMsg = '';
    if (storeId !== inventoryStoreId) {
      inventoryStoreId = storeId;
      stockReady = false;
      clearInventoryDetails();
      render();
    }
    void refresh()
      .then((refreshed) => {
        if (!refreshed) return;
        if (!inventoryStoreId) return setStatus('Enter a store ID');
        setStatus(stockReady ? `Inventory loaded for ${short(inventoryStoreId)}` : 'Inventory unavailable. Reload before restocking.');
      })
      // The refresh alert clears on reconnect. Do not duplicate it in the persistent footer.
      .catch(() => undefined);
  });
  bindEvent(document.querySelector('#runInvReconciliation'), 'click', () => {
    if (!inventoryStoreId) return;
    const storeId = inventoryStoreId;
    const isCurrent = reconciliationGuard.begin();
    inventoryReconLoading = true;
    render();
    void client().reconcileStore(storeId)
      .then((report) => {
        if (!isCurrent()) return;
        if (report.storeId !== storeId) throw new Error('Inventory report did not match the selected store.');
        inventoryReconciliation = report;
        setStatus(`Reconciliation checked ${short(storeId)} · ${report.discrepancies.length} discrepancy(s)`);
      })
      .catch((error) => {
        if (isCurrent()) setStatus(error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        if (!isCurrent()) return;
        inventoryReconLoading = false;
        render();
      });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-restock], [data-restock50]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const { store, restock: ten, restock50: fifty } = btn.dataset;
      if (store && btn.isConnected) void restock(store, ten ?? fifty ?? '', ten ? 10 : 50);
    });
  });

  document.querySelectorAll('[data-promo-on]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const code = (btn as HTMLElement).dataset['promoOn']!;
      void (async () => {
        if (!(await confirmModal('PROMO_ENABLE', code))) return;
        await client()
          .updatePromo(code, { enabled: true })
          .then(() => refresh())
          .then(() => setStatus(`Promo ${code} → on`))
          .catch((e) => setStatus(String(e)));
      })();
    });
  });

  document.querySelectorAll('[data-promo-off]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      void (async () => {
        const code = (btn as HTMLElement).dataset['promoOff']!;
        if (!(await confirmModal('PROMO_DISABLE', code))) return;
        void client()
          .updatePromo(code, { enabled: false })
          .then(() => refresh())
          .then(() => setStatus(`Promo ${code} → off`))
          .catch((e) => setStatus(String(e)));
      })();
    });
  });

  document.querySelectorAll('[data-inspect-return]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['inspectReturn']!;
      const r = returnRequests.find((x) => x.id === id);
      if (r) {
        setStatus(`Return ${short(id)} · ${r.reasonCode} · ${r.description ?? 'no desc'} · evidence: ${r.evidenceUrls.length} file(s) · FSSAI: ${r.fssaiFlag ? 'yes' : 'no'}`);
      }
    });
  });

  document.querySelectorAll('[data-resolve-return]').forEach((btn) => {
    bindEvent(btn, 'click', async () => {
      const id = (btn as HTMLElement).dataset['resolveReturn']!;
      const type = (btn as HTMLElement).dataset['resolveType'] as 'REFUND' | 'REJECTED';
      const fields: { label: string; placeholder?: string; defaultValue?: string }[] = [
        { label: `Resolution notes (${type})`, placeholder: 'Optional notes', defaultValue: '' },
      ];
      if (type === 'REFUND') {
        fields.push({ label: 'Refund amount in paisa', placeholder: '0', defaultValue: '0' });
      }
      const result = await showModal(`Resolve return: ${type}`, fields);
      if (result === null) return;
      const parts = result.split('\n');
      const notes = parts[0]?.trim() ?? '';
      const amountPaisa = type === 'REFUND' ? (Number(parts[1]) || 0) : 0;
      if (type === 'REFUND' && !(await confirmModal('REFUND_RETURN', id))) return;
      if (type === 'REJECTED' && !(await confirmModal('REJECT_RETURN', id))) return;
      void client()
        .resolveReturnRequest(id, { type, notes, amountPaisa })
        .then(() => refresh())
        .then(() => setStatus(`Return ${short(id)} resolved: ${type}`))
        .catch((e) => setStatus(String(e)));
    });
  });

  bindEvent(document.querySelector('#checkSvc'), 'click', () => {
    svcLat = (document.querySelector('#svcLat') as HTMLInputElement | null)?.value.trim() ?? '';
    svcLng = (document.querySelector('#svcLng') as HTMLInputElement | null)?.value.trim() ?? '';
    const lat = parseFloat(svcLat);
    const lng = parseFloat(svcLng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      setStatus('Enter valid coordinates (latitude −90 to 90, longitude −180 to 180)');
      return;
    }
    void client()
      .checkServiceability({ lat, lng })
      .then((r) => {
        const el = document.querySelector('#svcResult');
        if (!el) return;
        if (!r.serviceable) {
          el.innerHTML = '<p class="muted">Not serviceable at this location</p>';
        } else if (r.best) {
          const b = r.best;
          el.innerHTML = `<p><span class="badge">serviceable</span> ${escapeHtml(b.cityName)} · ${b.distanceKm.toFixed(1)}km away · ETA ${b.etaMinutes ?? '—'}m · store <code>${shortHtml(String(b.storeId ?? '—'))}</code></p>`;
        } else {
          el.innerHTML = '<p class="muted">Coverage matched, but no best store was returned. Verify the serviceability configuration.</p>';
        }
        setStatus(`Serviceability: ${r.serviceable ? 'yes' : 'no'} (${r.hits.length} city hit(s))`);
      })
      .catch((e) => setStatus(String(e)));
  });

  restoreFormControls(root as HTMLElement, formControls);
  const dialog = root!.querySelector<HTMLElement>('[data-admin-modal] [role="dialog"]');
  setDialogBackgroundInert(root as HTMLElement, Boolean(dialog));
  if (dialog) {
    dialog.addEventListener('keydown', (event) => {
      handleDialogKeydown(dialog, event, dismissActiveModal);
    });
    if (activeWasInModal) {
      const restoredControl = activeControl ? restoreActiveControl(dialog, activeControl) : false;
      const focusTarget = restoredControl ? null : restoreFocusLocator(dialog, focusLocator);
      if (focusTarget) focusTarget.focus();
      else if (!restoredControl) focusDialog(dialog);
    } else {
      focusDialog(dialog);
    }
  } else if (activeControl) {
    restoreActiveControl(root as HTMLElement, activeControl);
  } else if (focusLocator && !activeWasInModal) {
    restoreFocusLocator(root as HTMLElement, focusLocator)?.focus();
  }
}

// S2.23 — dark mode default (ops app); stored 'light' override wins.
document.documentElement.classList.toggle(
  'dark',
  darkModeDefault({ load: () => { try { return localStorage.getItem('faltu_admin_theme'); } catch { return null; } } }) === 'dark',
);

// Live push via ws-gateway (order transitions mirror onto ops:orders);
// 120s poll stays as a reconciliation safety net.
const WS_URL = (import.meta.env.VITE_WS_URL as string | undefined) ?? 'ws://localhost:3001';
void restoreBrowserSession(API_BASE).then((restored) => {
  token = restored ?? '';
  authError = '';
  render();
  if (token) void refresh().catch((e) => setStatus(String(e)));
connectOpsSocket({
  url: WS_URL,
  getToken: () => token || null,
  onEvent: () => {
    if (token) void refresh().catch(() => undefined);
  },
});
// Fleet map feed (REALTIME_OPS_DASHBOARD.md Fleet map): ops:fleet carries
// location.ping / location.matched frames via the ws-gateway bridge.
connectOpsSocket({
  url: WS_URL,
  getToken: () => token || null,
  getChannel: () => 'ops:fleet',
  onEvent: (event, data) => {
    const d = data as {
      riderId?: string;
      lat?: number;
      lng?: number;
      speed?: number;
      batteryLevel?: number;
    };
    if (
      (event !== 'location.ping' && event !== 'location.matched') ||
      !d?.riderId ||
      typeof d.lat !== 'number' ||
      typeof d.lng !== 'number'
    ) {
      return;
    }
    opsSection.recordFix({
      riderId: d.riderId,
      lat: d.lat,
      lng: d.lng,
      speedKmh: d.speed,
      batteryLevel: d.batteryLevel,
    });
    scheduleRender();
  },
});
});
setInterval(() => {
  if (token) void refresh().catch(() => undefined);
}, 120_000);
// Service health cadence per REALTIME_OPS_DASHBOARD.md — every 10s.
setInterval(() => {
  if (token) void pollServiceHealth().catch(() => undefined);
}, 10_000);
// Freshness ticker — text-only, no full re-render.
setInterval(updateConnStatus, 5_000);
window.addEventListener('online', () => {
  updateConnStatus();
  if (token) void refresh().catch((e) => setStatus(String(e)));
});
window.addEventListener('offline', updateConnStatus);
