/**
 * Picker/packer floor UI — Stage 1.
 * JWT: pnpm mint-token picker
 * Tabs: Queue · Catalog · Low Stock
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

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';
const root = document.querySelector('#app');
if (!root) throw new Error('#app missing');
const LOW_STOCK_QTY = 5;

let token = (() => { try { return localStorage.getItem('faltu_picker_token') ?? ''; } catch { return ''; } })();
let me: AuthUser | null = null;
let orders: Order[] = [];
let products: StoreProduct[] = [];
let inventory: InventoryLevel[] = [];
let statusMsg = '';
let activeTab = 'queue';
let expandedOrder: string | null = null;
let loading = false;
let notifications: Notification[] = [];

function client() {
  return createApiClient({ baseUrl: API_BASE, getToken: () => token || null });
}



function setStatus(msg: string) { statusMsg = msg; render(); }



function invFor(productId: string): InventoryLevel | undefined {
  return inventory.find((i) => i.productId === productId);
}

async function refresh() {
  const api = client();
  me = await api.me();
  const sid = me?.storeId ?? '';
  orders = await api.listOrders();
  if (sid) {
    products = await api.listStoreProducts(sid).catch((e) => { statusMsg = `Products: ${String(e)}`; return []; });
    inventory = await api.listStoreInventory(sid).catch((e) => { statusMsg = `Inventory: ${String(e)}`; return []; });
  }
  try { notifications = await api.listNotifications({ limit: 50 }); } catch { notifications = []; }
  render();
}

function render() {
  const tabs = [
    { id: 'queue', label: 'Queue' },
    { id: 'catalog', label: 'Catalog' },
    { id: 'lowstock', label: 'Low Stock' },
    { id: 'notifications', label: 'Notifications' },
  ];

  root!.innerHTML = `
    <main class="wrap">
      <h1>Faltu Picker</h1>
      <p class="muted">Floor ops · ${escapeHtml(API_BASE)} · <code>pnpm mint-token picker</code></p>

      <section class="card">
        <label>Picker JWT</label>
        <textarea id="token" rows="2">${escapeHtml(token)}</textarea>
        <div class="row">
          <button type="button" id="save">Save & load</button>
          <button type="button" id="reload" class="ghost">Reload</button>
        </div>
        ${me ? `<p class="muted">role <span class="badge">${escapeHtml(me.role)}</span> store <code>${escapeHtml(String(me.storeId ?? '—'))}</code></p>` : ''}
      </section>

      <nav class="row" style="gap:.25rem;margin-bottom:.8rem;flex-wrap:wrap">
        ${tabs.map((t) => {
          const badge = t.id === 'notifications' ? notifications.filter((n) => !n.read).length : 0;
          return `<button type="button" class="ghost tab-btn${activeTab === t.id ? ' active' : ''}" data-tab="${t.id}">${t.label}${badge > 0 ? ` (${badge})` : ''}</button>`;
        }).join('')}
      </nav>

      ${activeTab === 'queue' ? renderQueue() : ''}
      ${activeTab === 'catalog' ? renderCatalog() : ''}
      ${activeTab === 'lowstock' ? renderLowStock() : ''}
      ${activeTab === 'notifications' ? renderNotifications() : ''}

      <p class="status" role="status">${escapeHtml(statusMsg)}</p>
    </main>
  `;

  bindEvent(document.querySelector('#save'), 'click', () => {
    token = (document.querySelector('#token') as HTMLTextAreaElement).value.trim();
    localStorage.setItem('faltu_picker_token', token);
    void refresh().then(() => setStatus('Loaded')).catch((e) => setStatus(String(e)));
  });
  bindEvent(document.querySelector('#reload'), 'click', () => {
    void refresh().then(() => setStatus('Reloaded')).catch((e) => setStatus(String(e)));
  });
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      activeTab = (btn as HTMLElement).dataset['tab']!;
      render();
    });
  });
  document.querySelectorAll('[data-pick]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['pick']!;
      loading = true; render();
      void client().transitionOrderStatus(id, 'PICKING').then(() => refresh()).then(() => setStatus(`Picking ${short(id)}`)).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-pack]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['pack']!;
      loading = true; render();
      void client().transitionOrderStatus(id, 'PACKED').then(() => refresh()).then(() => setStatus(`Packed ${short(id)}`)).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-sub]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const from = (btn as HTMLElement).dataset['sub']!;
      const orderId = (btn as HTMLElement).dataset['order']!;
      const sel = document.querySelector(`[data-sub-from="${from}"][data-order="${orderId}"]`) as HTMLSelectElement | null;
      const to = sel?.value ?? '';
      if (!to) { setStatus('Choose a substitute product'); return; }
      loading = true; render();
      void client().substituteOrderItem(orderId, { productId: from, substituteProductId: to })
        .then((r) => refresh().then(() => setStatus(`Swapped ${short(from)} → ${short(to)} (delta ${r.substitutionDeltaPaisa}p)`)))
        .catch((e) => setStatus(String(e)))
        .finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-expand]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['expand']!;
      expandedOrder = expandedOrder === id ? null : id;
      render();
    });
  });
  document.querySelectorAll('[data-restock-catalog]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['restockCatalog']!;
      const sid = me?.storeId ?? '';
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
  document.querySelectorAll('#markall').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      loading = true; render();
      void client()
        .markAllNotificationsRead()
        .then(() => refresh())
        .then(() => { loading = false; render(); setStatus('All marked read'); })
        .catch((e) => { loading = false; render(); setStatus(String(e)); });
    });
  });
}

function renderQueue(): string {
  const actionable = orders.filter((o) =>
    ['STORE_ACCEPTED', 'PICKING', 'PACKED', 'PAYMENT_CONFIRMED'].includes(String(o.status)),
  );
  return `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Queue (${actionable.length} actionable / ${orders.length} total)</h2>
      <style>.swap-row { display:flex; gap:.35rem; align-items:center; margin-top:.35rem; font-size:.8rem; } .swap-row select { max-width:14rem; } .item-row { display:flex; gap:.5rem; padding:.25rem 0; border-bottom:1px solid var(--border, #333); font-size:.85rem; }</style>
      <table>
        <thead><tr><th>Id</th><th>Status</th><th>Items</th><th></th></tr></thead>
        <tbody>
          ${orders.length ? orders.map((o) => {
            const st = String(o.status);
            const items = Array.isArray(o.items) ? o.items.map((it) => {
              const p = products.find((x) => x.id === it.productId);
              return `${it.quantity}× ${escapeHtml(String(p?.name ?? short(it.productId)))}`;
            }).join(' · ') : '—';
            let actions = '';
            if (st === 'STORE_ACCEPTED') {
              actions = `<button type="button" data-pick="${o.id}"${loading ? ' disabled' : ''}>Start picking</button>`;
            } else if (st === 'PICKING') {
              const swapLines = (Array.isArray(o.items) ? o.items : []).map((it) => {
                const from = String(it.productId);
                const cur = products.find((p) => p.id === from);
                const opts = products.filter((p) => p.id !== from && p.category === (cur?.category ?? '') && p.available !== 0)
                  .sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0) !== 0
                    ? (Number(b.score) || 0) - (Number(a.score) || 0)
                    : Math.abs((a.pricePaisa ?? 0) - (cur?.pricePaisa ?? 0)) - Math.abs((b.pricePaisa ?? 0) - (cur?.pricePaisa ?? 0)));
                if (opts.length === 0) return '';
                return `<div class="swap-row">
                  <span class="muted">${escapeHtml(String(cur?.name ?? short(from)))} ×${it.quantity}</span>
                  <select data-sub-from="${from}" data-order="${o.id}">
                    ${opts.map((p, i) => `<option value="${escapeHtml(p.id)}"${i === 0 ? ' selected' : ''}>${escapeHtml(String(p.name ?? short(p.id)))} · ₹${((p.pricePaisa ?? 0) / 100).toFixed(2)} · ${p.available ?? 0} left${(p.available ?? 0) <= 5 ? ' · LOW' : ''}</option>`).join('')}
                  </select>
                  <button type="button" data-sub="${from}" data-order="${o.id}"${loading ? ' disabled' : ''}>Swap</button>
                </div>`;
              }).join('');
              actions = `<button type="button" data-pack="${o.id}"${loading ? ' disabled' : ''}>Mark packed</button>${swapLines}`;
            } else if (st === 'PACKED') {
              actions = `<span class="badge">ready</span>`;
            }
            const isExpanded = expandedOrder === o.id;
            const detailRows = isExpanded && Array.isArray(o.items) ? o.items.map((it) => {
              const p = products.find((x) => x.id === it.productId);
              const inv = invFor(String(it.productId));
              return `<div class="item-row">
                <span style="flex:1">${escapeHtml(String(p?.name ?? short(it.productId)))}</span>
                <span>×${it.quantity}</span>
                <span class="muted">${p?.pricePaisa ?? '—'}p</span>
                <span>stock: ${inv?.available ?? 0}</span>
                ${it.substituteOfProductId ? `<span class="badge">sub</span>` : ''}
              </div>`;
            }).join('') : '';
            return `
            <tr>
              <td>
                <code title="${o.id}" style="cursor:pointer" data-expand="${o.id}">${short(String(o.id))}${isExpanded ? ' ▾' : ' ▸'}</code>
              </td>
              <td><span class="badge">${escapeHtml(st)}</span></td>
              <td>${items}</td>
              <td>${actions}</td>
            </tr>
            ${isExpanded && detailRows ? `<tr><td colspan="4" style="padding:.5rem">${detailRows}</td></tr>` : ''}`;
          }).join('') : '<tr><td colspan="4" class="muted">No store orders</td></tr>'}
        </tbody>
      </table>
    </section>`;
}

function renderCatalog(): string {
  return `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Product catalog (${products.length})</h2>
      <p class="muted" style="margin:0 0 .5rem">All products in your store with stock levels</p>
      <table>
        <thead><tr><th>Name</th><th>Category</th><th>Price</th><th>Available</th><th>Reserved</th><th>Status</th></tr></thead>
        <tbody>
          ${products.length ? products.map((p) => {
            const inv = invFor(String(p.id));
            const avail = inv?.available ?? 0;
            const reserved = inv?.reserved ?? 0;
            const low = avail <= LOW_STOCK_QTY;
            return `
            <tr>
              <td><strong>${escapeHtml(p.name)}</strong><br/><code class="muted">${short(String(p.id))}</code></td>
              <td class="muted">${escapeHtml(p.category ?? '—')}</td>
              <td>${p.pricePaisa ?? '—'}p</td>
              <td>${avail}${low ? ' <span class="badge">low</span>' : ''}</td>
              <td class="muted">${reserved}</td>
              <td>${avail === 0 ? '<span class="badge">out</span>' : low ? '<span class="badge">low</span>' : '<span class="badge">ok</span>'}</td>
            </tr>`;
          }).join('') : '<tr><td colspan="6" class="muted">No products — load picker token</td></tr>'}
        </tbody>
      </table>
    </section>`;
}

function renderLowStock(): string {
  const low = products.filter((p) => {
    const inv = invFor(String(p.id));
    return (inv?.available ?? 0) <= LOW_STOCK_QTY;
  });
  return `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Low stock (${low.length} items ≤ ${LOW_STOCK_QTY})</h2>
      <p class="muted" style="margin:0 0 .5rem">Items that need restocking before next picking rush</p>
      <table>
        <thead><tr><th>Name</th><th>Category</th><th>Available</th><th>Reserved</th><th></th></tr></thead>
        <tbody>
          ${low.length ? low.map((p) => {
            const inv = invFor(String(p.id));
            const avail = inv?.available ?? 0;
            const reserved = inv?.reserved ?? 0;
            return `
            <tr>
              <td><strong>${escapeHtml(p.name)}</strong><br/><code class="muted">${short(String(p.id))}</code></td>
              <td class="muted">${escapeHtml(p.category ?? '—')}</td>
              <td>${avail === 0 ? '<span class="badge">out</span>' : `<span class="badge">${avail}</span>`}</td>
              <td class="muted">${reserved}</td>
              <td><button type="button" data-restock-catalog="${p.id}"${loading ? ' disabled' : ''}>+10</button></td>
            </tr>`;
          }).join('') : '<tr><td colspan="5" class="muted">All items well stocked</td></tr>'}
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

document.documentElement.classList.toggle(
  'dark',
  darkModeDefault({ load: () => { try { return localStorage.getItem('faltu_picker_theme'); } catch { return null; } } }) === 'dark',
);

render();
if (token) void refresh().catch((e) => setStatus(String(e)));
const WS_URL = (import.meta.env.VITE_WS_URL as string | undefined) ?? 'ws://localhost:3001';
connectOpsSocket({
  url: WS_URL,
  getToken: () => token || null,
  onEvent: () => {
    if (token) void refresh().catch((e) => { statusMsg = `Load failed: ${String(e)}`; render(); });
  },
});
setInterval(() => {
  if (token) void refresh().catch((e) => { statusMsg = `Load failed: ${String(e)}`; render(); });
}, 120_000);
