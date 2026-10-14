/**
 * Kitchen prep UI — Stage 1.
 * JWT: pnpm mint-token kitchen
 * Tabs: Board · Inventory · Notifications
 * Features: dark mode, WS push, prep timers, audio alerts, order detail expand, auto-poll.
 */
import {
  createApiClient,
  type AuthUser,
  type InventoryLevel,
  type Notification,
  type Order,
  type StoreProduct,
} from '@faltu/api-client';
import '../../../packages/modules/web-tokens/tokens.css';
import '../../../packages/modules/web-tokens/components.css';
import './style.css';
import { darkModeDefault, escapeHtml, short, bindEvent, paisa } from '@faltu/utils/ui';
import { statusLabel } from '@faltu/utils/ops';
import { relativeTime } from '@faltu/utils/time';
import { connectOpsSocket } from '@faltu/utils/ws';
import {
  normalizeCustomizations,
  formatCustomization,
  customizationCount,
  sortForKitchen,
  prepStartFor,
  elapsedSeconds,
  formatElapsed,
  classifyDelay,
  delayLabel,
} from '@faltu/utils/kds';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';
const WS_URL = (import.meta.env.VITE_WS_URL as string | undefined) ?? 'ws://localhost:3001';
const root = document.querySelector('#app');
if (!root) throw new Error('#app missing');

let token = (() => { try { return localStorage.getItem('faltu_kitchen_token') ?? ''; } catch { return ''; } })();
let me: AuthUser | null = null;
let orders: Order[] = [];
let filterPaidOnly = true;
let products: StoreProduct[] = [];
let inventory: InventoryLevel[] = [];
let notifications: Notification[] = [];
let tokenDraft = token;
let invQuery = '';
let unreadOnly = false;
let activeTab = 'board';
let loading = false;
let expandedOrder: string | null = null;
let audioCtx: AudioContext | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let wsLive = false;
let ordersById = new Map<string, Order>();

const DECLINE_STATES = new Set([
  'CREATED', 'PENDING_PAYMENT', 'PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKED',
]);

function client() {
  return createApiClient({
    baseUrl: API_BASE,
    getToken: () => token || null,
    onUnauthorized: sessionExpired,
  });
}

/** 401 on a bearer request: wipe the stored session back to the login card. */
function sessionExpired(): void {
  token = '';
  tokenDraft = '';
  me = null;
  orders = [];
  products = [];
  inventory = [];
  notifications = [];
  ordersById = new Map();
  expandedOrder = null;
  loading = false;
  try { localStorage.removeItem('faltu_kitchen_token'); } catch { /* private mode */ }
  render();
  setStatus('Session expired — sign in again');
}

/** Keep keyboard focus + caret across innerHTML re-renders (poll/WS/actions). */
function captureFocus(): { id: string | null; key: string | null; start: number | null; end: number | null } | null {
  const el = document.activeElement as (HTMLElement & { selectionStart?: number | null; selectionEnd?: number | null }) | null;
  if (!el) return null;
  const id = el.id || null;
  const key = el.getAttribute('data-focus-key');
  if (!id && !key) return null;
  return {
    id,
    key,
    start: typeof el.selectionStart === 'number' ? el.selectionStart : null,
    end: typeof el.selectionEnd === 'number' ? el.selectionEnd : null,
  };
}

