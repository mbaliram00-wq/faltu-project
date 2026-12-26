/**
 * Store manager UI — Stage 1.
 * JWT: pnpm mint-token manager
 */
import {
  createApiClient,
  type AuthUser,
  type InventoryLevel,
  type Order,
  type StoreProduct,
  type DispatchQueueItem,
  type RiderLoad,
  type FeatureFlag,
  type PromoCode,
  type CityConfig,
} from '@faltu/api-client';
import { darkModeDefault, escapeHtml, short, bindEvent, connStatus } from '@faltu/utils/ui';
import { createIdempotencyKeyStore, runIdempotentMutation } from '@faltu/utils/idempotency';
import { clearLegacyAuthStorage, restoreBrowserSession } from '@faltu/utils/login-otp';
import { connectOpsSocket } from '@faltu/utils/ws';
import { deriveFacilityHealth, LOW_STOCK_QTY, type Severity } from './lib/facility-health';
import '@faltu/web-tokens/tokens.css';
import '@faltu/web-tokens/components.css';
import './style.css';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';
const root = document.querySelector('#app');
if (!root) throw new Error('#app missing');

type Tab = 'overview' | 'orders' | 'dispatch' | 'stock' | 'config';

const TABS: { key: Tab; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'orders', label: 'Orders' },
  { key: 'dispatch', label: 'Dispatch' },
  { key: 'stock', label: 'Stock' },
  { key: 'config', label: 'Config' },
];

/** Backend-cancellable order states (mirrors order state machine / buyer-app order-actions). */
const CANCELLABLE = new Set([
  'CREATED',
  'PENDING_PAYMENT',
  'PAYMENT_CONFIRMED',
  'STORE_ACCEPTED',
  'PICKING',
  'PACKED',
]);
/** Data older than this is flagged stale in the header. */
const STALE_MS = 90_000;

let token = '';
clearLegacyAuthStorage();
let me: AuthUser | null = null;
let orders: Order[] = [];
let products: StoreProduct[] = [];
let inventory: InventoryLevel[] = [];
let restockAttempts = createIdempotencyKeyStore();
let restockBusy = false;
let refreshVersion = 0;
let stockReady = false;
let dispatchQueue: DispatchQueueItem[] = [];
let riderLoads: RiderLoad[] = [];
let flags: FeatureFlag[] = [];
let promos: PromoCode[] = [];
let cities: CityConfig[] = [];
let statusFilter = '';
let statusMsg = '';
let activeTab: Tab = 'overview';
let loading = false;
/** Timestamp of the last successful authoritative refresh (for the stale indicator). */
let loadedAt = 0;
let modalHtml = '';

let confirmResolve: ((value: boolean) => void) | null = null;

/** Explicit confirmation for facility-critical mutations. */
function confirmModal(title: string, message: string, confirmLabel = 'Confirm'): Promise<boolean> {
  return new Promise((resolve) => {
    confirmResolve = resolve;
    modalHtml = `
      <div class="modal-overlay" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
        <div class="card" style="max-width:24rem;width:90%">
          <h3 style="margin:0 0 .4rem">${escapeHtml(title)}</h3>
          <p class="muted" style="margin:0 0 .8rem">${escapeHtml(message)}</p>
          <div class="row" style="justify-content:flex-end;gap:.5rem">
            <button type="button" class="ghost" id="confirm-no">Cancel</button>
            <button type="button" class="danger" id="confirm-yes">${escapeHtml(confirmLabel)}</button>
          </div>
        </div>
      </div>`;
    render();
    bindEvent(document.querySelector('#confirm-no'), 'click', () => {
      modalHtml = '';
      confirmResolve?.(false);
      render();
    });
    bindEvent(document.querySelector('#confirm-yes'), 'click', () => {
      modalHtml = '';
      confirmResolve?.(true);
      render();
    });
  });
}

function dis() { return loading ? ' disabled' : ''; }

function client() {
  return createApiClient({ baseUrl: API_BASE, getToken: () => null });
}



