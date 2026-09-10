/**
 * Partner dark-store UI — Stage 1.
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
} from '@faltu/api-client';
import { connectOpsSocket } from '@faltu/utils/ws';
import '../../../packages/modules/web-tokens/tokens.css';
import '../../../packages/modules/web-tokens/components.css';
import { escapeHtml, short, darkModeDefault, bindEvent } from '@faltu/utils/ui';
import './style.css';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';
const DEMO_STORE = '22222222-2222-4222-8222-222222222222';
const root = document.querySelector('#app');
if (!root) throw new Error('#app missing');

let token = (() => { try { return localStorage.getItem('faltu_partner_token') ?? ''; } catch { return ''; } })();
let me: AuthUser | null = null;
let orders: Order[] = [];
let buyerFilter = '';
let returnsById = new Map<string, ReturnRequest>();
let products: StoreProduct[] = [];
let inventory: InventoryLevel[] = [];
let dispatchQueue: DispatchQueueItem[] = [];
let riderLoads: RiderLoad[] = [];
let statusMsg = '';
const LOW_STOCK_QTY = 5;
let activeTab = 'orders';
let supplyOrders: { id: string; supplierId: string; storeId: string; status: string; grossPaisa: number; commissionPaisa: number; netPaisa: number; createdAt: string }[] = [];
let statements: { id: string; cycleStart: string; cycleEnd: string; grossPaisa: number; commissionPaisa: number; deductionsPaisa: number; netPaisa: number; status: string }[] = [];
let notifications: Notification[] = [];
let loading = false;

function client() {
  return createApiClient({ baseUrl: API_BASE, getToken: () => token || null });
}



function storeId(): string {
  return (me?.storeId as string | undefined) || DEMO_STORE;
}

function setStatus(msg: string) {
  statusMsg = msg;
  render();
}




function evidenceThumb(r: ReturnRequest | undefined): string {
  if (!r || !r.evidenceUrls.length) return '';
  return r.evidenceUrls.map((u) =>
    `<a href="${escapeHtml(u)}" target="_blank" rel="noopener noreferrer"><img src="${escapeHtml(u)}" alt="evidence" style="width:2rem;height:2rem;object-fit:cover;border-radius:4px;vertical-align:middle;margin-right:.4rem" /></a>`
  ).join('');
}

async function refresh() {
  const api = client();
  me = await api.me();
  const sid = storeId();
  orders = await api.listOrders(buyerFilter ? { buyerId: buyerFilter } : undefined);
  if (me && ['admin', 'support'].includes(me.role)) {
    try {
      const returns = await api.listReturnRequests({ limit: 200 });
      returnsById = new Map(returns.map((r) => [r.orderId, r]));
    } catch { returnsById = new Map(); }
  }
  products = await api.listStoreProducts(sid);
  inventory = await api.listStoreInventory(sid);
  try { dispatchQueue = await api.listDispatchQueue(); } catch { dispatchQueue = []; }
  try { riderLoads = await api.listDispatchLoads(); } catch { riderLoads = []; }
  try { supplyOrders = await api.listSupplyOrders(); } catch { supplyOrders = []; }
  try { statements = await api.listSupplierStatements(); } catch { statements = []; }
  try { notifications = await api.listNotifications({ limit: 40 }); } catch { notifications = []; }
  render();
}

function invFor(productId: string): InventoryLevel | undefined {
  return inventory.find((i) => i.productId === productId);
}

function render() {
  const tabs = [
    { id: 'orders', label: 'Orders' },
    { id: 'dispatch', label: 'Dispatch' },
    { id: 'inventory', label: 'Inventory' },
    { id: 'store', label: 'Store' },
    { id: 'supply', label: 'Supply' },
    { id: 'statements', label: 'Statements' },
    { id: 'notifications', label: `Notifications${notifications.some((n) => !n.read) ? ` (${notifications.filter((n) => !n.read).length})` : ''}` },
  ];

  root!.innerHTML = `
    <main class="wrap">
      <h1>Faltu Partner</h1>
      <p class="muted">Store ops · ${escapeHtml(API_BASE)} · <code>pnpm mint-token partner</code></p>

      <section class="card">
        <label>Partner JWT</label>
        <textarea id="token" rows="2">${escapeHtml(token)}</textarea>
        <div class="row">
          <button type="button" id="save">Save & load</button>
          <button type="button" id="reload" class="ghost">Reload</button>
        </div>
        ${me ? `<p class="muted">role <span class="badge">${escapeHtml(me.role)}</span> store <code>${escapeHtml(String(me.storeId ?? storeId()))}</code></p>` : ''}
      </section>

      <nav class="row" style="gap:.25rem;margin-bottom:.8rem;flex-wrap:wrap">
        ${tabs.map((t) => `<button type="button" class="ghost tab-btn${activeTab === t.id ? ' active' : ''}" data-tab="${t.id}">${t.label}</button>`).join('')}
      </nav>

      ${activeTab === 'orders' ? renderOrders() : ''}
      ${activeTab === 'dispatch' ? renderDispatch() : ''}
      ${activeTab === 'inventory' ? renderInventory() : ''}
      ${activeTab === 'store' ? renderStore() : ''}
      ${activeTab === 'supply' ? renderSupply() : ''}
      ${activeTab === 'statements' ? renderStatements() : ''}
      ${activeTab === 'notifications' ? renderNotifications() : ''}

      <p class="status" role="status">${escapeHtml(statusMsg)}</p>
    </main>
  `;

  bindEvent(document.querySelector('#save'), 'click', () => {
    token = (document.querySelector('#token') as HTMLTextAreaElement).value.trim();
    localStorage.setItem('faltu_partner_token', token);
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
  document.querySelectorAll('[data-accept]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['accept']!;
      loading = true;
      void client().transitionOrderStatus(id, 'STORE_ACCEPTED').then(() => refresh()).then(() => setStatus(`Accepted ${short(id)}`)).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-complete-return]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['completeReturn']!;
      loading = true;
      void client().completeOrderReturn(id).then((o) => {
        const refund = o.refund?.paymentStatus === 'REFUNDED' ? ` · refunded ${o.refund.amountPaisa}p` : '';
        return refresh().then(() => setStatus(`Return complete ${short(id)} · ${o.status}${refund}`));
      }).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-assign]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['assign']!;
      loading = true;
      void (async () => {
        const api = client();
        let o = await api.getOrder(id);
        for (const s of ['PICKING', 'PACKED'] as const) {
          if (o.status === 'PACKED' || o.status === 'ASSIGNED') break;
          try { o = await api.transitionOrderStatus(id, s); } catch { /* skip */ }
        }
        if (String(o.status) === 'PACKED' || String(o.status) === 'ASSIGNED') {
          const a = await api.assignDispatch(id);
          await refresh();
          setStatus(`Dispatched · rider ${short(String(a.riderId ?? '—'))}`);
          return;
        }
        await refresh();
        setStatus(`Cannot dispatch from ${String(o.status)}`);
      })().catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-restock]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const productId = (btn as HTMLElement).dataset['restock']!;
      loading = true;
      void client().restockInventory(storeId(), productId, 10).then(() => refresh()).then(() => setStatus(`Restocked +10 ${short(productId)}`)).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-restock50]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const productId = (btn as HTMLElement).dataset['restock50']!;
      loading = true;
      void client().restockInventory(storeId(), productId, 50).then(() => refresh()).then(() => setStatus(`Restocked +50 ${short(productId)}`)).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); });
    });
  });
  bindEvent(document.querySelector('#applyBuyer'), 'click', () => {
    buyerFilter = (document.querySelector('#buyerFilter') as HTMLInputElement | null)?.value.trim() ?? '';
    void refresh().then(() => setStatus(buyerFilter ? `Orders for buyer ${short(buyerFilter)}` : 'All store orders')).catch((e) => setStatus(String(e)));
  });
  bindEvent(document.querySelector('#auto-assign'), 'click', () => {
    loading = true;
    void client().autoAssignDispatch().then((r) => refresh().then(() => r)).then((r) => setStatus(`Auto-assigned ${r.count} order(s)`)).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); });
  });
  document.querySelectorAll('[data-offer]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['offer']!;
      loading = true;
      void client().createDispatchOffers(id).then((r) => refresh().then(() => r)).then((r) => setStatus(`Offered ${short(id)} to ${r.count} rider(s)`)).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-dispatch]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['dispatch']!;
      loading = true;
      void client().assignDispatch(id).then((a) => refresh().then(() => a)).then((a) => setStatus(`Dispatched ${short(id)} · rider ${short(String(a.riderId ?? '—'))}`)).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-timeline]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['timeline']!;
      loading = true;
      void client().getOrderTimeline(id).then((tl) => {
        const evts = tl.events.map((e) => `${e.fromStatus}→${e.toStatus}`).join(' · ');
        setStatus(`Timeline ${short(id)}: ${tl.status} · ${evts || 'no events'}`);
      }).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-supply-accept]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['supplyAccept']!;
      loading = true;
      void client().transitionSupplyOrder(id, 'ACCEPTED').then(() => refresh()).then(() => setStatus(`Supply ${short(id)} accepted`)).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-supply-reject]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['supplyReject']!;
      loading = true;
      void client().transitionSupplyOrder(id, 'REJECTED').then(() => refresh()).then(() => setStatus(`Supply ${short(id)} rejected`)).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-supply-fulfill]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['supplyFulfill']!;
      loading = true;
      void client().transitionSupplyOrder(id, 'FULFILLED').then(() => refresh()).then(() => setStatus(`Supply ${short(id)} fulfilled`)).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-markread]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['markread']!;
      loading = true;
      void client().markNotificationRead(id).then(() => refresh()).then(() => setStatus(`Marked ${short(id)} read`)).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); });
    });
  });
  bindEvent(document.querySelector('#markall'), 'click', () => {
    loading = true;
    void client().markAllNotificationsRead().then((r) => refresh().then(() => r)).then((r) => setStatus(`Marked ${r.updated} notification(s) read`)).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); });
  });
}

