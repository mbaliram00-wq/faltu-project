/**
 * Picker/packer floor UI — Stage 1.
 * JWT: pnpm mint-token picker | packer
 * Tabs: Queue · Catalog · Low Stock
 * Packer seals PICKING orders. They do not start a pick.
 */
import {
  createApiClient,
  type AuthUser,
  type InventoryLevel,
  type Notification,
  type Order,
  type StoreProduct,
} from '@faltu/api-client';
import '@faltu/web-tokens/tokens.css';
import '@faltu/web-tokens/components.css';
import './style.css';
import { darkModeDefault, escapeHtml, short, bindEvent } from '@faltu/utils/ui';
import { clearLegacyAuthStorage, restoreBrowserSession } from '@faltu/utils/login-otp';
import { connectOpsSocket } from '@faltu/utils/ws';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';
const root = document.querySelector('#app');
if (!root) throw new Error('#app missing');
const LOW_STOCK_QTY = 5;

let token = '';
clearLegacyAuthStorage();
let me: AuthUser | null = null;
let orders: Order[] = [];
let products: StoreProduct[] = [];
let inventory: InventoryLevel[] = [];
let statusMsg = '';
let activeTab = 'queue';
let expandedOrder: string | null = null;
let loading = false;
let notifications: Notification[] = [];
let loadedAt: string | null = null;
let picklistById = new Map<string, any>();
let queueQuery = '';
/** Open substitution resolution: which order line the picker is resolving. */
let subTarget: { orderId: string; productId: string } | null = null;
/** Server-ranked candidates (null = loading, [] = none available). */
let subCandidates:
  | { productId: string; pricePaisa: number; category: string | null; name?: string | null; score: number; acceptanceRate: number }[]
  | null = null;
let subError = '';

/** Awaiting store acceptance — visible but not picker-actionable. */
const AWAITING_ACCEPT = ['PAYMENT_CONFIRMED'];

function floorJob(role: string | undefined): 'picker' | 'packer' {
  return role === 'packer' ? 'packer' : 'picker';
}

function friendlyPickerError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/STALE_ORDER_VERSION/i.test(msg)) return 'Order updated elsewhere — refreshing…';
  if (/409|conflict/i.test(msg)) return 'Already handled by another staff member';
  if (/403|forbidden/i.test(msg)) return 'Not permitted for this role/store';
  if (/401|unauthor/i.test(msg)) return 'Session expired — sign in again';
  return msg;
}