/** Store scope comes from the JWT only — never a client fallback. */
function storeId(): string {
  return (me?.storeId as string | undefined) || '';
}

function setStatus(msg: string) {
  statusMsg = msg;
  render();
}





function invFor(productId: string) {
  return inventory.find((i) => i.productId === productId);
}

async function restock(productId: string, sid: string, operator: string) {
  const attempts = restockAttempts;
  const current = () => attempts === restockAttempts && operator === me?.sub && sid === storeId();
  if (!stockReady || restockBusy || !operator || !sid || !productId || !current()) return;

  const scope = JSON.stringify(['restock', operator, sid, productId, 10]);
  restockBusy = true;
  setStatus('Submitting restock…');
  try {
    const result = await runIdempotentMutation(attempts, scope, async (idempotencyKey) => {
      const level = await client().restockInventory(sid, productId, 10, { idempotencyKey });
      if (level?.storeId !== sid || level.productId !== productId || !Number.isInteger(level.available)) {
        throw new Error('Missing or mismatched stock confirmation');
      }
      return level;
    });
    if (!result || !current()) return;
    const refreshed = await refresh().then(() => stockReady, () => false);
    if (current()) statusMsg = `Restocked ${short(productId)} +10${refreshed ? '' : '. Refresh inventory to see the new level.'}`;
  } catch {
    if (current()) statusMsg = 'Restock unconfirmed. Retry the same product and quantity in this tab.';
  } finally {
    if (attempts === restockAttempts) {
      restockBusy = false;
      render();
    }
  }
}

function switchTab(tab: Tab) {
  activeTab = tab;
  statusMsg = '';
  render();
}

async function refresh() {
  const version = ++refreshVersion;
  // Keep the old view readable, but never submit from it while checking the operator and stock.
  stockReady = false;
  document.querySelectorAll<HTMLButtonElement>('[data-restock]').forEach((button) => {
    button.disabled = true;
  });
  try {
    await loadSnapshot(version);
  } catch (error) {
    if (version !== refreshVersion) return;
    if (activeTab === 'stock') render();
    throw error;
  }
}

async function loadSnapshot(version: number) {
  const api = client();
  const operator = await api.me();
  if (version !== refreshVersion) return;
  const changedScope = me?.sub !== operator.sub || me?.storeId !== operator.storeId;
  if (me?.sub !== operator.sub) {
    restockAttempts = createIdempotencyKeyStore();
    restockBusy = false;
  }
  me = operator;
  const sid = storeId();
  if (!sid || changedScope) {
    // A failed read for a different store must never leave the old stock buttons active.
    orders = [];
    products = [];
    inventory = [];
    dispatchQueue = [];
    riderLoads = [];
    flags = [];
    promos = [];
    cities = [];
    loadedAt = 0;
    statusMsg = sid ? '' : 'Token has no storeId — mint a store-scoped manager token';
    render();
    if (!sid) return;
  }

  // Reload, socket events and polling may overlap. Commit one matching snapshot.
  const nextOrders = await api.listOrders(statusFilter ? { status: statusFilter } : undefined);
  if (version !== refreshVersion) return;
  const nextProducts = await api.listStoreProducts(sid);
  if (version !== refreshVersion) return;
  const nextInventory = await api.listStoreInventory(sid);
  if (version !== refreshVersion) return;
  orders = nextOrders;
  products = nextProducts;
  inventory = nextInventory;
  stockReady = true;
  const nextQueue = await api.listDispatchQueue().catch(() => []);
  if (version !== refreshVersion) return;
  dispatchQueue = nextQueue;
  const nextLoads = await api.listDispatchLoads().catch(() => []);
  if (version !== refreshVersion) return;
  riderLoads = nextLoads;
  if (activeTab === 'config') {
    const config = await Promise.all([api.listFlags(), api.listPromos({ includeDisabled: true }), api.listCities()])
      .catch(() => null);
    if (version !== refreshVersion) return;
    [flags, promos, cities] = config ?? [[], [], []];
  }
  loadedAt = Date.now();
  render();
}