function renderOrders(): string {
  return `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Orders (${orders.length})${buyerFilter ? ` · buyer <code>${short(buyerFilter)}</code>` : ''}</h2>
      <div class="row" style="gap:.35rem;align-items:end">
        <input id="buyerFilter" value="${escapeHtml(buyerFilter)}" placeholder="buyer id (empty = all)" style="min-width:14rem" />
        <button type="button" class="ghost" id="applyBuyer">Filter</button>
      </div>
      <table>
        <thead><tr><th>Id</th><th>Status</th><th>Items</th><th>Total</th><th></th></tr></thead>
        <tbody>
          ${orders.length ? orders.map((o) => {
            const subCount = (o.items ?? []).filter((it) => it.substituteOfProductId).length;
            const lines = (o.items ?? []).map((it) => {
              const p = products.find((x) => x.id === it.productId);
              const name = String(p?.name ?? short(it.productId));
              return `${it.quantity}× ${name}${it.substituteOfProductId ? ' ⇄' : ''}`;
            }).join(' · ');
            return `
            <tr>
              <td><code title="${o.id}">${short(String(o.id))}</code></td>
              <td><span class="badge">${escapeHtml(String(o.status))}</span>${subCount > 0 ? ` <span class="badge">${subCount} sub</span>` : ''}</td>
              <td class="muted" style="max-width:24rem">${escapeHtml(lines || '—')}${o.deliveryNote ? ` · "${escapeHtml(String(o.deliveryNote).slice(0, 30))}"` : ''}</td>
              <td>${o.totalPaisa ?? '—'}</td>
              <td class="row">
                ${o.status === 'PAYMENT_CONFIRMED' ? `<button type="button" data-accept="${o.id}"${loading ? ' disabled' : ''}>Accept</button>` : ''}
                ${o.status === 'STORE_ACCEPTED' || o.status === 'PACKED' ? `<button type="button" class="ghost" data-assign="${o.id}"${loading ? ' disabled' : ''}>Assign</button>` : ''}
                ${o.status === 'RETURN_REQUESTED' ? `${evidenceThumb(returnsById.get(String(o.id)))}<button type="button" data-complete-return="${o.id}"${loading ? ' disabled' : ''}>Complete return</button>` : ''}
                <button type="button" class="ghost" data-timeline="${o.id}"${loading ? ' disabled' : ''}>Timeline</button>
              </td>
            </tr>`;
          }).join('') : '<tr><td colspan="5" class="muted">No store orders</td></tr>'}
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
          ${riderLoads.length ? riderLoads.map((r) => `
            <tr>
              <td><code>${short(r.riderId)}</code></td>
              <td><span class="badge">${r.active}</span></td>
              <td class="muted">${r.distanceKm != null ? r.distanceKm : '—'}</td>
              <td class="muted">${r.vehicleType ? escapeHtml(r.vehicleType) : '—'}</td>
            </tr>`).join('') : '<tr><td colspan="4" class="muted">—</td></tr>'}
        </tbody>
      </table>
    </section>
    <section class="card">
      <div class="row" style="justify-content:space-between;align-items:center;margin:0 0 .6rem">
        <h2 style="margin:0;font-size:1rem">Dispatch queue (${dispatchQueue.length})</h2>
        <button type="button" id="auto-assign" class="ghost"${loading ? ' disabled' : ''}>Auto-assign</button>
      </div>
      <table>
        <thead><tr><th>Order</th><th>Status</th><th>Rider</th><th></th></tr></thead>
        <tbody>
          ${dispatchQueue.length ? dispatchQueue.map((q) => {
            const rider = q.assignment?.riderId ? short(String(q.assignment.riderId)) : '—';
            const canAssign = String(q.status) === 'PACKED';
            return `
            <tr>
              <td><code>${short(String(q.id))}</code></td>
              <td><span class="badge">${escapeHtml(String(q.status))}</span></td>
              <td class="muted">${escapeHtml(rider)}</td>
              <td>
                ${canAssign ? `<button type="button" data-dispatch="${q.id}"${loading ? ' disabled' : ''}>Dispatch</button><button type="button" class="ghost" data-offer="${q.id}"${loading ? ' disabled' : ''}>Offer</button>` : q.assignment ? `<span class="badge">assigned</span>` : ''}
              </td>
            </tr>`;
          }).join('') : '<tr><td colspan="4" class="muted">Empty (pack orders first)</td></tr>'}
        </tbody>
      </table>
    </section>`;
}

