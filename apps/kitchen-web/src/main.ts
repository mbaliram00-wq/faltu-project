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
import { darkModeDefault, escapeHtml, short, bindEvent } from '@faltu/utils/ui';
import { connectOpsSocket } from '@faltu/utils/ws';
import { normalizeCustomizations, formatCustomization, customizationCount } from './lib/customizations.js';
import {
  sortForKitchen,
  elapsedSeconds,
  formatElapsed,
  classifyDelay,
  delayLabel,
} from './lib/kds-board.js';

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
let statusMsg = '';
let activeTab = 'board';
let loading = false;
let expandedOrder: string | null = null;
let audioCtx: AudioContext | null = null;

function client() {
  return createApiClient({ baseUrl: API_BASE, getToken: () => token || null });
}



function setStatus(msg: string) {
  statusMsg = msg;
  render();
}

function storeId(): string {
  return (me?.storeId as string | undefined) || '';
}

function invFor(productId: string): InventoryLevel | undefined {
  return inventory.find((i) => i.productId === productId);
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
  render();
}

function renderBoard(): string {
  const now = Date.now();
  const rows = orders.length
    ? sortForKitchen(orders)
        .map((o) => {
          const st = String(o.status);
          const id = String(o.id);
          const isExpanded = expandedOrder === id;
          let actions = '';
          if (st === 'PAYMENT_CONFIRMED') {
            // Age waiting to be accepted — server createdAt, no device clock.
            const waited = formatElapsed(elapsedSeconds(o.createdAt, now));
            actions = `<button type="button" data-accept="${id}"${loading ? ' disabled' : ''}>Accept</button>
              ${waited ? `<span class="badge" style="margin-left:.4rem">waiting ${waited}</span>` : ''}`;
          } else if (st === 'STORE_ACCEPTED') {
            actions = `<button type="button" data-prep="${id}"${loading ? ' disabled' : ''}>Start prep</button>`;
          } else if (st === 'PICKING') {
            const sec = elapsedSeconds(o.prepStartedAt as string | null | undefined, now);
            const timer = formatElapsed(sec);
            const band = classifyDelay(sec == null ? 0 : Math.floor(sec / 60));
            const label = delayLabel(band);
            // Urgency is label + time, never colour alone (§12 / §41).
            actions = `<button type="button" data-ready="${id}"${loading ? ' disabled' : ''}>Mark ready</button>
              ${timer ? `<span class="badge${band === 'NORMAL' ? '' : ' status-warning'}" style="margin-left:.4rem">${label ? `${label} ` : ''}${timer}</span>` : ''}`;
          } else if (st === 'PACKED') {
            actions = `<span class="badge">ready</span>`;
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
                  ID: <code>${escapeHtml(id)}</code> · Total: ₹${o.totalPaisa ?? '—'}
                </div>
              </div>
            </td></tr>` : '';
          const modCount = customizationCount(o.items);
          return `
          <tr class="${isExpanded ? 'expanded' : ''}">
            <td><code title="${escapeHtml(id)}" style="cursor:pointer" data-expand="${id}">${short(id)} ${isExpanded ? '▾' : '▸'}</code></td>
            <td><span class="badge ${statusClass}">${escapeHtml(st)}</span>${modCount ? ` <span class="badge">${modCount} mod</span>` : ''}</td>
            <td>₹${o.totalPaisa ?? '—'}</td>
            <td>${actions}</td>
          </tr>${expanded}`;
        })
        .join('')
    : '<tr><td colspan="4" class="muted">No orders</td></tr>';
  const unread = notifications.some((n) => !n.read);
  return `
    <section class="card">
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:.5rem">
        <h2 style="margin:0;font-size:1rem">Board (${orders.length})</h2>
        <div class="row" style="gap:.4rem">
          ${unread ? `<span class="badge status-error">${notifications.filter((n) => !n.read).length} unread</span>` : ''}
          <button type="button" class="ghost" id="toggle">${filterPaidOnly ? 'Show all' : 'Focus open'}</button>
        </div>
      </div>
      <table>
        <thead><tr><th>Id</th><th>Status</th><th>Total</th><th></th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </section>`;
}

function renderInventory(): string {
  return `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Inventory / restock (${products.length} products)</h2>
      <table>
        <thead><tr><th>Product</th><th>Avail</th><th>Reserved</th><th></th></tr></thead>
        <tbody>
          ${products.length ? products.map((p) => {
            const inv = invFor(String(p.id));
            const avail = inv?.available ?? 0;
            const low = avail <= 5;
            return `
            <tr>
              <td>${escapeHtml(p.name)}<br/><code class="muted">${short(String(p.id))}</code></td>
              <td><span class="badge ${low ? 'status-warning' : ''}">${avail}</span></td>
              <td>${inv?.reserved ?? 0}</td>
              <td><button type="button" data-restock="${p.id}"${loading ? ' disabled' : ''}>+10</button></td>
            </tr>`;
          }).join('') : '<tr><td colspan="4" class="muted">No products</td></tr>'}
        </tbody>
      </table>
    </section>`;
}

function renderNotifications(): string {
  return `
    <section class="card">
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:.4rem">
        <h2 style="margin:0;font-size:1rem">Notifications (${notifications.length})</h2>
        <button type="button" class="ghost" id="markall">Mark all read</button>
      </div>
      <table>
        <thead><tr><th>When</th><th>Title</th><th>Body</th><th></th></tr></thead>
        <tbody>
          ${notifications.length ? notifications.map((n) => {
            const when = String(n.createdAt ?? '').slice(11, 19) || '—';
            return `
            <tr class="${n.read ? '' : 'unread'}">
              <td class="muted">${escapeHtml(when)}</td>
              <td>${escapeHtml(n.title)}${n.read ? '' : ' <span class="badge">new</span>'}</td>
              <td class="muted" style="max-width:24rem">${escapeHtml(n.body)}</td>
              <td>${n.read ? '' : `<button type="button" class="ghost" data-markread="${n.id}">Mark read</button>`}</td>
            </tr>`;
          }).join('') : '<tr><td colspan="4" class="muted">No notifications yet</td></tr>'}
        </tbody>
      </table>
    </section>`;
}

function render() {
  const tabs = [
    { id: 'board', label: 'Board' },
    { id: 'inventory', label: 'Inventory' },
    { id: 'notifications', label: 'Notifications' },
  ];
  const unread = notifications.some((n) => !n.read);

  root!.innerHTML = `
    <main class="wrap">
      <h1>Faltu Kitchen</h1>
      <p class="muted">Prep board · ${escapeHtml(API_BASE)} · <code>pnpm mint-token kitchen</code></p>

      <section class="card">
        <label>Kitchen JWT</label>
        <textarea id="token" rows="2">${escapeHtml(token)}</textarea>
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

      <nav class="row" style="gap:.25rem;margin-bottom:.8rem;flex-wrap:wrap">
        ${tabs.map((t) => `<button type="button" class="ghost tab-btn${activeTab === t.id ? ' active' : ''}" data-tab="${t.id}">${t.label}${t.id === 'notifications' && unread ? ' ●' : ''}</button>`).join('')}
      </nav>

      ${activeTab === 'board' ? renderBoard() : ''}
      ${activeTab === 'inventory' ? renderInventory() : ''}
      ${activeTab === 'notifications' ? renderNotifications() : ''}

      <p class="status" role="status">${escapeHtml(statusMsg)}</p>
    </main>
  `;

  bindEvent(document.querySelector('#save'), 'click', () => {
    token = (document.querySelector('#token') as HTMLTextAreaElement).value.trim();
    localStorage.setItem('faltu_kitchen_token', token);
    void refresh()
      .then(() => setStatus('Loaded'))
      .catch((e) => setStatus(String(e)));
  });
  bindEvent(document.querySelector('#reload'), 'click', () => {
    void refresh()
      .then(() => setStatus('Reloaded'))
      .catch((e) => setStatus(String(e)));
  });
  bindEvent(document.querySelector('#toggle'), 'click', () => {
    filterPaidOnly = !filterPaidOnly;
    void refresh().catch((e) => setStatus(String(e)));
  });
  bindEvent(document.querySelector('#markall'), 'click', () => {
    const api = client();
    loading = true; render();
    void api.markAllNotificationsRead()
      .then(() => refresh())
      .then(() => { loading = false; render(); setStatus('All marked read'); })
      .catch((e) => { loading = false; render(); setStatus(String(e)); });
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
        .catch((e) => { loading = false; render(); setStatus(String(e)); });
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
        .catch((e) => { loading = false; render(); setStatus(String(e)); });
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
        .catch((e) => { loading = false; render(); setStatus(String(e)); });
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
        .catch((e) => { loading = false; render(); setStatus(String(e)); });
    });
  });
  document.querySelectorAll('[data-markread]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['markread']!;
      loading = true; render();
      void client()
        .markNotificationRead(id)
        .then(() => refresh())
        .then(() => { loading = false; render(); })
        .catch((e) => { loading = false; render(); setStatus(String(e)); });
    });
  });
}

// Dark mode default (ops app)
document.documentElement.classList.toggle(
  'dark',
  darkModeDefault({ load: () => { try { return localStorage.getItem('faltu_kitchen_theme'); } catch { return null; } } }) === 'dark',
);

render();
if (token) void refresh().catch((e) => setStatus(String(e)));

connectOpsSocket({
  url: WS_URL,
  getToken: () => token || null,
  onEvent: () => {
    if (token) void refresh().catch(() => undefined);
  },
});
setInterval(() => {
  if (token) void refresh().catch(() => undefined);
}, 120_000);

// Re-render the prep timers every second while any order is being prepped.
setInterval(() => {
  if (orders.some((o) => String(o.status) === 'PICKING')) render();
}, 1_000);