function renderTabBar(): string {
  return `<div class="row" style="margin:0 0 .8rem;gap:.4rem;flex-wrap:wrap">
    ${TABS.map((t) =>
      `<button type="button" class="${t.key === activeTab ? '' : 'ghost'}" data-tab="${t.key}">${t.label}</button>`
    ).join('')}
  </div>`;
}

function renderOrders(): string {
  return `
    <section class="card">
      <label>Order status filter</label>
      <div class="row">
        <input id="statusFilter" value="${escapeHtml(statusFilter)}" placeholder="PAYMENT_CONFIRMED" style="flex:1" />
        <button type="button" id="apply" class="ghost">Apply</button>
      </div>
    </section>
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Orders (${orders.length})</h2>
      <table>
        <thead><tr><th>Id</th><th>Items</th><th>Status</th><th>Total</th><th></th></tr></thead>
        <tbody>
          ${
            orders.length
              ? orders
                  .map((o) => {
                    const st = String(o.status);
                    const returnBtn =
                      st === 'FAILED_DELIVERY'
                        ? `<button type="button" data-return="${o.id}"${dis()}>Returned</button>`
                        : '';
                    // Cancel is only offered for backend-cancellable states.
                    const cancelBtn = CANCELLABLE.has(st)
                      ? `<button type="button" class="danger" data-cancel="${o.id}"${dis()}>Cancel</button>`
                      : '';
                    const items = (o.items ?? [])
                      .map((i) => {
                        const p = products.find((x) => x.id === i.productId);
                        const name = p?.name ?? short(i.productId);
                        const marker = i.substituteOfProductId ? ' ⇄' : '';
                        return `${i.quantity}× ${escapeHtml(name)}${marker}`;
                      })
                      .join(', ');
                    return `
              <tr>
                <td><code>${short(String(o.id))}</code></td>
                <td class="muted">${items || '—'}</td>
                <td><span class="badge">${escapeHtml(st)}</span></td>
                <td>${o.totalPaisa ?? '—'}</td>
                <td class="row">
                  ${returnBtn}
                  ${cancelBtn}
                  <button type="button" class="ghost" data-events="${o.id}"${dis()}>Events</button>
                </td>
              </tr>`;
                  })
                  .join('')
              : '<tr><td colspan="5" class="muted">No orders</td></tr>'
          }
        </tbody>
      </table>
    </section>`;
}