function restoreFocus(f: ReturnType<typeof captureFocus>): void {
  if (!f) return;
  const found: Element | null =
    (f.id ? document.getElementById(f.id) : null) ??
    (f.key ? document.querySelector(`[data-focus-key="${f.key}"]`) : null);
  const el = found as (HTMLInputElement & { setSelectionRange?: (a: number, b: number) => void }) | null;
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

/** Tick server-anchored timers in place — never re-render the board every second. */
function tickTimers(): void {
  const now = Date.now();
  document.querySelectorAll<HTMLElement>('[data-timer-wait]').forEach((el) => {
    const o = ordersById.get(el.dataset['timerWait'] ?? '');
    if (o) el.textContent = `waiting ${formatElapsed(elapsedSeconds(o.createdAt, now))}`;
  });
  document.querySelectorAll<HTMLElement>('[data-timer-prep]').forEach((el) => {
    const o = ordersById.get(el.dataset['timerPrep'] ?? '');
    if (!o) return;
    const sec = elapsedSeconds(prepStartFor(o), now);
    const band = classifyDelay(sec == null ? 0 : Math.floor(sec / 60));
    const label = delayLabel(band);
    el.textContent = `${label ? `${label} ` : ''}${formatElapsed(sec) || '—'}`;
    el.classList.toggle('status-warning', band !== 'NORMAL');
  });
  const oldest = document.querySelector<HTMLElement>('[data-timer-oldest]');
  if (oldest) {
    let maxWait = 0;
    for (const o of orders) {
      if (String(o.status) !== 'PAYMENT_CONFIRMED') continue;
      const s = elapsedSeconds(o.createdAt, now) ?? 0;
      if (s > maxWait) maxWait = s;
    }
    oldest.textContent = maxWait ? `oldest wait ${formatElapsed(maxWait)}` : '';
  }
}



/** Auto-dismissing toast; #status lives outside the re-rendered subtree so
 *  screen readers announce each message exactly once. */
function setStatus(msg: string) {
  const el = document.getElementById('status');
  if (el) {
    el.textContent = msg;
    el.classList.toggle('toast', !!msg);
  }
  if (toastTimer) clearTimeout(toastTimer);
  if (msg) {
    toastTimer = setTimeout(() => {
      toastTimer = null;
      setStatus('');
    }, 4500);
  }
}

function storeId(): string {
  return (me?.storeId as string | undefined) || '';
}

function invFor(productId: string): InventoryLevel | undefined {
  return inventory.find((i) => i.productId === productId);
}

interface BoardKpis { neu: number; prep: number; ready: number; oldestWaitSec: number }

/** Board summary for the KPI strip — display only, derived from loaded orders. */
function boardKpis(): BoardKpis {
  const now = Date.now();
  let neu = 0;
  let prep = 0;
  let ready = 0;
  let oldestWaitSec = 0;
  for (const o of orders) {
    const st = String(o.status);
    if (st === 'PAYMENT_CONFIRMED') {
      neu++;
      const s = elapsedSeconds(o.createdAt, now) ?? 0;
      if (s > oldestWaitSec) oldestWaitSec = s;
    } else if (st === 'STORE_ACCEPTED' || st === 'PICKING') {
      prep++;
    } else if (st === 'PACKED') {
      ready++;
    }
  }
  return { neu, prep, ready, oldestWaitSec };
}

function skeletonRows(n: number): string {
  return Array.from({ length: n }, () => `
    <tr class="skeleton-row" aria-hidden="true">
      <td><span class="skeleton" style="width:4.5rem"></span></td>
      <td><span class="skeleton" style="width:7rem"></span></td>
      <td><span class="skeleton" style="width:3rem"></span></td>
      <td><span class="skeleton" style="width:5rem"></span></td>
    </tr>`).join('');
}

/** CAS conflict from a concurrent staff action — details.code from the API envelope. */
function isStale(e: unknown): boolean {
  const details = (e as { details?: { code?: string } } | null)?.details;
  if (details?.code === 'STALE_ORDER_VERSION') return true;
  return /stale order version/i.test(e instanceof Error ? e.message : String(e));
}

/** Friendly copy for errors the kitchen user can act on. */
function friendlyError(e: unknown): string {
  if (isStale(e)) return 'Order was updated elsewhere — refreshing…';
  const msg = e instanceof Error ? e.message : String(e);
  if (/403|forbidden/i.test(msg)) return 'Not permitted for the kitchen role — ask a manager or use a manager token';
  if (/401|unauthor/i.test(msg)) return 'Session expired — sign in again';
  if (/404/.test(msg)) return 'Not available on this backend version';
  return msg;
}

/** Shared failure path for row actions: toast + reload on CAS conflict. */
function actionFailed(e: unknown): void {
  loading = false;
  render();
  setStatus(friendlyError(e));
  if (isStale(e)) void refresh().catch(() => undefined);
}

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

async function refresh() {
  const api = client();
  const prevOrderIds = new Set(orders.map((o) => o.id));
  me = await api.me();
  const sid = storeId();
  orders = filterPaidOnly
    ? await api.listOrders({ status: 'PAYMENT_CONFIRMED' }).catch(async () => api.listOrders())
    : await api.listOrders();
  if (filterPaidOnly) {
    const extra = await api.listOrders();
    const ids = new Set(orders.map((o) => o.id));
    for (const o of extra) {
      if (['STORE_ACCEPTED', 'PICKING', 'PACKED'].includes(String(o.status)) && !ids.has(o.id)) {
        orders.push(o);
      }
    }
  }
  // Detect new paid orders → play audio alert
  const newPaid = orders.filter(
    (o) => o.status === 'PAYMENT_CONFIRMED' && !prevOrderIds.has(o.id),
  );
  if (newPaid.length > 0 && prevOrderIds.size > 0) playAlert();

  if (sid) {
    try { products = await api.listStoreProducts(sid); } catch { products = []; }
    try { inventory = await api.listStoreInventory(sid); } catch { inventory = []; }
  }
  try { notifications = await api.listNotifications({ limit: 50 }); } catch { notifications = []; }
  ordersById = new Map(orders.map((o) => [String(o.id), o]));
  render();
}

function renderBoard(): string {
  const now = Date.now();
  const k = boardKpis();
  const sorted = sortForKitchen(orders);
  const shown = sorted.slice(0, 50); // ponytail: 50-row cap, "Showing 50 of N" note below
  const rows = shown.length
    ? shown
        .map((o) => {
          const st = String(o.status);
          const id = String(o.id);
          const isExpanded = expandedOrder === id;
          let actions = '';
          if (st === 'PAYMENT_CONFIRMED') {
            // Age waiting to be accepted — server createdAt, no device clock.
            const waited = formatElapsed(elapsedSeconds(o.createdAt, now));
            actions = `<button type="button" data-accept="${id}" aria-label="Accept order ${short(id)}"${loading ? ' disabled' : ''}>Accept</button>
              ${waited ? `<span class="badge" style="margin-left:.4rem" data-timer-wait="${id}">waiting ${waited}</span>` : ''}`;
          } else if (st === 'STORE_ACCEPTED') {
            actions = `<button type="button" data-prep="${id}" aria-label="Start prep for order ${short(id)}"${loading ? ' disabled' : ''}>Start prep</button>`;
          } else if (st === 'PICKING') {
            const sec = elapsedSeconds(prepStartFor(o), now);
            const band = classifyDelay(sec == null ? 0 : Math.floor(sec / 60));
            const label = delayLabel(band);
            // Urgency is label + time, never colour alone (§12 / §41); the
            // span is ticked in place by tickTimers() — no full re-render.
            actions = `<button type="button" data-ready="${id}" aria-label="Mark ready — order ${short(id)}"${loading ? ' disabled' : ''}>Mark ready</button>
              <span class="badge${band === 'NORMAL' ? '' : ' status-warning'}" style="margin-left:.4rem" data-timer-prep="${id}">${label ? `${label} ` : ''}${formatElapsed(sec)}</span>`;
          } else if (st === 'PACKED') {
            actions = `<span class="badge status-success">ready</span>`;
          }
          if (DECLINE_STATES.has(st)) {
            actions += `<button type="button" class="danger"${actions ? ' style="margin-left:.4rem"' : ''} data-decline="${id}"${loading ? ' disabled' : ''}>Decline</button>`;
          }
          const statusClass =
            st === 'PAYMENT_CONFIRMED' ? 'status-warning' :
            st === 'PICKING' ? 'status-info' :
            st === 'PACKED' ? 'status-success' : '';
          const expanded = isExpanded ? `
            <tr class="detail-row"><td colspan="4">
              <div style="padding:.4rem 0 .2rem .8rem">
                <strong>Items:</strong>
                ${(o.items ?? []).map((it) => {
                  const p = products.find((x) => x.id === it.productId);
                  const inv = invFor(String(it.productId));
                  const mods = normalizeCustomizations(it.customizations);
                  return `<div style="font-size:.85rem;padding:.15rem 0">
                    • ${escapeHtml(p?.name ?? short(String(it.productId)))} × ${it.quantity}
                    <span class="muted"> (stock: ${inv?.available ?? 0})</span>
                    ${mods.length
                      ? `<div class="mods">${mods.map((m) => `<span class="mod">${escapeHtml(formatCustomization(m))}</span>`).join('')}</div>`
                      : ''}
                  </div>`;
                }).join('')}
                <div class="muted" style="margin-top:.3rem;font-size:.8rem">
                  ID: <code>${escapeHtml(id)}</code> · Total: ${escapeHtml(paisa(o.totalPaisa ?? 0))} · placed ${escapeHtml(relativeTime(o.createdAt, now) || '—')}
                </div>
              </div>
            </td></tr>` : '';
          const modCount = customizationCount(o.items);
          return `
          <tr class="${isExpanded ? 'expanded' : ''}">
            <td><button type="button" class="linkish" title="${escapeHtml(id)}" data-expand="${id}" data-focus-key="expand-${id}" aria-expanded="${isExpanded}" aria-label="${short(id)} ${isExpanded ? '▾' : '▸'} — order details">${short(id)} ${isExpanded ? '▾' : '▸'}</button></td>
            <td><span class="badge ${statusClass}">${escapeHtml(statusLabel(st))}</span>${modCount ? ` <span class="badge">${modCount} mod</span>` : ''}</td>
            <td>${escapeHtml(paisa(o.totalPaisa ?? 0))}</td>
            <td>${actions}</td>
          </tr>${expanded}`;
        })
        .join('')
    : loading
      ? skeletonRows(4)
      : '<tr><td colspan="4" class="muted">No orders match — clear filters</td></tr>';
  const head = shown.length || loading
    ? '<thead><tr><th scope="col">Id</th><th scope="col">Status</th><th scope="col">Total</th><th scope="col">Actions</th></tr></thead>'
    : '';
  const unread = notifications.some((n) => !n.read);
  return `
    <section class="card" aria-busy="${loading}">
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:.5rem">
        <h2 style="margin:0;font-size:1rem">Board (${orders.length})</h2>
        <div class="row" style="gap:.4rem">
          ${unread ? `<span class="badge status-error">${notifications.filter((n) => !n.read).length} unread</span>` : ''}
          <button type="button" id="toggle" class="${filterPaidOnly ? '' : 'ghost'}" aria-pressed="${filterPaidOnly}">Focus open</button>
        </div>
      </div>
      <div class="kpi-strip" role="group" aria-label="Board summary">
        <div class="kpi kpi-new">
          <span class="kpi-value">${k.neu}</span>
          <span class="kpi-label">New</span>
          <span class="kpi-sub" data-timer-oldest>${k.oldestWaitSec ? `oldest wait ${formatElapsed(k.oldestWaitSec)}` : ''}</span>
        </div>
        <div class="kpi kpi-prep">
          <span class="kpi-value">${k.prep}</span>
          <span class="kpi-label">Preparing</span>
        </div>
        <div class="kpi kpi-ready">
          <span class="kpi-value">${k.ready}</span>
          <span class="kpi-label">Ready</span>
        </div>
      </div>
      <table aria-label="Kitchen order board">
        ${head}
        <tbody>${rows}</tbody>
      </table>
      ${orders.length > 50 ? `<p class="muted" style="margin:.4rem 0 0;font-size:.85rem">Showing 50 of ${orders.length}</p>` : ''}
    </section>`;
}

function renderInventory(): string {
  const q = invQuery.trim().toLowerCase();
  const rows = products.filter((p) => !q || p.name.toLowerCase().includes(q));
  const body = rows.length
    ? rows.map((p) => {
      const inv = invFor(String(p.id));
      const avail = inv?.available ?? 0;
      const low = avail <= 5;
      return `
            <tr>
              <td>${escapeHtml(p.name)}<br/><code class="muted">${short(String(p.id))}</code></td>
              <td><span class="badge ${low ? 'status-warning' : ''}">${avail}${low ? ' low' : ''}</span></td>
              <td>${inv?.reserved ?? 0}</td>
              <td>${
                me?.role === 'kitchen'
                  ? `<button type="button" disabled aria-label="+10 — restock 10 units of ${escapeHtml(p.name)} (requires partner role)">+10</button>`
                  : `<button type="button" data-restock="${p.id}" aria-label="+10 — restock 10 units of ${escapeHtml(p.name)}"${loading ? ' disabled' : ''}>+10</button>`
              }</td>
            </tr>`;
    }).join('')
    : products.length
      ? '<tr><td colspan="4" class="muted">No products match — clear search</td></tr>'
      : '<tr><td colspan="4" class="muted">Inventory clear</td></tr>';
  const head = rows.length
    ? '<thead><tr><th scope="col">Product</th><th scope="col">Avail</th><th scope="col">Reserved</th><th scope="col">Actions</th></tr></thead>'
    : '';
  return `
    <section class="card" aria-busy="${loading}">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Inventory / restock (${products.length} products)</h2>
      <p class="muted" style="margin:0 0 .5rem;font-size:.85rem">Restock requires a manager or partner token — the kitchen role is read-only.</p>
      <div class="row" style="gap:.5rem;align-items:center;margin:0 0 .5rem">
        <label for="inv-search">Search products</label>
        <input id="inv-search" type="search" data-focus-key="inv-search" value="${escapeHtml(invQuery)}" style="max-width:16rem">
      </div>
      <table aria-label="Store inventory">
        ${head}
        <tbody>${body}</tbody>
      </table>
    </section>`;
}

function renderNotifications(): string {
  const now = Date.now();
  const list = unreadOnly ? notifications.filter((n) => !n.read) : notifications;
  const unread = notifications.some((n) => !n.read);
  const body = list.length
    ? list.map((n) => {
      const when = relativeTime(n.createdAt, now) || '—';
      return `
            <tr class="${n.read ? '' : 'unread'}">
              <td class="muted">${escapeHtml(when)}</td>
              <td><button type="button" class="linkish" data-notifgo="${n.id}">${escapeHtml(n.title)}</button>${n.read ? '' : ' <span class="badge">new</span>'}</td>
              <td class="muted" style="max-width:24rem">${escapeHtml(n.body)}</td>
              <td>${n.read ? '' : `<button type="button" class="ghost" data-markread="${n.id}" aria-label="Mark read — ${escapeHtml(n.title)}">Mark read</button>`}</td>
            </tr>`;
    }).join('')
    : notifications.length
      ? '<tr><td colspan="4" class="muted">No unread notifications</td></tr>'
      : '<tr><td colspan="4" class="muted">No notifications</td></tr>';
  const head = list.length
    ? '<thead><tr><th scope="col">When</th><th scope="col">Title</th><th scope="col">Body</th><th scope="col">Actions</th></tr></thead>'
    : '';
  return `
    <section class="card" aria-busy="${loading}">
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:.4rem">
        <h2 style="margin:0;font-size:1rem">Notifications (${list.length})</h2>
        <div class="row" style="gap:.7rem;align-items:center">
          <label style="font-size:.85rem"><input type="checkbox" id="unread-only" data-focus-key="unread-only"${unreadOnly ? ' checked' : ''}> Unread only</label>
          ${unread ? '<button type="button" class="ghost" id="markall">Mark all read</button>' : ''}
        </div>
      </div>
      <table aria-label="Notifications">
        ${head}
        <tbody>${body}</tbody>
      </table>
    </section>`;
}

function render() {
  const focus = captureFocus();
  const tabs = [
    { id: 'board', label: 'Board' },
    { id: 'inventory', label: 'Inventory' },
    { id: 'notifications', label: 'Notifications' },
  ];
  const unread = notifications.some((n) => !n.read);
  const unreadCount = notifications.filter((n) => !n.read).length;
  const themeLabel = document.documentElement.classList.contains('dark') ? 'Light mode' : 'Dark mode';

  root!.innerHTML = `
    <a class="skip-link" href="#kitchen-main">Skip to content</a>
    <main class="wrap" id="kitchen-main" tabindex="-1" aria-busy="${loading}">
      <h1>Faltu Kitchen</h1>
      <p class="muted">Prep board · ${escapeHtml(API_BASE)} · <code>pnpm mint-token kitchen</code>
        <span class="badge" id="live" role="status">${wsLive ? 'LIVE' : 'SYNCING'}</span>
        <button type="button" class="ghost" id="themeToggle" aria-label="${themeLabel} — toggle theme">${themeLabel}</button>
      </p>

      <section class="card">
        <label for="token">Kitchen JWT</label>
        <textarea id="token" rows="2">${escapeHtml(tokenDraft)}</textarea>
        <div class="row">
          <button type="button" id="save">Save & load</button>
          <button type="button" id="reload" class="ghost">Reload</button>
        </div>
        ${
          me
            ? `<p class="muted">role <span class="badge">${escapeHtml(me.role)}</span>
               store <code>${escapeHtml(String(me.storeId ?? '—'))}</code></p>`
            : ''
        }
      </section>

      <nav class="row" style="gap:.25rem;margin-bottom:.8rem;flex-wrap:wrap" aria-label="Sections">
        ${tabs.map((t) => {
          const showDot = t.id === 'notifications' && unread && activeTab !== 'notifications';
          const visible = `${t.label}${showDot ? ' ●' : ''}`;
          const aria = t.id === 'notifications' && unreadCount ? `${visible}, ${unreadCount} unread` : '';
          return `<button type="button" id="tab-${t.id}" class="ghost tab-btn${activeTab === t.id ? ' active' : ''}" data-tab="${t.id}" aria-current="${activeTab === t.id ? 'page' : 'false'}"${aria ? ` aria-label="${escapeHtml(aria)}"` : ''}>${visible}</button>`;
        }).join('')}
      </nav>

      ${activeTab === 'board' ? renderBoard() : ''}
      ${activeTab === 'inventory' ? renderInventory() : ''}
      ${activeTab === 'notifications' ? renderNotifications() : ''}
    </main>
  `;

  // Live-bind draft: re-renders (WS/poll/timer) must never wipe in-progress typing.
  bindEvent(document.querySelector('#token'), 'input', () => {
    tokenDraft = (document.querySelector('#token') as HTMLTextAreaElement).value;
  });
  bindEvent(document.querySelector('#save'), 'click', () => {
    token = (document.querySelector('#token') as HTMLTextAreaElement).value.trim();
    tokenDraft = token;
    localStorage.setItem('faltu_kitchen_token', token);
    void refresh()
      .then(() => setStatus('Loaded'))
      .catch((e) => setStatus(friendlyError(e)));
  });
  bindEvent(document.querySelector('#reload'), 'click', () => {
    void refresh()
      .then(() => setStatus('Reloaded'))
      .catch((e) => setStatus(friendlyError(e)));
  });
  bindEvent(document.querySelector('#toggle'), 'click', () => {
    filterPaidOnly = !filterPaidOnly;
    void refresh().catch((e) => setStatus(friendlyError(e)));
  });
  bindEvent(document.querySelector('#markall'), 'click', () => {
    const api = client();
    loading = true; render();
    void api.markAllNotificationsRead()
      .then(() => refresh())
      .then(() => { loading = false; render(); setStatus('All marked read'); })
      .catch(actionFailed);
  });
  bindEvent(document.querySelector('#inv-search'), 'input', () => {
    invQuery = (document.querySelector('#inv-search') as HTMLInputElement).value;
    render();
  });
  bindEvent(document.querySelector('#unread-only'), 'change', () => {
    unreadOnly = (document.querySelector('#unread-only') as HTMLInputElement).checked;
    render();
  });
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      activeTab = (btn as HTMLElement).dataset['tab']!;
      render();
    });
  });
  document.querySelectorAll('[data-expand]').forEach((el) => {
    bindEvent(el, 'click', () => {
      const id = (el as HTMLElement).dataset['expand']!;
      expandedOrder = expandedOrder === id ? null : id;
      render();
    });
  });
  document.querySelectorAll('[data-accept]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['accept']!;
      loading = true; render();
      void client()
        .transitionOrderStatus(id, 'STORE_ACCEPTED')
        .then(() => refresh())
        .then(() => { loading = false; render(); setStatus(`Accepted ${short(id)}`); })
        .catch(actionFailed);
    });
  });
  document.querySelectorAll('[data-prep]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['prep']!;
      loading = true; render();
      void client()
        .transitionOrderStatus(id, 'PICKING')
        .then(() => refresh())
        .then(() => { loading = false; render(); setStatus(`Prep started ${short(id)}`); })
        .catch(actionFailed);
    });
  });
  document.querySelectorAll('[data-ready]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['ready']!;
      loading = true; render();
      void client()
        .transitionOrderStatus(id, 'PACKED')
        .then(() => refresh())
        .then(() => { loading = false; render(); setStatus(`Ready ${short(id)}`); })
        .catch(actionFailed);
    });
  });
  document.querySelectorAll('[data-restock]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['restock']!;
      const sid = storeId();
      if (!sid) { setStatus('No store'); return; }
      loading = true; render();
      void client()
        .restockInventory(sid, id, 10)
        .then(() => refresh())
        .then(() => { loading = false; render(); setStatus(`Restocked ${short(id)}`); })
        .catch(actionFailed);
    });
  });
  bindEvent(document.querySelector('#themeToggle'), 'click', () => {
    const dark = document.documentElement.classList.toggle('dark');
    try { localStorage.setItem('faltu_kitchen_theme', dark ? 'dark' : 'light'); } catch { /* private mode */ }
    render();
  });
  document.querySelectorAll('[data-markread]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['markread']!;
      loading = true; render();
      void client()
        .markNotificationRead(id)
        .then(() => refresh())
        .then(() => { loading = false; render(); })
        .catch(actionFailed);
    });
  });

  document.querySelectorAll('[data-decline]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['decline']!;
      if (!confirm(`Decline order ${short(id)}?`)) return;
      loading = true; render();
      void client()
        .cancelOrder(id, { reason: 'Declined by kitchen' })
        .then(() => refresh())
        .then(() => { loading = false; render(); setStatus(`Declined ${short(id)}`); })
        .catch(actionFailed);
    });
  });
  document.querySelectorAll('[data-notifgo]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['notifgo']!;
      const n = notifications.find((x) => x.id === id);
      activeTab = 'board';
      loading = true; render();
      const read = n && !n.read ? client().markNotificationRead(id) : Promise.resolve();
      void read
        .then(() => refresh())
        .then(() => { loading = false; render(); })
        .catch(actionFailed);
    });
  });

  restoreFocus(focus);
}

// Dark mode default (ops app)
document.documentElement.classList.toggle(
  'dark',
  darkModeDefault({ load: () => { try { return localStorage.getItem('faltu_kitchen_theme'); } catch { return null; } } }) === 'dark',
);

render();
if (token) void refresh().catch((e) => setStatus(friendlyError(e)));

connectOpsSocket({
  url: WS_URL,
  getToken: () => token || null,
  onEvent: () => {
    if (token) void refresh().catch(() => undefined);
  },
  onStatus: (state) => {
    wsLive = state === 'open';
    const badge = document.querySelector('#live');
    if (badge) badge.textContent = wsLive ? 'LIVE' : 'SYNCING';
  },
});
setInterval(() => {
  if (token) void refresh().catch(() => undefined);
}, 120_000);

// Tick server-anchored timers in place; never re-render the board every second
// (full re-render stole focus and replayed the card entrance animation).
setInterval(() => {
  if (orders.some((o) => String(o.status) === 'PICKING')) tickTimers();
}, 1_000);