function renderInventory(): string {
  return `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Inventory / restock</h2>
      <table>
        <thead><tr><th>Product</th><th>Avail</th><th>Reserved</th><th></th></tr></thead>
        <tbody>
          ${products.length ? products.map((p) => {
            const inv = invFor(String(p.id));
            return `
            <tr>
              <td>${escapeHtml(p.name)}<br/><code class="muted">${short(String(p.id))}</code></td>
              <td>${inv?.available ?? 0}${(inv?.available ?? 0) <= LOW_STOCK_QTY ? ' <span class="badge">low</span>' : ''}</td>
              <td>${inv?.reserved ?? 0}</td>
              <td>
                <button type="button" data-restock="${p.id}"${loading ? ' disabled' : ''}>+10</button>
                <button type="button" class="ghost" data-restock50="${p.id}"${loading ? ' disabled' : ''}>+50</button>
              </td>
            </tr>`;
          }).join('') : '<tr><td colspan="4" class="muted">No products</td></tr>'}
        </tbody>
      </table>
    </section>`;
}

function renderStore(): string {
  return `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Store profile</h2>
      <table>
        <thead><tr><th>Id</th><th>Name</th><th>Rating</th><th>Cuisine</th><th>Open</th><th>Prep</th><th>Min</th><th>SLA</th></tr></thead>
        <tbody>
          ${products.length ? `<tr>
            <td><code title="${storeId()}">${short(storeId())}</code></td>
            <td class="muted">${me?.storeId ? 'Your store' : DEMO_STORE.slice(0, 8) + '…'}</td>
            <td class="muted">—</td>
            <td class="muted">—</td>
            <td class="muted">—</td>
            <td class="muted">—</td>
            <td class="muted">—</td>
            <td class="muted">—</td>
          </tr>` : '<tr><td colspan="8" class="muted">Load token to see store</td></tr>'}
        </tbody>
      </table>
      <p class="muted" style="margin-top:.5rem">${products.length} product(s) in catalog · ${inventory.length} tracked in inventory</p>
      <p class="muted" style="margin-top:.3rem;font-size:.85rem">Store editing coming soon</p>
    </section>`;
}