function renderDispatch(): string {
  return `
    <section class="card">
      <h2 style="margin:0 0 .5rem;font-size:1rem">Rider loads (${riderLoads.length})</h2>
      <table>
        <thead><tr><th>Rider</th><th>Active</th><th>km</th><th>Vehicle</th></tr></thead>
        <tbody>
          ${
            riderLoads.length
              ? riderLoads
                  .map(
                    (r) => `
              <tr>
                <td><code>${short(r.riderId)}</code></td>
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
    <section class="card">
      <div class="row" style="justify-content:space-between;align-items:center;margin:0 0 .6rem">
        <h2 style="margin:0;font-size:1rem">Dispatch queue (${dispatchQueue.length})</h2>
        <button type="button" id="auto-assign" class="ghost"${dis()}>Auto-assign</button>
      </div>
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
                <td><code>${short(String(q.id))}</code></td>
                <td><span class="badge">${escapeHtml(String(q.status))}</span></td>
                <td class="muted">${escapeHtml(rider)}</td>
                <td>
                  ${
                    String(q.status) === 'PACKED'
                      ? `<button type="button" data-dispatch="${q.id}"${dis()}>Dispatch</button>`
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
    </section>`;
}

function renderStock(): string {
  return `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Stock</h2>
      ${stockReady ? '' : '<p role="status">Stock may be out of date. Reload before adding units.</p>'}
      <table>
        <thead><tr><th>Product</th><th>Avail</th><th>Rsvd</th><th></th></tr></thead>
        <tbody>
          ${
            products.length
              ? products
                  .map((p) => {
                    const inv = invFor(String(p.id));
                    return `<tr>
                <td>${escapeHtml(p.name)}${(inv?.available ?? 0) <= LOW_STOCK_QTY ? ' <span class="badge">low</span>' : ''}</td>
                <td>${inv?.available ?? 0}</td>
                <td>${inv?.reserved ?? 0}</td>
                <td><button type="button" data-restock="${escapeHtml(String(p.id))}"${!stockReady || restockBusy ? ' disabled' : dis()}>+10</button></td>
              </tr>`;
                  })
                  .join('')
              : '<tr><td colspan="4" class="muted">No products</td></tr>'
          }
        </tbody>
      </table>
    </section>`;
}

function renderConfig(): string {
  return `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Feature flags (${flags.length})</h2>
      <table>
        <thead><tr><th>Key</th><th>Description</th><th>Enabled</th><th>Kill switch</th></tr></thead>
        <tbody>
          ${
            flags.length
              ? flags.map((f) => `<tr>
                  <td><code>${escapeHtml(f.key)}</code></td>
                  <td class="muted">${escapeHtml(f.description)}</td>
                  <td>${f.enabled ? '<span class="badge">on</span>' : '<span class="badge">off</span>'}</td>
                  <td>${f.killSwitch ? '<span class="badge danger">KILLED</span>' : '—'}</td>
                </tr>`).join('')
              : '<tr><td colspan="4" class="muted">No flags</td></tr>'
          }
        </tbody>
      </table>
    </section>
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Promos (${promos.length})</h2>
      <table>
        <thead><tr><th>Code</th><th>Kind</th><th>Discount</th><th>Min subtotal</th><th>Enabled</th></tr></thead>
        <tbody>
          ${
            promos.length
              ? promos.map((p) => `<tr>
                  <td><code>${escapeHtml(p.code)}</code></td>
                  <td class="muted">${escapeHtml(p.kind)}</td>
                  <td>${p.discountPaisa > 0 ? `${p.discountPaisa}p` : (p.discountPercent ?? 0) > 0 ? `${p.discountPercent}%` : '—'}</td>
                  <td>${p.minSubtotalPaisa}</td>
                  <td>${p.enabled ? '<span class="badge">on</span>' : '<span class="badge">off</span>'}</td>
                </tr>`).join('')
              : '<tr><td colspan="5" class="muted">No promos</td></tr>'
          }
        </tbody>
      </table>
    </section>
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Cities (${cities.length})</h2>
      <table>
        <thead><tr><th>Slug</th><th>Name</th><th>Fee</th><th>Free above</th><th>SLA</th><th>Hours</th></tr></thead>
        <tbody>
          ${
            cities.length
              ? cities.map((c) => `<tr>
                  <td><code>${escapeHtml(c.slug)}</code></td>
                  <td class="muted">${escapeHtml(c.name)}</td>
                  <td>${c.deliveryFeePaisa}p</td>
                  <td>${c.freeDeliveryAbovePaisa}p</td>
                  <td>${c.slaMinutes}m</td>
                  <td class="muted">${escapeHtml(c.openLocal)}–${escapeHtml(c.closeLocal)}</td>
                </tr>`).join('')
              : '<tr><td colspan="6" class="muted">No cities</td></tr>'
          }
        </tbody>
      </table>
    </section>`;
}

function kpi(label: string, value: number, tone?: 'warn' | 'crit'): string {
  const color = tone === 'crit' ? 'var(--color-status-error)' : tone === 'warn' ? 'var(--color-status-warning)' : 'inherit';
  return `<div class="kpi">
    <span class="kpi-label">${escapeHtml(label)}</span>
    <span class="kpi-value" style="color:${color}">${value}</span>
  </div>`;
}

/** Presentation only — all rules live in `lib/facility-health.ts` (unit-tested). */
function renderOverview(): string {
  const health = deriveFacilityHealth({
    orders,
    products,
    inventory,
    dispatchQueue,
    riderLoads,
  });
  const { counts, attention, activeCount, oldestActiveMinutes, allClear } = health;

  const badgeCls = (s: Severity) =>
    s === 'CRITICAL' ? 'badge badge-error' : s === 'HIGH' ? 'badge badge-warning' : 'badge';

  return `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Now</h2>
      ${
        attention.length
          ? `<ul class="attention">
              ${attention
                .map(
                  (a) =>
                    `<li><span class="${badgeCls(a.severity)}">${a.severity}</span> <span>${escapeHtml(a.text)}</span></li>`,
                )
                .join('')}
            </ul>`
          : allClear
            ? '<p class="muted">Facility is operating normally — no active work, no alerts.</p>'
            : '<p class="muted">No action required right now.</p>'
      }
    </section>
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Workload</h2>
      <div class="kpi-grid">
        ${kpi('Awaiting accept', counts.awaitingAccept, counts.awaitingAccept > 0 ? 'warn' : undefined)}
        ${kpi('Preparing', counts.preparing)}
        ${kpi('Picking', counts.picking)}
        ${kpi('Ready', counts.ready)}
        ${kpi('In transit', counts.inTransit)}
        ${kpi('Riders active', counts.ridersActive)}
        ${kpi('Low stock', counts.lowStock, counts.lowStock > 0 ? 'warn' : undefined)}
        ${kpi('Out of stock', counts.outOfStock, counts.outOfStock > 0 ? 'crit' : undefined)}
      </div>
      <p class="muted" style="margin:.6rem 0 0;font-size:.8rem">
        ${activeCount} active order(s)${oldestActiveMinutes != null ? ` · oldest ${oldestActiveMinutes}m` : ''}
      </p>
    </section>`;
}

function renderTabContent(): string {
  switch (activeTab) {
    case 'overview': return renderOverview();
    case 'orders': return renderOrders();
    case 'dispatch': return renderDispatch();
    case 'stock': return renderStock();
    case 'config': return renderConfig();
  }
}

function render() {
  root!.innerHTML = `
    <main class="wrap">
      <h1>Faltu Manager</h1>
      <p class="muted">Store control · ${escapeHtml(API_BASE)} · <code>pnpm mint-token manager</code></p>
      <p id="connStatus" role="status" aria-live="polite" class="muted"></p>

      <section class="card">
        <label>Manager JWT</label>
        <textarea id="token" rows="2">${escapeHtml(token)}</textarea>
        <div class="row">
          <button type="button" id="save">Save & load</button>
          <button type="button" id="reload" class="ghost">Reload</button>
        </div>
        ${
          me
            ? `<p class="muted">role <span class="badge">${escapeHtml(me.role)}</span>
               store <code>${escapeHtml(storeId())}</code></p>`
            : ''
        }
      </section>

      ${renderTabBar()}
      ${renderTabContent()}

      <p class="status" role="status">${escapeHtml(statusMsg)}</p>
    </main>
    ${modalHtml}
  `;

  bindEvent(document.querySelector('#save'), 'click', () => {
    token = (document.querySelector('#token') as HTMLTextAreaElement).value.trim();
    loading = true;
    void refresh()
      .then(() => setStatus('Loaded'))
      .catch((e) => setStatus(String(e)))
      .finally(() => { loading = false; render(); });
  });
  bindEvent(document.querySelector('#reload'), 'click', () => {
    loading = true;
    void refresh()
      .then(() => setStatus('Reloaded'))
      .catch((e) => setStatus(String(e)))
      .finally(() => { loading = false; render(); });
  });
  bindEvent(document.querySelector('#apply'), 'click', () => {
    statusFilter = (document.querySelector('#statusFilter') as HTMLInputElement).value.trim();
    void refresh().catch((e) => setStatus(String(e)));
  });
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      switchTab((btn as HTMLElement).dataset['tab'] as Tab);
    });
  });
  document.querySelectorAll('[data-cancel]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      void (async () => {
        const id = (btn as HTMLElement).dataset['cancel']!;
        const ok = await confirmModal('Cancel order?', `Order ${short(id)} will be cancelled and its stock released.`, 'Cancel order');
        if (!ok) return;
        loading = true; render();
        await client().transitionOrderStatus(id, 'CANCELLED').then(() => refresh())
          .then(() => setStatus(`Cancelled ${short(id)}`))
          .catch((e) => setStatus(String(e)))
          .finally(() => { loading = false; render(); });
      })();
    });
  });
  document.querySelectorAll('[data-return]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      void (async () => {
        const id = (btn as HTMLElement).dataset['return']!;
        const ok = await confirmModal('Mark returned?', `Order ${short(id)} will be marked RETURNED and stock released.`, 'Mark returned');
        if (!ok) return;
        loading = true; render();
        await client().transitionOrderStatus(id, 'RETURNED').then(() => refresh())
          .then(() => setStatus(`Returned ${short(id)} (stock released)`))
          .catch((e) => setStatus(String(e)))
          .finally(() => { loading = false; render(); });
      })();
    });
  });
  document.querySelectorAll('[data-events]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['events']!;
      loading = true;
      void client().getOrderEvents(id)
        .then((ev) => setStatus(ev.map((e) => `${e.fromStatus}→${e.toStatus}`).join(' · ')))
        .catch((e) => setStatus(String(e)))
        .finally(() => { loading = false; });
    });
  });
  const stockStore = storeId();
  const stockOperator = me?.sub;
  document.querySelectorAll<HTMLButtonElement>('[data-restock]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      if (btn.isConnected && stockOperator) void restock(btn.dataset.restock ?? '', stockStore, stockOperator);
    });
  });
  bindEvent(document.querySelector('#auto-assign'), 'click', () => {
    loading = true;
    void client().autoAssignDispatch().then((r) => refresh().then(() => r))
      .then((r) => setStatus(`Auto-assigned ${r.count} order(s)`))
      .catch((e) => setStatus(String(e)))
      .finally(() => { loading = false; });
  });
  document.querySelectorAll('[data-dispatch]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['dispatch']!;
      loading = true;
      void client().assignDispatch(id).then((a) => refresh().then(() => a))
        .then((a) => setStatus(`Dispatched ${short(id)} · rider ${short(String(a.riderId ?? '—'))}`))
        .catch((e) => setStatus(String(e)))
        .finally(() => { loading = false; });
    });
  });
  updateConnStatus();
}

/**
 * Header freshness signal. Updates in place (no full re-render) so a background
 * refresh interval never yanks the operator's scroll or focus.
 */
function updateConnStatus() {
  const el = document.querySelector('#connStatus');
  if (!el) return;
  const s = connStatus({ loadedAt: loadedAt || null, staleMs: STALE_MS, offlineLabel: 'Offline — showing last loaded data' });
  el.textContent = s.text;
  el.className = s.className;
}

// Dark mode default (ops app); stored 'light' override wins.
document.documentElement.classList.toggle(
  'dark',
  darkModeDefault({ load: () => { try { return localStorage.getItem('faltu_manager_theme'); } catch { return null; } } }) === 'dark',
);

const WS_URL = (import.meta.env.VITE_WS_URL as string | undefined) ?? 'ws://localhost:3001';
void restoreBrowserSession(API_BASE).then((restored) => {
  token = restored ?? '';
  render();
  if (token) void refresh().catch((e) => setStatus(String(e)));
connectOpsSocket({
  url: WS_URL,
  getToken: () => token || null,
  onEvent: () => {
    if (token) void refresh().catch(() => undefined);
  },
});
});
setInterval(() => {
  if (token) void refresh().catch(() => undefined);
}, 120_000);
// Freshness ticker — text-only, no full re-render.
setInterval(updateConnStatus, 5_000);
window.addEventListener('online', updateConnStatus);
window.addEventListener('offline', updateConnStatus);
