/**
 * Faltu Grocery Store Partner — dark-store ops console.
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
} from '@faltu/api-client';
import { connectOpsSocket } from '@faltu/utils/ws';
import '../../../packages/modules/web-tokens/tokens.css';
import '../../../packages/modules/web-tokens/components.css';
import { escapeHtml, short, bindEvent, paisa, paisaShort } from '@faltu/utils/ui';
import { relativeTime } from '@faltu/utils/time';
import { statusTone, summarizeOrders, stockAlerts, OPEN_ORDER_STATUSES, statusLabel, sortOrdersForOps, pendingAcceptance, surfaceFor, showsOpsMutations, slaUrgency, stockRank, orderGlance } from '@faltu/utils/ops';
import './style.css';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';
const root = document.querySelector('#app');
if (!root) throw new Error('#app missing');

let token = (() => { try { return localStorage.getItem('faltu_partner_token') ?? ''; } catch { return ''; } })();
let me: AuthUser | null = null;
let orders: Order[] = [];
let buyerFilter = '';
let statusFilter = '';
let returnsById = new Map<string, ReturnRequest>();
let products: StoreProduct[] = [];
let inventory: InventoryLevel[] = [];
let dispatchQueue: DispatchQueueItem[] = [];
let riderLoads: RiderLoad[] = [];
let tokenDraft = token;
const LOW_STOCK_QTY = 5;
let activeTab = 'orders';
let todayOrders: Order[] = [];
let sessionOpen = false;
const CANCELLABLE = ['CREATED', 'PENDING_PAYMENT', 'PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKED'];
let supplyOrders: { id: string; supplierId: string; storeId: string; status: string; grossPaisa: number; commissionPaisa: number; netPaisa: number; createdAt: string }[] = [];
let statements: { id: string; cycleStart: string; cycleEnd: string; grossPaisa: number; commissionPaisa: number; deductionsPaisa: number; netPaisa: number; status: string }[] = [];
let notifications: Notification[] = [];
let store: Store | null = null;
let myStores: Array<{ id: string; name: string }> = [];
let loading = false;
let loadFailed = false;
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
    getToken: () => token || null,
    onUnauthorized: handleUnauthorized,
  });
}

/** 401 while a bearer token was sent (or explicit sign-out) → clear session, drop to login state. */
function handleUnauthorized(msg = 'Session expired — sign in again') {
  if (!token && msg !== 'Signed out') return;
  token = '';
  tokenDraft = '';
  me = null;
  orders = [];
  todayOrders = [];
  products = [];
  inventory = [];
  dispatchQueue = [];
  riderLoads = [];
  notifications = [];
  try { localStorage.removeItem('faltu_partner_token'); } catch { /* private mode */ }
  setStatus(msg);
}

interface FocusSnap {
  sel: string;
  start: number | null;
  end: number | null;
}

/** Keep keyboard focus + caret across innerHTML re-renders (poll/WS/actions). */
function captureFocus(): FocusSnap | null {
  const el = document.activeElement as (HTMLElement & { selectionStart?: number | null; selectionEnd?: number | null }) | null;
  if (!el) return null;
  const key = el.dataset?.['focusKey'];
  const sel = key ? `[data-focus-key="${key}"]` : el.id ? `#${el.id}` : null;
  if (!sel) return null;
  return {
    sel,
    start: typeof el.selectionStart === 'number' ? el.selectionStart : null,
    end: typeof el.selectionEnd === 'number' ? el.selectionEnd : null,
  };
}