function renderSupply(): string {
  return `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Supply orders (${supplyOrders.length})</h2>
      <p class="muted" style="margin:0 0 .5rem">Incoming stock from suppliers</p>
      <table>
        <thead><tr><th>Id</th><th>Supplier</th><th>Status</th><th>Gross</th><th>Commission</th><th>Net</th><th></th></tr></thead>
        <tbody>
          ${supplyOrders.length ? supplyOrders.map((s) => `
            <tr>
              <td><code title="${s.id}">${short(String(s.id))}</code></td>
              <td><code title="${s.supplierId}">${short(String(s.supplierId))}</code></td>
              <td><span class="badge">${escapeHtml(s.status)}</span></td>
              <td>${s.grossPaisa}p</td>
              <td class="muted">${s.commissionPaisa}p</td>
              <td>${s.netPaisa}p</td>
              <td class="row">
                ${s.status === 'PENDING' ? `<button type="button" data-supply-accept="${s.id}"${loading ? ' disabled' : ''}>Accept</button><button type="button" class="ghost" data-supply-reject="${s.id}"${loading ? ' disabled' : ''}>Reject</button>` : ''}
                ${s.status === 'ACCEPTED' ? `<button type="button" data-supply-fulfill="${s.id}"${loading ? ' disabled' : ''}>Fulfill</button>` : ''}
              </td>
            </tr>`).join('') : '<tr><td colspan="7" class="muted">No supply orders</td></tr>'}
        </tbody>
      </table>
    </section>`;
}