function elapsedSince(iso: string | undefined): string {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return '';
  const sec = Math.max(0, Math.floor((Date.now() - t) / 1000));
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

function handleUnauthorized() {
  if (!token) return;
  token = '';
  me = null;
  orders = [];
  products = [];
  inventory = [];
  clearLegacyAuthStorage();
  setStatus('Session expired — sign in again');
}
function client() {
  return createApiClient({ baseUrl: API_BASE, getToken: () => null, onUnauthorized: handleUnauthorized });
}



function setStatus(msg: string) { statusMsg = msg; render(); }



function invFor(productId: string): InventoryLevel | undefined {
  return inventory.find((i) => i.productId === productId);
}

async function refresh() {
  const api = client();
  me = await api.me();
  const sid = me?.storeId ?? '';
  if (!sid) {
    // No store claim on the JWT → refuse store-scoped reads rather than guess.
    orders = [];
    products = [];
    inventory = [];
    statusMsg = 'Token has no storeId — mint a store-scoped picker token';
    render();
    return;
  }
  orders = await api.listOrders();
  products = await api.listStoreProducts(sid).catch((e) => { statusMsg = `Products: ${String(e)}`; return []; });
  inventory = await api.listStoreInventory(sid).catch((e) => { statusMsg = `Inventory: ${String(e)}`; return []; });
  try { notifications = await api.listNotifications({ limit: 50 }); } catch { notifications = []; }
  picklistById.clear();
  loadedAt = new Date().toLocaleTimeString();
  render();
}

/** Fetch server-ranked substitution candidates for the open target. */
async function openSubstitution(orderId: string, productId: string) {
  subTarget = { orderId, productId };
  subCandidates = null;
  subError = '';
  render();
  try {
    subCandidates = await client().suggestSubstituteCandidates(orderId, productId);
  } catch (e) {
    subCandidates = [];
    subError = String(e);
  }
  render();
}

function closeSubstitution() {
  subTarget = null;
  subCandidates = null;
  subError = '';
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
      <h1>${floorJob(me?.role) === 'packer' ? 'Faltu Packer' : 'Faltu Picker'}</h1>
      <p class="muted">Floor ops · ${escapeHtml(API_BASE)} · <code>pnpm mint-token picker</code> or <code>packer</code></p>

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
    void refresh().then(() => setStatus('Loaded')).catch((e) => setStatus(String(e)));
  });
  bindEvent(document.querySelector('#reload'), 'click', () => {
    void refresh().then(() => setStatus('Reloaded')).catch((e) => setStatus(String(e)));
  });
  const qInput = document.querySelector('#queueQuery') as HTMLInputElement | null;
  if (qInput) {
    qInput.addEventListener('input', () => {
      queueQuery = qInput.value.trim().toLowerCase();
      render();
      // Full innerHTML re-render drops focus — restore it so typing continues.
      const next = document.querySelector('#queueQuery') as HTMLInputElement | null;
      if (next) {
        next.focus();
        next.setSelectionRange(next.value.length, next.value.length);
      }
    });
  }
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      activeTab = (btn as HTMLElement).dataset['tab']!;
      render();
    });
  });
  document.querySelectorAll('[data-pick]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['pick']!;
      if (!window.confirm('Start picking this order?')) return;
      loading = true; render();
      void client().transitionOrderStatus(id, 'PICKING').then(() => refresh()).then(() => setStatus(`Picking ${short(id)}`)).catch((e) => setStatus(friendlyPickerError(e))).finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-pack]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['pack']!;
      if (!window.confirm('Mark this order packed? Server will reject if pick is incomplete.')) return;
      loading = true; render();
      void client().transitionOrderStatus(id, 'PACKED').then(() => refresh()).then(() => setStatus(`Packed ${short(id)}`)).catch((e) => setStatus(friendlyPickerError(e))).finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-pickitem]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const orderId = (btn as HTMLElement).dataset['order']!;
      const productId = (btn as HTMLElement).dataset['pickitem']!;
      const picked = Number((btn as HTMLElement).dataset['picked'] ?? '0');
      const qty = Number((btn as HTMLElement).dataset['qty'] ?? '0');
      const next = Math.min(qty, picked + 1);
      loading = true; render();
      void client().setPickItemPickedQty(orderId, productId, next)
        .then((p) => { picklistById.set(orderId, p); return refresh().then(() => setStatus(`Picked ${next}/${qty}`)); })
        .catch((e) => setStatus(String(e)))
        .finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-short]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const orderId = (btn as HTMLElement).dataset['order']!;
      const productId = (btn as HTMLElement).dataset['short']!;
      const picked = Number((btn as HTMLElement).dataset['picked'] ?? '0');
      const qty = Number((btn as HTMLElement).dataset['qty'] ?? '0');
      const reason = window.prompt('Shortage reason: DAMAGED, EXPIRED, or NOT_STOCKED', 'NOT_STOCKED');
      if (!reason || !['DAMAGED', 'EXPIRED', 'NOT_STOCKED'].includes(reason)) { setStatus('Invalid reason'); return; }
      const entered = window.prompt(`Picked quantity (0–${qty})`, String(picked));
      if (entered === null) return;
      const n = Number(entered);
      if (!Number.isInteger(n) || n < 0 || n > qty) { setStatus('Invalid quantity'); return; }
      loading = true; render();
      void client().setPickItemPickedQty(orderId, productId, n, reason as 'DAMAGED' | 'EXPIRED' | 'NOT_STOCKED')
        .then((p) => { picklistById.set(orderId, p); return refresh().then(() => setStatus(`Short recorded ${n}/${qty} (${reason})`)); })
        .catch((e) => setStatus(String(e)))
        .finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-sub-open]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const orderId = (btn as HTMLElement).dataset['order']!;
      const productId = (btn as HTMLElement).dataset['subOpen']!;
      void openSubstitution(orderId, productId);
    });
  });
  document.querySelectorAll('[data-sub-cancel]').forEach((btn) => {
    bindEvent(btn, 'click', () => closeSubstitution());
  });
  document.querySelectorAll('[data-sub-confirm]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      if (!subTarget) return;
      const sel = document.querySelector('[data-sub-choice]:checked') as HTMLInputElement | null;
      const to = sel?.value ?? '';
      if (!to) { setStatus('Choose a replacement'); return; }
      const { orderId, productId } = subTarget;
      loading = true; render();
      void client().substituteOrderItem(orderId, { productId, substituteProductId: to })
        .then((r) => { closeSubstitution(); return refresh().then(() => setStatus(`Swapped ${short(productId)} → ${short(to)} (delta ${r.substitutionDeltaPaisa}p)`)); })
        .catch((e) => { setStatus(String(e)); loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-expand]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['expand']!;
      if (expandedOrder === id) { expandedOrder = null; render(); return; }
      expandedOrder = id;
      if (!picklistById.has(id)) {
        void client().getOrderPicklist(id).then((p) => { picklistById.set(id, p); render(); }).catch(() => undefined);
      }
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

/** Item detail row for an expanded order, including pick progress + substitution. */
function renderOrderItems(o: Order): string {
  if (!Array.isArray(o.items) || o.items.length === 0) return '<div class="muted">No line items</div>';
  const pl = picklistById.get(String(o.id));
  const plItems = pl?.items ?? [];
  const picking = String(o.status) === 'PICKING';
  return o.items.map((it) => {
    const productId = String(it.productId);
    const p = products.find((x) => x.id === productId);
    const inv = invFor(productId);
    const plItem = plItems.find((x: any) => x.productId === productId);
    const picked = plItem?.pickedQty ?? 0;
    const qty = plItem?.quantity ?? it.quantity;
    const open = subTarget?.orderId === String(o.id) && subTarget.productId === productId;
    const canSub = String(o.status) === 'PICKING' && !it.substituteOfProductId;
    const row = `
      <div class="item-row" style="flex-wrap:wrap;gap:.35rem">
        <span class="grow">${escapeHtml(String(p?.name ?? short(productId)))}</span>
        <span>×${it.quantity} req</span>
        ${plItem ? `<span class="badge ${picked >= qty ? 'status-success' : 'status-warning'}">${picked}/${qty} picked${plItem.reason ? ` · ${escapeHtml(plItem.reason)}` : ''}</span>` : ''}
        <span class="muted">stock ${inv?.available ?? '—'}</span>
        ${it.substituteOfProductId ? '<span class="badge">substituted</span>' : ''}
        ${picking && plItem ? `
          <button type="button" class="ghost" data-pickitem="${productId}" data-order="${o.id}" data-picked="${picked}" data-qty="${qty}"${loading ? ' disabled' : ''}>+1 picked</button>
          <button type="button" class="ghost" data-short="${productId}" data-order="${o.id}" data-picked="${picked}" data-qty="${qty}"${loading ? ' disabled' : ''}>Mark short</button>
        ` : ''}
        ${canSub ? `<button type="button" class="ghost" data-sub-open="${productId}" data-order="${o.id}"${loading ? ' disabled' : ''}>Substitute</button>` : ''}
      </div>`;
    return row + (open ? renderSubstitutionPanel(p?.name ?? short(productId), p?.pricePaisa ?? 0) : '');
  }).join('');
}

/** Server-ranked candidates + price delta. Never ranks locally. */
function renderSubstitutionPanel(originalName: string, originalPricePaisa: number): string {
  if (subCandidates === null) {
    return `<div class="swap-panel"><span class="muted">Loading candidates…</span></div>`;
  }
  const body = subCandidates.length
    ? subCandidates.map((c, i) => {
        const delta = c.pricePaisa - originalPricePaisa;
        const deltaCls = delta > 0 ? 'delta-up' : delta < 0 ? 'delta-down' : 'muted';
        const deltaTxt = delta === 0 ? 'same price' : `${delta > 0 ? '+' : '−'}₹${(Math.abs(delta) / 100).toFixed(2)}`;
        return `<label class="swap-cand">
          <input type="radio" name="sub-choice" data-sub-choice value="${escapeHtml(c.productId)}"${i === 0 ? ' checked' : ''} />
          <span class="grow">${escapeHtml(String(c.name ?? short(c.productId)))}</span>
          <span>₹${(c.pricePaisa / 100).toFixed(2)}</span>
          <span class="${deltaCls}">${deltaTxt}</span>
        </label>`;
      }).join('')
    : `<div class="muted">No replacement in this category under the price cap${subError ? ` · ${escapeHtml(subError)}` : ''}</div>`;
  return `<div class="swap-panel">
    <div class="orig">Replace <strong>${escapeHtml(originalName)}</strong> (₹${(originalPricePaisa / 100).toFixed(2)})</div>
    ${body}
    <div class="row" style="margin-top:.4rem">
      <button type="button" data-sub-confirm${loading || !subCandidates.length ? ' disabled' : ''}>Confirm swap</button>
      <button type="button" class="ghost" data-sub-cancel>Cancel</button>
    </div>
  </div>`;
}

/** One operational row: id · status · elapsed · items · action. */
function renderQueueRow(o: Order): string {
  const st = String(o.status);
  const items = Array.isArray(o.items) && o.items.length
    ? o.items.map((it) => {
        const p = products.find((x) => x.id === it.productId);
        return `${it.quantity}× ${escapeHtml(String(p?.name ?? short(it.productId)))}`;
      }).join(' · ')
    : '—';
  let action = '';
  const job = floorJob(me?.role);
  if (st === 'STORE_ACCEPTED' && job === 'picker') {
    action = `<button type="button" data-pick="${o.id}"${loading ? ' disabled' : ''}>Start picking</button>`;
  } else if (st === 'STORE_ACCEPTED') {
    action = '<span class="muted">waiting for picker</span>';
  } else if (st === 'PICKING') {
    action = `<button type="button" data-pack="${o.id}"${loading ? ' disabled' : ''}>Mark packed</button>`;
  } else if (st === 'PACKED') {
    action = '<span class="badge">ready</span>';
  } else if (AWAITING_ACCEPT.includes(st)) {
    action = '<span class="muted">awaiting store accept</span>';
  }
  const isExpanded = expandedOrder === o.id;
  const elapsed = elapsedSince(o.createdAt);
  return `
    <tr>
      <td><code title="${o.id}" style="cursor:pointer" data-expand="${o.id}">${short(String(o.id))}${isExpanded ? ' ▾' : ' ▸'}</code></td>
      <td><span class="badge">${escapeHtml(st)}</span></td>
      <td class="muted">${escapeHtml(elapsed)}</td>
      <td>${items}</td>
      <td>${action}</td>
    </tr>
    ${isExpanded ? `<tr><td colspan="5" style="padding:.5rem">${renderOrderItems(o)}</td></tr>` : ''}`;
}

function renderQueueGroup(title: string, list: Order[]): string {
  if (list.length === 0) return '';
  const rows = list
    .slice()
    .sort((a, b) => String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')))
    .map(renderQueueRow)
    .join('');
  return `<div class="q-group">
    <h3>${escapeHtml(title)} (${list.length})</h3>
    <table>
      <thead><tr><th>Id</th><th>Status</th><th>Age</th><th>Items</th><th></th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </div>`;
}

function renderQueue(): string {
  const q = queueQuery;
  const visible = q ? orders.filter((o) => String(o.id).toLowerCase().includes(q)) : orders;
  const job = floorJob(me?.role);
  const action = job === 'packer' ? [] : visible.filter((o) => o.status === 'STORE_ACCEPTED');
  const inProgress = visible.filter((o) => o.status === 'PICKING');
  const ready = visible.filter((o) => o.status === 'PACKED');
  const awaiting = visible.filter((o) => AWAITING_ACCEPT.includes(String(o.status)));
  const empty = visible.length === 0;
  return `
    <section class="card">
      <div class="row" style="justify-content:space-between;align-items:center;margin:0 0 .6rem">
        <h2 style="margin:0;font-size:1rem">Queue</h2>
        <span class="muted" style="font-size:.75rem">${loadedAt ? `loaded ${escapeHtml(loadedAt)}` : ''}</span>
      </div>
      <div class="row" style="margin:0 0 .6rem">
        <input id="queueQuery" value="${escapeHtml(queueQuery)}" placeholder="Filter by order id…" style="flex:1;min-width:12rem" autocomplete="off" />
      </div>
      <p class="muted" style="margin:0 0 .6rem;font-size:.8rem">
        ${job === 'packer' ? '' : `${action.length} to start · `}${inProgress.length} to pack · ${ready.length} ready
      </p>
      ${empty ? '<p class="muted">No orders match</p>' : `
        ${renderQueueGroup('Action required', action)}
        ${renderQueueGroup('In progress', inProgress)}
        ${renderQueueGroup('Ready for handoff', ready)}
        ${renderQueueGroup('Awaiting store accept', awaiting)}
      `}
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
              <td><span class="muted">partner restocks</span></td>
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

const WS_URL = (import.meta.env.VITE_WS_URL as string | undefined) ?? 'ws://localhost:3001';
void restoreBrowserSession(API_BASE).then((restored) => {
  token = restored ?? '';
  render();
  if (token) void refresh().catch((e) => setStatus(String(e)));
connectOpsSocket({
  url: WS_URL,
  getToken: () => token || null,
  onEvent: () => {
    if (token) void refresh().catch((e) => { statusMsg = `Load failed: ${String(e)}`; render(); });
  },
});
});
setInterval(() => {
  if (token) void refresh().catch((e) => { statusMsg = `Load failed: ${String(e)}`; render(); });
}, 120_000);