function restoreFocus(f: FocusSnap | null): void {
  if (!f) return;
  const el = document.querySelector(f.sel) as (HTMLInputElement & { setSelectionRange?: (a: number, b: number) => void }) | null;
  if (!el) return;
  el.focus();
  if (f.start != null && typeof el.setSelectionRange === 'function') {
    try {
      el.setSelectionRange(f.start, f.end ?? f.start);
    } catch {
      /* some inputs disallow selection APIs */
    }
  }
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

function lock(): string {
  return loading || loadFailed ? ' disabled' : '';
}

async function refresh(opts: { quiet?: boolean } = {}) {
  const api = client();
  if (!opts.quiet) loading = true;
  try {
  me = await api.me();
  try {
    myStores = (await api.listMyStores()).stores;
  } catch { myStores = []; }
  const sid = storeId();
  const q: { buyerId?: string; status?: string } = {};
  if (buyerFilter) q.buyerId = buyerFilter;
  if (statusFilter) q.status = statusFilter;
  // Urgency first: acceptance/picking queues before transit/terminal, FIFO inside.
  orders = sortOrdersForOps(await api.listOrders(Object.keys(q).length ? q : undefined));
  try { todayOrders = await api.listOrders({ ...q, ...todayRange(), limit: 200 }); } catch { todayOrders = []; }
  if (me && ['admin', 'support'].includes(me.role)) {
    try {
      const returns = await api.listReturnRequests({ limit: 200 });
      returnsById = new Map(returns.map((r) => [r.orderId, r]));
    } catch { returnsById = new Map(); }
  }
  if (!sid) {
    // No store claim on the JWT → refuse store-scoped reads rather than guess.
    products = [];
    inventory = [];
    store = null;
    dispatchQueue = [];
    riderLoads = [];
    if (!opts.quiet) loading = false;
    setStatus('Token has no storeId — mint a store-scoped partner token');
    render();
    return;
  }
  products = await api.listStoreProducts(sid);
  inventory = await api.listStoreInventory(sid);
  try { store = await api.getStore(sid); } catch { store = null; }
  try { dispatchQueue = await api.listDispatchQueue(); } catch { dispatchQueue = []; }
  try { riderLoads = await api.listDispatchLoads(); } catch { riderLoads = []; }
  try { supplyOrders = await api.listSupplyOrders(); supplyAvailable = true; } catch { supplyOrders = []; supplyAvailable = false; }
  try { statements = await api.listSupplierStatements(); statementsAvailable = true; } catch { statements = []; statementsAvailable = false; }
  try { notifications = await api.listNotifications({ limit: 40 }); } catch { notifications = []; }
  loadFailed = false;
  } catch (e) {
    loadFailed = true;
    throw e;
  } finally {
    if (!opts.quiet) loading = false;
    render();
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

function renderDashboard(): string {
  const summary = summarizeOrders(todayOrders);
  const deliveredToday = todayOrders.filter((o) => o.status === 'DELIVERED').length;
  const cancelledToday = todayOrders.filter((o) => o.status === 'CANCELLED').length;
  const surface = surfaceFor(me?.role);
  const ops = showsOpsMutations(surface);
  const waiting = pendingAcceptance(orders);
  const floor = orders.filter((o) =>
    surface === 'floor-pick'
      ? o.status === 'STORE_ACCEPTED' || o.status === 'PICKING'
      : o.status === 'PICKING',
  );
  const recent = [...orders].sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''))).slice(0, 6);
  const stock = stockAlerts(products, inventory, LOW_STOCK_QTY);
  const unread = notifications.filter((n) => !n.read).length;
  const queue = dispatchQueue.length;
  const freeRiders = riderLoads.filter((r) => r.active === 0).length;
  const attentionRows = (ops ? waiting : floor).slice(0, 8);
  return `
    <section class="card" aria-busy="${loading}">
      <h2 style="margin:0 0 .6rem;font-size:1rem">${ops ? 'Needs attention' : surface === 'floor-pick' ? 'Pick next' : 'Pack next'}${attentionRows.length ? ` · ${attentionRows.length}` : ''}</h2>
      ${ops ? '' : '<p class="muted" style="margin:0 0 .5rem">Barcode and shelf show only when the catalog sets them. Confirm each line from the list.</p>'}
      ${attentionRows.length === 0
        ? `<p class="muted" style="margin:0">${ops ? 'Nothing waiting for accept.' : 'Nothing in your queue.'}</p>`
        : `<ul class="attn" style="list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:.4rem">
            ${attentionRows.map((o) => `
              <li class="row" style="justify-content:space-between;gap:.5rem;align-items:center">
                <span><strong>${escapeHtml(orderGlance(o.items, (id) => products.find((p) => p.id === id)?.name ?? undefined) || short(String(o.id)))}</strong> <code title="${o.id}">${short(String(o.id))}</code> <span class="badge ${statusTone(String(o.status)) ? `status-${statusTone(String(o.status))}` : ''}">${escapeHtml(statusLabel(String(o.status)))}</span> <span class="muted">${escapeHtml(paisa(o.totalPaisa ?? 0))}</span></span>
                ${ops && o.status === 'PAYMENT_CONFIRMED' ? `<button type="button" data-accept="${o.id}"${lock()}>Accept</button>` : ''}
                ${!ops && o.status === 'STORE_ACCEPTED' ? `<button type="button" data-pick="${o.id}"${lock()}>Start picking</button>` : ''}
                ${o.status === 'PICKING' ? `<button type="button" data-pack="${o.id}"${lock()}>Mark packed</button>` : ''}
              </li>`).join('')}
          </ul>`}
      <div class="row" style="gap:.4rem;flex-wrap:wrap;margin-top:.6rem">
        <span class="badge ${stock.outCount ? 'status-error' : stock.lowCount ? 'status-warning' : 'status-success'}">${stock.outCount ? `${stock.outCount} out of stock` : stock.lowCount ? `${stock.lowCount} low stock` : 'stock healthy'}</span>
        ${ops && summary.readyToDispatch ? `<span class="badge status-warning">${summary.readyToDispatch} packed, not assigned</span>` : ''}
        ${unread ? `<span class="badge status-error">${unread} unread</span>` : ''}
      </div>
    </section>
    ${ops ? `
    <section class="card" aria-busy="${loading}">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Today</h2>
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
      <div class="row" style="gap:.4rem;flex-wrap:wrap">
        <button type="button" id="dash-accept" class="ghost"${summary.unaccepted === 0 || loading || loadFailed ? ' disabled' : ''}>Review ${summary.unaccepted} to accept</button>
        <button type="button" id="dash-accept-all"${summary.unaccepted === 0 || loading || loadFailed ? ' disabled' : ''} aria-label="Accept all ${summary.unaccepted} orders waiting for acceptance">Accept all ${summary.unaccepted}</button>
        <button type="button" id="auto-assign" class="ghost"${summary.readyToDispatch === 0 || loading || loadFailed ? ' disabled' : ''}>Auto-assign ${summary.readyToDispatch}</button>
        <span class="badge ${stock.outCount ? 'status-error' : stock.lowCount ? 'status-warning' : 'status-success'}">${stock.outCount ? `${stock.outCount} out of stock` : stock.lowCount ? `${stock.lowCount} low stock` : 'stock healthy'}</span>
        <span class="badge">${queue} in dispatch queue</span>
        <span class="badge">${freeRiders}/${riderLoads.length} riders idle</span>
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
    ] : []),
    { id: 'inventory', label: 'Stock' },
    { id: 'notifications', label: activeTab === 'notifications' || !unreadNotifs ? 'Notifications' : `Notifications (${unreadNotifs})` },
  ];
  if (!tabs.some((t) => t.id === activeTab)) activeTab = 'dashboard';

  root!.innerHTML = `
    <a class="skip-link" href="#partner-main">Skip to content</a>
    <main class="wrap" id="partner-main" tabindex="-1" aria-busy="${loading}">
      <h1>Faltu Grocery Store Partner</h1>
      ${myStores.length > 1 ? `<label class="field" style="margin-bottom:.25rem">Store
        <select id="storeSwitch" data-focus-key="storeSwitch">
          ${myStores.map((s) => `<option value="${escapeHtml(s.id)}"${s.id === storeId() ? ' selected' : ''}>${escapeHtml(s.name)}</option>`).join('')}
        </select>
      </label>` : ''}
      ${loadFailed ? '<p role="alert" class="badge status-error">Refresh failed. Reload before changing orders or stock.</p>' : ''}
      <p class="muted">${store?.name ? escapeHtml(store.name) : 'Store ops'}${store?.intakeMode && store.intakeMode !== 'OPEN' ? ` · ${escapeHtml(store.intakeMode.toLowerCase())}` : store?.isOpen === false ? ' · Closed' : store?.openNow === false ? ' · Closed for hours' : store?.openNow === true ? ' · Open' : ''}${me ? ` · ${escapeHtml(me.role)}` : ''}
        ${ops && storeId() ? `<button type="button" id="toggle-open"${lock()}>${store?.isOpen === false ? 'Reopen store' : 'Close store'}</button>
        <label class="field" style="display:inline-flex">Intake
          <select id="intakeMode"${lock()}>
            ${['OPEN', 'BUSY', 'PAUSED'].map((m) => `<option value="${m}"${store?.intakeMode === m ? ' selected' : ''}>${m === 'OPEN' ? 'Open' : m === 'BUSY' ? 'Busy' : 'Paused'}</option>`).join('')}
          </select>
        </label>` : ''}
        <span class="badge" id="live" role="status">${wsLive ? 'LIVE' : 'SYNCING'}</span>
        <button type="button" class="ghost" id="themeToggle">${document.documentElement.classList.contains('dark') ? 'Light mode' : 'Dark mode'}</button>
      </p>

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
            : `<label for="token">Partner JWT</label>
              <textarea id="token" data-focus-key="tokenField" rows="2">${escapeHtml(tokenDraft)}</textarea>
              <div class="row">
                <button type="button" id="save">Save & load</button>
                <button type="button" id="reload" class="ghost">Reload</button>
              </div>`
        }
      </section>

      <nav class="row" style="gap:.25rem;margin-bottom:.8rem;flex-wrap:wrap" aria-label="Sections">
        ${tabs.map((t) => `<button type="button" id="tab-${t.id}" class="ghost tab-btn${activeTab === t.id ? ' active' : ''}" data-tab="${t.id}" aria-current="${activeTab === t.id ? 'page' : 'false'}">${t.label}</button>`).join('')}
      </nav>

      ${activeTab === 'dashboard' ? renderDashboard() : ''}
      ${activeTab === 'orders' ? renderOrders() : ''}
      ${activeTab === 'dispatch' ? renderDispatch() : ''}
      ${activeTab === 'inventory' ? renderInventory() : ''}
      ${activeTab === 'store' ? renderStore() : ''}
      ${activeTab === 'supply' ? renderSupply() : ''}
      ${activeTab === 'statements' ? renderStatements() : ''}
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
  bindEvent(document.querySelector('#invScanBtn'), 'click', () => {
    const b = invScanBarcode.trim();
    if (!b) return;
    loading = true;
    void client().scanStoreBarcode(storeId(), b).then((p) => {
      invScanHit = { id: String(p.id), name: p.name };
      invScanCount = '';
      invScanResult = `${p.name} · ${p.location ?? 'shelf blank'}`;
    }).catch(() => {
      invScanHit = null;
      invScanResult = 'Unknown barcode — type it or scan again';
    }).finally(() => { loading = false; render(); });
  });
  bindEvent(document.querySelector('#scanCountQty'), 'input', () => {
    invScanCount = (document.querySelector('#scanCountQty') as HTMLInputElement).value.replace(/\D/g, '');
  });
  bindEvent(document.querySelector('#scanRestock10'), 'click', () => {
    if (!invScanHit) return;
    loading = true;
    void client().restockInventory(storeId(), invScanHit.id, 10).then(() => refresh()).then(() => setStatus(`Restocked +10 ${invScanHit?.name ?? ''}`)).catch((e) => setStatus(friendlyError(e))).finally(() => { loading = false; render(); });
  });
  bindEvent(document.querySelector('#scanCountPost'), 'click', () => {
    if (!invScanHit || invScanCount === '') return;
    const hit = invScanHit;
    const qty = Number(invScanCount);
    loading = true;
    void client().postInventoryCount(storeId(), [{ productId: hit.id, countedQty: qty }]).then(() => refresh()).then(() => { invScanCount = ''; setStatus(`Count posted · ${hit.name}`); }).catch((e) => setStatus(friendlyError(e))).finally(() => { loading = false; render(); });
  });
  bindEvent(document.querySelector('#storeSwitch'), 'change', () => {
    const sel = document.querySelector('#storeSwitch') as HTMLSelectElement;
    const val = sel?.value;
    if (!val || val === storeId()) return;
    loading = true;
    void client().switchStore(val).then((r) => {
      token = r.token;
      tokenDraft = r.token;
      try { localStorage.setItem('faltu_partner_token', token); } catch { /* private mode */ }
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
  bindEvent(document.querySelector('#statusFilter'), 'change', () => {
    statusFilter = (document.querySelector('#statusFilter') as HTMLSelectElement).value;
    applyFilters();
  });
  bindEvent(document.querySelector('#save'), 'click', () => {
    token = (document.querySelector('#token') as HTMLTextAreaElement).value.trim();
    tokenDraft = token;
    localStorage.setItem('faltu_partner_token', token);
    void refresh().then(() => setStatus('Loaded')).catch((e) => setStatus(friendlyError(e)));
  });
  bindEvent(document.querySelector('#reload'), 'click', () => {
    void refresh().then(() => setStatus('Reloaded')).catch((e) => setStatus(friendlyError(e)));
  });
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      activeTab = (btn as HTMLElement).dataset['tab']!;
      render();
    });
  });
  document.querySelectorAll('[data-accept]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['accept']!;
      loading = true;
      void client().transitionOrderStatus(id, 'STORE_ACCEPTED').then(() => refresh()).then(() => setStatus(`Accepted ${short(id)}`)).catch((e) => {
        setStatus(actionError(e));
        return undefined;
      }).finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-pick]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['pick']!;
      if (!window.confirm('Start picking this order?')) return;
      loading = true;
      void client().transitionOrderStatus(id, 'PICKING').then(() => refresh()).then(() => setStatus(`Picking ${short(id)}`)).catch((e) => setStatus(actionError(e))).finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-pack]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['pack']!;
      const order = orders.find((o) => String(o.id) === id);
      const shortStock = (order?.items ?? []).some((it) => (invFor(String(it.productId))?.available ?? 0) < it.quantity);
      if (!window.confirm(shortStock ? 'Some lines are short on stock. Mark packed anyway? No barcode in this catalog.' : 'Mark this order packed? No barcode — confirm lines yourself.')) return;
      loading = true;
      void client().transitionOrderStatus(id, 'PACKED').then(() => refresh()).then(() => setStatus(`Packed ${short(id)}`)).catch((e) => setStatus(actionError(e))).finally(() => { loading = false; render(); });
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
      const productId = (btn as HTMLElement).dataset['restock']!;
      const name = products.find((p) => p.id === productId)?.name ?? short(productId);
      if (!window.confirm(`Add 10 units of ${name}?`)) return;
      loading = true;
      void client().restockInventory(storeId(), productId, 10).then(() => refresh()).then(() => setStatus(`Restocked +10 ${short(productId)}`)).catch((e) => setStatus(friendlyError(e))).finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-restock50]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const productId = (btn as HTMLElement).dataset['restock50']!;
      const name = products.find((p) => p.id === productId)?.name ?? short(productId);
      if (!window.confirm(`Add 50 units of ${name}?`)) return;
      loading = true;
      void client().restockInventory(storeId(), productId, 50).then(() => refresh()).then(() => setStatus(`Restocked +50 ${short(productId)}`)).catch((e) => setStatus(friendlyError(e))).finally(() => { loading = false; render(); });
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
    const lines = [...countDraft.entries()]
      .filter(([, v]) => v !== '')
      .map(([productId, v]) => ({ productId, countedQty: Number(v) }));
    if (lines.length === 0) { setStatus('Type a counted qty first — blank lines stay unchanged'); return; }
    if (!window.confirm(`Post count for ${lines.length} line(s)? Uncounted lines stay as they are.`)) return;
    loading = true;
    void client().postInventoryCount(storeId(), lines)
      .then((r) => refresh().then(() => setStatus(`Count posted for ${r.counted} line(s)`)))
      .catch((e) => setStatus(friendlyError(e)))
      .finally(() => { loading = false; countDraft.clear(); countMode = false; render(); });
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
            void client().scanStoreBarcode(storeId(), hit)
              .then((p) => {
                invScanHit = { id: String(p.id), name: p.name };
                invScanCount = '';
                invScanResult = `${p.name} · ${p.location ?? 'shelf blank'}`;
              })
              .catch(() => {
                invScanHit = null;
                invScanResult = 'Unknown barcode — type it or scan again';
              })
              .finally(() => { loading = false; render(); });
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
    void refresh().then(() => setStatus('Filters cleared')).catch((e) => setStatus(friendlyError(e)));
  });
  bindEvent(document.querySelector('#dash-accept'), 'click', () => {
    activeTab = 'orders';
    statusFilter = 'PAYMENT_CONFIRMED';
    void refresh().then(() => setStatus('Showing orders waiting to be accepted')).catch((e) => setStatus(friendlyError(e)));
  });
  bindEvent(document.querySelector('#dash-accept-all'), 'click', () => {
    const ids = pendingAcceptance(orders).map((o) => String(o.id));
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
  const shown = sortOrdersForOps(orders).slice(0, 50);
  return `
    <section class="card" aria-busy="${loading}">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Orders (${orders.length})${buyerFilter ? ` · buyer <code>${short(buyerFilter)}</code>` : ''}${statusFilter ? ` · ${escapeHtml(statusLabel(statusFilter))}` : ''}</h2>
      <div class="row" style="gap:.35rem;align-items:end;flex-wrap:wrap">
        <label class="field">Status
          <select id="statusFilter" data-focus-key="statusFilter">
            ${statusChoices.map((s) => `<option value="${s}"${s === statusFilter ? ' selected' : ''}>${s ? statusLabel(s) : 'All'}</option>`).join('')}
          </select>
        </label>
        <label class="field">Buyer id
          <input id="buyerFilter" data-focus-key="buyerFilter" value="${escapeHtml(buyerFilter)}" placeholder="empty = all" style="min-width:14rem" />
        </label>
        ${(buyerFilter || statusFilter) ? '<button type="button" class="ghost" id="clearFilters">Clear</button>' : ''}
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
                ${showsOpsMutations(surfaceFor(me?.role)) && o.status === 'PAYMENT_CONFIRMED' ? `<button type="button" data-accept="${o.id}" aria-label="Accept order ${short(oid)}"${lock()}>Accept</button>` : ''}
                ${o.status === 'STORE_ACCEPTED' ? `<button type="button" data-pick="${o.id}" aria-label="Start picking ${short(oid)}"${lock()}>Start picking</button>` : ''}
                ${o.status === 'PICKING' ? `<button type="button" data-pack="${o.id}" aria-label="Mark packed ${short(oid)}"${lock()}>Mark packed</button>` : ''}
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
              ? '<tr><td colspan="6" class="muted">No orders match — clear filters</td></tr>'
              : '<tr><td colspan="6" class="muted">No store orders yet</td></tr>'}
        </tbody>
      </table>
      </div>
      ${orders.length > 50 ? `<p class="muted" style="margin:.5rem 0 0;font-size:.85rem">Showing 50 of ${orders.length} — filters narrow this</p>` : ''}
    </section>`;
}

function renderDispatch(): string {
  return `
    <section class="card" aria-busy="${loading}">
      <h2 style="margin:0 0 .5rem;font-size:1rem">Rider loads (${riderLoads.length})</h2>
      <table aria-label="Rider loads">
        <thead><tr><th scope="col">Rider</th><th scope="col">Active</th><th scope="col">km</th><th scope="col">Vehicle</th></tr></thead>
        <tbody>
          ${riderLoads.length ? riderLoads.map((r) => `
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
        <h2 style="margin:0;font-size:1rem">Dispatch queue (${dispatchQueue.length})</h2>
        <button type="button" id="auto-assign" class="ghost"${lock()}>Auto-assign</button>
      </div>
      <table aria-label="Dispatch queue">
        <thead><tr><th scope="col">Order</th><th scope="col">Status</th><th scope="col">Rider</th><th scope="col">Actions</th></tr></thead>
        <tbody>
          ${dispatchQueue.length ? dispatchQueue.map((q) => {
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
  return `
    <section class="card" aria-busy="${loading}">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Stock</h2>
      <p class="muted" style="margin:0 0 .5rem">Out, then low (≤${LOW_STOCK_QTY} on this screen, not a server rule). +10/+50 is a restock, not a count. Count mode posts an absolute shelf count for the lines you type; lines you leave blank are unchanged.</p>
      <div class="row" style="gap:.35rem;align-items:end;flex-wrap:wrap;margin-bottom:.5rem">
        <label class="field">Scan barcode
          <input id="invScanBarcode" data-focus-key="invScanBarcode" value="${escapeHtml(invScanBarcode)}" placeholder="GTIN" />
        </label>
        <button type="button" id="invScanBtn"${lock()}>Find</button>
        <button type="button" id="invCamBtn" class="ghost"${lock()}>Camera</button>
        ${invScanResult ? `<span class="badge">${escapeHtml(invScanResult)}</span>` : ''}
        ${invScanHit ? `<span class="badge">${invFor(String(invScanHit.id))?.available ?? 0} avail</span><button type="button" id="scanRestock10"${lock()}>+10</button><input id="scanCountQty" value="${escapeHtml(invScanCount)}" placeholder="count" inputmode="numeric" style="width:5rem" /><button type="button" id="scanCountPost"${lock()}>Post count</button>` : ''}
        <button type="button" id="countToggle" class="${countMode ? '' : 'ghost'}"${lock()}>${countMode ? 'Count mode: on' : 'Count mode'}</button>
        ${countMode ? `<button type="button" id="countPost"${lock()}>Post count (${[...countDraft.values()].filter((v) => v !== '').length} lines)</button>` : ''}
      </div>
      <table aria-label="Store inventory">
        <thead><tr><th scope="col">Product</th><th scope="col">Avail</th><th scope="col">Reserved</th><th scope="col">Actions</th></tr></thead>
        <tbody>
          ${products.length ? [...products].sort((a, b) => stockRank(invFor(String(a.id))?.available ?? 0, LOW_STOCK_QTY) - stockRank(invFor(String(b.id))?.available ?? 0, LOW_STOCK_QTY)).map((p) => {
            const inv = invFor(String(p.id));
            const avail = inv?.available ?? 0;
            return `
            <tr>
              <td>${escapeHtml(p.name)}<br/><span class="muted">${escapeHtml([p.brand, p.packSize, p.pricePaisa != null ? paisa(p.pricePaisa) : '', p.location, p.barcode ? `scan:${p.barcode}` : ''].filter(Boolean).join(' · ') || 'No pack or price on file')}</span></td>
              <td><span class="badge${avail <= 0 ? ' status-error' : avail <= LOW_STOCK_QTY ? ' status-warning' : ''}">${avail}${avail <= 0 ? ' out' : avail <= LOW_STOCK_QTY ? ' low' : ''}</span></td>
              <td>${inv?.reserved ?? 0}</td>
              <td>${
                countMode
                  ? `<input type="number" min="0" step="1" inputmode="numeric" data-count="${p.id}" data-focus-key="count-${p.id}" value="${escapeHtml(countDraft.get(String(p.id)) ?? '')}" placeholder="counted" aria-label="Counted quantity for ${escapeHtml(p.name)}"${lock()}/>`
                  : `<button type="button" data-restock="${p.id}" aria-label="+10, restock 10 units of ${escapeHtml(p.name)}"${lock()}>+10</button>
                <button type="button" class="ghost" data-restock50="${p.id}" aria-label="+50, restock 50 units of ${escapeHtml(p.name)}"${lock()}>+50</button>`
              }</td>
            </tr>`;
          }).join('') : loading ? skeletonRows(4, 4) : '<tr><td colspan="4" class="muted">No products</td></tr>'}
        </tbody>
      </table>
    </section>`;
}

function renderStore(): string {
  const summary = summarizeOrders(orders);
  const stock = stockAlerts(products, inventory, LOW_STOCK_QTY);
  return `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Store summary</h2>
      ${
        me?.storeId
          ? `<dl class="row" style="gap:1.4rem;flex-wrap:wrap;margin:0 0 .6rem">
              <div><dt class="muted" style="font-size:.75rem">Store</dt><dd style="margin:.1rem 0 0">${store?.name ? escapeHtml(store.name) : `<code title="${escapeHtml(String(me.storeId))}">${short(String(me.storeId))}</code>`}${store?.openNow === true ? ' · Open' : store?.openNow === false ? ' · Closed' : ''}</dd></div>
              <div><dt class="muted" style="font-size:.75rem">Role</dt><dd style="margin:.1rem 0 0"><span class="badge">${escapeHtml(me.role)}</span></dd></div>
              <div><dt class="muted" style="font-size:.75rem">Catalog</dt><dd style="margin:.1rem 0 0">${products.length} product(s)</dd></div>
              <div><dt class="muted" style="font-size:.75rem">Inventory</dt><dd style="margin:.1rem 0 0">${inventory.length} tracked${stock.outCount ? ` · <span class="badge status-error">${stock.outCount} out</span>` : stock.lowCount ? ` · <span class="badge status-warning">${stock.lowCount} low</span>` : ' · <span class="badge status-success">healthy</span>'}</dd></div>
              <div><dt class="muted" style="font-size:.75rem">Orders</dt><dd style="margin:.1rem 0 0">${summary.total} total · ${summary.unaccepted} to accept</dd></div>
              <div><dt class="muted" style="font-size:.75rem">Dispatch</dt><dd style="margin:.1rem 0 0">${dispatchQueue.length} queued · ${riderLoads.length} riders</dd></div>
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
        <h2 style="margin:0 0 .6rem;font-size:1rem">Supply orders</h2>
        <p class="muted">Supply-chain endpoints are not mounted on this backend version. This tab is read-only placeholder — no data was lost.</p>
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
        <h2 style="margin:0 0 .6rem;font-size:1rem">Statements</h2>
        <p class="muted">Settlement statements are not mounted on this backend version. Use the payout-settlement admin surface for live cycles.</p>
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

function renderNotifications(): string {
  const unread = notifications.filter((n) => !n.read);
  return `
    <section class="card" aria-busy="${loading}">
      <div class="row" style="justify-content:space-between;align-items:center;margin:0 0 .6rem">
        <h2 style="margin:0;font-size:1rem">Notifications (${notifications.length}${unread.length ? ` · ${unread.length} unread` : ''})</h2>
        ${unread.length ? `<button type="button" id="markall"${lock()}>Mark all read</button>` : ''}
      </div>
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
          }).join('') : '<tr><td colspan="4" class="muted">No notifications yet</td></tr>'}
        </tbody>
      </table>
    </section>`;
}

render();
if (token) void refresh().catch((e) => setStatus(friendlyError(e)));
const WS_URL = (import.meta.env.VITE_WS_URL as string | undefined) ?? 'ws://localhost:3001';
connectOpsSocket({
  url: WS_URL,
  getToken: () => token || null,
  onEvent: () => {
    // Quiet refresh: never flip loading on background pushes — buttons stay
    // enabled and focus is preserved by render().
    if (token) void refresh({ quiet: true }).catch(() => undefined);
  },
  onStatus: (state) => {
    wsLive = state === 'open';
    const badge = document.querySelector('#live');
    if (badge) badge.textContent = wsLive ? 'LIVE' : 'SYNCING';
  },
});
setInterval(() => {
  if (token) void refresh({ quiet: true }).catch(() => undefined);
}, 120_000);