function renderStatements(): string {
  return `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Supplier statements (${statements.length})</h2>
      <p class="muted" style="margin:0 0 .5rem">Settlement cycles — gross, commission, net</p>
      <table>
        <thead><tr><th>Id</th><th>Period</th><th>Gross</th><th>Commission</th><th>Deductions</th><th>Net</th><th>Status</th></tr></thead>
        <tbody>
          ${statements.length ? statements.map((s) => `
            <tr>
              <td><code title="${s.id}">${short(String(s.id))}</code></td>
              <td class="muted">${s.cycleStart.slice(0, 10)} → ${s.cycleEnd.slice(0, 10)}</td>
              <td>${s.grossPaisa}p</td>
              <td class="muted">${s.commissionPaisa}p</td>
              <td class="muted">${s.deductionsPaisa}p</td>
              <td>${s.netPaisa}p</td>
              <td><span class="badge">${escapeHtml(s.status)}</span></td>
            </tr>`).join('') : '<tr><td colspan="7" class="muted">No statements yet</td></tr>'}
        </tbody>
      </table>
    </section>`;
}

function renderNotifications(): string {
  const unread = notifications.filter((n) => !n.read);
  return `
    <section class="card">
      <div class="row" style="justify-content:space-between;align-items:center;margin:0 0 .6rem">
        <h2 style="margin:0;font-size:1rem">Notifications (${notifications.length}${unread.length ? ` · ${unread.length} unread` : ''})</h2>
        ${unread.length ? `<button type="button" id="markall"${loading ? ' disabled' : ''}>Mark all read</button>` : ''}
      </div>
      <table>
        <thead><tr><th>When</th><th>Title</th><th>Body</th><th></th></tr></thead>
        <tbody>
          ${notifications.length ? notifications.map((n) => {
            const when = String(n.createdAt ?? '').slice(11, 19) || '—';
            return `
            <tr>
              <td class="muted">${escapeHtml(when)}</td>
              <td>${escapeHtml(n.title)}${n.read ? '' : ' <span class="badge">new</span>'}</td>
              <td class="muted" style="max-width:24rem">${escapeHtml(n.body)}</td>
              <td class="row">
                <code class="muted">${short(String(n.id))}</code>
                ${n.read ? '' : `<button type="button" class="ghost" data-markread="${n.id}"${loading ? ' disabled' : ''}>Mark read</button>`}
              </td>
            </tr>`;
          }).join('') : '<tr><td colspan="4" class="muted">No notifications yet</td></tr>'}
        </tbody>
      </table>
    </section>`;
}

render();
if (token) void refresh().catch((e) => setStatus(String(e)));
const WS_URL = (import.meta.env.VITE_WS_URL as string | undefined) ?? 'ws://localhost:3001';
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

document.documentElement.classList.toggle('dark',
  darkModeDefault({ load: () => { try { return localStorage.getItem('faltu_partner_theme'); } catch { return null; } } }) === 'dark',
);
