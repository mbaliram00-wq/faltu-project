/**
 * Supplier restock UI — Stage 1.
 * JWT: pnpm mint-token supplier
 */
import {
  createApiClient,
  type AuthUser,
  type InventoryLevel,
  type Notification,
  type Store,
  type StoreProduct,
} from '@faltu/api-client';
import '@faltu/web-tokens/tokens.css';
import '@faltu/web-tokens/components.css';
import './style.css';
import { darkModeDefault, escapeHtml, short, bindEvent } from '@faltu/utils/ui';
import { clearLegacyAuthStorage, restoreBrowserSession } from '@faltu/utils/login-otp';
import { connectOpsSocket } from '@faltu/utils/ws';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';
const DEMO_STORE = '22222222-2222-4222-8222-222222222222';
const root = document.querySelector('#app');
if (!root) throw new Error('#app missing');

type Tab = 'stock' | 'replenish' | 'orders' | 'pricing' | 'settlements' | 'notifications';
const TABS: Tab[] = ['stock', 'replenish', 'orders', 'pricing', 'settlements', 'notifications'];
const TAB_LABELS: Record<Tab, string> = {
  stock: 'Stock',
  replenish: 'Replenish',
  orders: 'Orders',
  pricing: 'Pricing',
  settlements: 'Settlements',
  notifications: 'Notifications',
};

let token = '';
clearLegacyAuthStorage();
let me: AuthUser | null = null;
let store: Store | null = null;
let products: StoreProduct[] = [];
let inventory: InventoryLevel[] = [];
let q = '';
let supplyOrders: { id: string; storeId: string; status: string; grossPaisa: number; commissionPaisa: number; netPaisa: number; createdAt: string }[] = [];
let statements: { id: string; cycleStart: string; cycleEnd: string; grossPaisa: number; commissionPaisa: number; deductionsPaisa: number; netPaisa: number; status: string }[] = [];
let notifications: Notification[] = [];
let supplyUnavailable = false;
let replenishments: {
  id: string; storeId: string; productId: string; quantity: number; status: string;
  receivedQuantity: number; pendingQuantity: number; remainingQuantity: number;
  pendingReceipts: { id: string; quantity: number }[]; createdAt: string;
}[] = [];
const inMemoryReceiptIds = new Map<string, string>();

function receiptStoragePrefix(requestId: string): string {
  return `faltu:supplier:receipt:${storeId()}:${requestId}:`;
}

function receiptStorageKey(requestId: string, quantity: number, claimedQuantity: number): string {
  // A new receipt of the same size after a successful partial receipt must
  // get a different key. If the prior HTTP response was lost, the refreshed
  // claimedQuantity advances and cannot accidentally replay the old receipt.
  return `${receiptStoragePrefix(requestId)}${claimedQuantity}:${quantity}`;
}

function stableReceiptId(
  requestId: string,
  quantity: number,
  claimedQuantity: number,
): { id: string; key: string } {
  const key = receiptStorageKey(requestId, quantity, claimedQuantity);
  let id = inMemoryReceiptIds.get(key);
  try { id = localStorage.getItem(key) || id; } catch { /* memory fallback */ }
  if (!id) id = crypto.randomUUID();
  inMemoryReceiptIds.set(key, id);
  try { localStorage.setItem(key, id); } catch { /* memory fallback */ }
  return { id, key };
}

function clearReceiptId(requestId: string, id: string, exactKey?: string): void {
  const prefix = receiptStoragePrefix(requestId);
  if (exactKey && inMemoryReceiptIds.get(exactKey) === id) inMemoryReceiptIds.delete(exactKey);
  // A pending receipt may have been created by an earlier page load, so its
  // exact claim-quantity key is not present in this handler's closure.
  for (const [key, value] of inMemoryReceiptIds) {
    if (key.startsWith(prefix) && value === id) inMemoryReceiptIds.delete(key);
  }
  try {
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const key = localStorage.key(i);
      if (key?.startsWith(prefix) && localStorage.getItem(key) === id) {
        localStorage.removeItem(key);
      }
    }
  } catch { /* memory fallback */ }
}
let replenishProductId = '';
let replenishQty = 10;
let statusMsg = '';
let activeTab: Tab = 'stock';
let loading = false;

function client() {
  return createApiClient({ baseUrl: API_BASE, getToken: () => null });
}



function storeId(): string {
  return (me?.storeId as string | undefined) || DEMO_STORE;
}

function setStatus(msg: string) {
  statusMsg = msg;
  render();
}





async function refresh() {
  const api = client();
  me = await api.me();
  const sid = storeId();
  store = await api.getStore(sid);
  products = await api.listStoreProducts(sid, q ? { q } : undefined);
  inventory = await api.listStoreInventory(sid);
  render();
}

function invFor(productId: string) {
  return inventory.find((i) => i.productId === productId);
}

function productName(productId: string): string {
  return products.find((p) => String(p.id) === productId)?.name ?? productId;
}

function render() {
  root!.innerHTML = `
    <main class="wrap">
      <h1>Faltu Supplier</h1>
      <p class="muted">Restock · ${escapeHtml(API_BASE)} · <code>pnpm mint-token supplier</code></p>

      <section class="card">
        <label>Supplier JWT</label>
        <textarea id="token" rows="2">${escapeHtml(token)}</textarea>
        <div class="row">
          <button type="button" id="save" ${loading ? 'disabled' : ''}>Save & load</button>
          <button type="button" id="reload" class="ghost" ${loading ? 'disabled' : ''}>Reload</button>
        </div>
        ${
          me
            ? `<p class="muted">role <span class="badge">${escapeHtml(me.role)}</span>
               store <code>${escapeHtml(storeId())}</code>
               ${store ? `· ${escapeHtml(store.name)}` : ''}</p>`
            : ''
        }
      </section>

      <nav class="tabs" style="display:flex;gap:.5rem;margin:1rem 0;flex-wrap:wrap">
        ${TABS.map((t) => `<button type="button" data-tab="${t}" class="${t === activeTab ? '' : 'ghost'}" style="padding:.4rem .8rem">${TAB_LABELS[t]}</button>`).join('')}
      </nav>

      ${activeTab === 'stock' ? renderStock() : ''}
      ${activeTab === 'replenish' ? renderReplenish() : ''}
      ${activeTab === 'orders' ? renderOrders() : ''}
      ${activeTab === 'pricing' ? renderPricing() : ''}
      ${activeTab === 'settlements' ? renderSettlements() : ''}
      ${activeTab === 'notifications' ? renderNotifications() : ''}

      <p class="status" role="status">${escapeHtml(statusMsg)}</p>
    </main>
  `;

  bindEvent(document.querySelector('#save'), 'click', () => {
    if (loading) return;
    token = (document.querySelector('#token') as HTMLTextAreaElement).value.trim();
    loading = true; render();
    void refresh()
      .then(() => loadSupply())
      .then(() => setStatus('Loaded'))
      .catch((e) => setStatus(String(e)))
      .finally(() => { loading = false; render(); });
  });
  bindEvent(document.querySelector('#reload'), 'click', () => {
    if (loading) return;
    loading = true; render();
    void refresh()
      .then(() => loadSupply())
      .then(() => setStatus('Reloaded'))
      .catch((e) => setStatus(String(e)))
      .finally(() => { loading = false; render(); });
  });
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      activeTab = (btn as HTMLElement).dataset['tab'] as Tab;
      render();
    });
  });
  document.querySelectorAll('[data-so]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      if (loading) return;
      const id = (btn as HTMLElement).dataset['so']!;
      const to = (btn as HTMLElement).dataset['soTo'] as 'ACCEPTED' | 'REJECTED' | 'FULFILLED';
      loading = true; render();
      void client()
        .transitionSupplyOrder(id, to)
        .then(() => refresh())
        .then(() => setStatus(`Supply order ${to}`))
        .catch((e) => setStatus(String(e)))
        .finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-restock]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      if (loading) return;
      const productId = (btn as HTMLElement).dataset['restock']!;
      const qty = Number((btn as HTMLElement).dataset['qty'] ?? '10');
      loading = true; render();
      void client()
        .restockInventory(storeId(), productId, qty)
        .then(() => refresh())
        .then(() => setStatus(`Restocked +${qty} ${short(productId)}`))
        .catch((e) => setStatus(String(e)))
        .finally(() => { loading = false; render(); });
    });
  });
  bindEvent(document.querySelector('#replen-product'), 'change', () => {
    replenishProductId = (document.querySelector('#replen-product') as HTMLSelectElement).value;
    render();
  });
  bindEvent(document.querySelector('#replen-qty'), 'input', () => {
    replenishQty = Number((document.querySelector('#replen-qty') as HTMLInputElement).value) || 1;
  });
  document.querySelectorAll('[data-receive], [data-receipt-retry]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      if (loading) return;
      const el = btn as HTMLElement;
      const requestId = el.dataset['receive'] ?? el.dataset['receiptRequest']!;
      const qty = Number(el.dataset['qty'] ?? '0');
      const retryId = el.dataset['receiptRetry'];
      const claimedQuantity = Number(el.dataset['claimed'] ?? '0');
      const generated = retryId ? null : stableReceiptId(requestId, qty, claimedQuantity);
      const receiptId = retryId ?? generated!.id;
      loading = true;
      render();
      void client()
        .receiveReplenishment({ requestId, quantity: qty, receiptId })
        .then(() => {
          clearReceiptId(requestId, receiptId, generated?.key);
          return loadReplenishments();
        })
        .then(() => setStatus(`Received ${qty} × ${short(requestId)}`))
        .catch(async (e) => {
          // Refresh exposes durable PENDING receipt IDs as explicit retry
          // actions. Never generate a new ID for the same failed operation.
          await loadReplenishments();
          setStatus(String(e));
        })
        .finally(() => { loading = false; render(); });
    });
  });
  bindEvent(document.querySelector('#raise-replenishment'), 'click', () => {
    if (loading) return;
    loading = true;
    render();
    void client()
      .createReplenishment({
        storeId: storeId(),
        productId: replenishProductId,
        quantity: replenishQty,
      })
      .then(() => loadReplenishments())
      .then(() => setStatus(`Requested ${replenishQty} × ${productName(replenishProductId)}`))
      .catch((e) => setStatus(String(e)))
      .finally(() => { loading = false; render(); });
  });
  bindEvent(document.querySelector('#search'), 'click', () => {
    if (loading) return;
    q = (document.querySelector('#q') as HTMLInputElement).value.trim();
    loading = true; render();
    void refresh()
      .then(() => loadSupply())
      .then(() => setStatus(q ? `Filter "${q}"` : 'All products'))
      .catch((e) => setStatus(String(e)))
      .finally(() => { loading = false; render(); });
  });
}

function renderStock() {
  return `
    <section class="card">
      <label>Search products</label>
      <div class="row">
        <input id="q" value="${escapeHtml(q)}" placeholder="name contains…" style="flex:1" />
        <button type="button" id="search" class="ghost" ${loading ? 'disabled' : ''}>Search</button>
      </div>
    </section>
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Catalog / stock (${products.length})</h2>
      <table>
        <thead><tr><th>Product</th><th>Price</th><th>Avail</th><th>Rsvd</th><th></th></tr></thead>
        <tbody>
          ${
            products.length
              ? products
                  .map((p) => {
                    const inv = invFor(String(p.id));
                    return `<tr>
              <td>${escapeHtml(p.name)}<br/><code class="muted">${short(String(p.id))}</code></td>
              <td>${p.pricePaisa}</td>
              <td>${inv?.available ?? 0}</td>
              <td>${inv?.reserved ?? 0}</td>
              <td class="row">
                <button type="button" data-restock="${p.id}" data-qty="10" ${loading ? 'disabled' : ''}>+10</button>
                <button type="button" class="ghost" data-restock="${p.id}" data-qty="50" ${loading ? 'disabled' : ''}>+50</button>
              </td>
            </tr>`;
                  })
                  .join('')
              : '<tr><td colspan="5" class="muted">No products</td></tr>'
          }
        </tbody>
      </table>
    </section>
  `;
}

function renderOrders() {
  return `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Supply orders (${supplyOrders.length})</h2>
      ${supplyUnavailable ? '<p class="muted" role="note">Supply endpoints unavailable on this API</p>' : ''}
      <table>
        <thead><tr><th>Order</th><th>Store</th><th>Gross</th><th>Commission</th><th>Net</th><th>Status</th><th></th></tr></thead>
        <tbody>
          ${
            supplyOrders.length
              ? supplyOrders
                  .map(
                    (o) => `<tr>
              <td><code>${short(o.id)}</code></td>
              <td><code>${short(o.storeId)}</code></td>
              <td>₹${(o.grossPaisa / 100).toFixed(2)}</td>
              <td>₹${(o.commissionPaisa / 100).toFixed(2)}</td>
              <td>₹${(o.netPaisa / 100).toFixed(2)}</td>
              <td><span class="badge">${o.status}</span></td>
              <td class="row">${
                o.status === 'CREATED'
                  ? `<button type="button" data-so="${o.id}" data-so-to="ACCEPTED" ${loading ? 'disabled' : ''}>Accept</button><button type="button" class="ghost" data-so="${o.id}" data-so-to="REJECTED" ${loading ? 'disabled' : ''}>Reject</button>`
                  : o.status === 'ACCEPTED'
                    ? `<button type="button" data-so="${o.id}" data-so-to="FULFILLED" ${loading ? 'disabled' : ''}>Fulfil</button>`
                    : '<span class="muted">—</span>'
              }</td>
            </tr>`,
                  )
                  .join('')
              : '<tr><td colspan="7" class="muted">No supply orders</td></tr>'
          }
        </tbody>
      </table>
    </section>
  `;
}

function renderPricing() {
  return `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Pricing (${products.length})</h2>
      <table>
        <thead><tr><th>Product</th><th>Price (Paisa)</th><th>₹</th></tr></thead>
        <tbody>
          ${
            products.length
              ? products.map((p) => `<tr>
              <td>${escapeHtml(p.name)}<br/><code class="muted">${short(String(p.id))}</code></td>
              <td>${p.pricePaisa}</td>
              <td>₹${(p.pricePaisa / 100).toFixed(2)}</td>
            </tr>`).join('')
              : '<tr><td colspan="3" class="muted">No products</td></tr>'
          }
        </tbody>
      </table>
    </section>
  `;
}

function renderSettlements() {
  return `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Settlements (${statements.length})</h2>
      <table>
        <thead><tr><th>Cycle</th><th>Gross</th><th>Commission</th><th>Deductions</th><th>Net</th><th>Status</th></tr></thead>
        <tbody>
          ${
            statements.length
              ? statements
                  .map(
                    (st) => `<tr>
              <td class="muted">${new Date(st.cycleStart).toLocaleDateString()} → ${new Date(st.cycleEnd).toLocaleDateString()}</td>
              <td>₹${(st.grossPaisa / 100).toFixed(2)}</td>
              <td>₹${(st.commissionPaisa / 100).toFixed(2)}</td>
              <td>₹${(st.deductionsPaisa / 100).toFixed(2)}</td>
              <td><strong>₹${(st.netPaisa / 100).toFixed(2)}</strong></td>
              <td><span class="badge">${st.status}</span></td>
            </tr>`,
                  )
                  .join('')
              : '<tr><td colspan="6" class="muted">No statements yet</td></tr>'
          }
        </tbody>
      </table>
    </section>
  `;
}

function renderNotifications() {
  return `
    <section class="card">
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:.4rem">
        <h2 style="margin:0;font-size:1rem">Notifications (${notifications.length})</h2>
        <button type="button" class="ghost" id="markall">Mark all read</button>
      </div>
      ${
        notifications.length
          ? notifications.map((n) => `<div class="card" style="margin-bottom:.5rem;padding:.6rem;${n.read ? '' : 'border-left:3px solid var(--color-accent)'}">
              <strong>${escapeHtml(n.title)}</strong> <span class="badge">${escapeHtml(n.type)}</span>
              ${n.read ? '' : ' <span class="badge status-info">unread</span>'}
              <p class="muted" style="margin:.3rem 0 0">${escapeHtml(n.body)}</p>
              <div class="row" style="justify-content:space-between;align-items:center;margin-top:.3rem">
                <p class="muted" style="margin:0;font-size:.8rem">${new Date(n.createdAt).toLocaleString()}</p>
                ${n.read ? '' : `<button type="button" class="ghost" data-markread="${n.id}">Mark read</button>`}
              </div>
            </div>`).join('')
          : '<p class="muted">No notifications</p>'
      }
    </section>
  `;
}

/** Receiving is the only writer of retail stock (ETERNAL_SPLIT supply). */
async function loadReplenishments() {
  try {
    replenishments = await client().listReplenishments({ storeId: storeId() });
  } catch {
    replenishments = [];
  }
  render();
}

function renderReplenish() {
  return `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Raise a replenishment request</h2>
      <div class="row">
        <select id="replen-product" style="flex:1">
          <option value="">Choose a product…</option>
          ${products.map((p) => `<option value="${p.id}" ${String(p.id) === replenishProductId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
        </select>
        <input id="replen-qty" type="number" min="1" value="${replenishQty}" style="width:5rem" />
        <button type="button" id="raise-replenishment" ${loading || !replenishProductId ? 'disabled' : ''}>Request</button>
      </div>
      <p class="muted" style="margin:.4rem 0 0">Receiving is the only writer of retail stock — use <strong>Receive</strong> to add inventory.</p>
    </section>
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Requests (${replenishments.length})</h2>
      <table>
        <thead><tr><th>Product</th><th>Qty</th><th>Status</th><th></th></tr></thead>
        <tbody>
          ${
            replenishments.length
              ? replenishments
                  .map((r) => `<tr>
              <td>${escapeHtml(productName(r.productId))}<br/><code class="muted">${short(r.productId)}</code></td>
              <td>${r.quantity}<br/><small class="muted">${r.receivedQuantity} received · ${r.pendingQuantity} pending</small></td>
              <td><span class="badge">${r.status}</span></td>
              <td class="row">${
                r.pendingReceipts.map((p) => `<button type="button" data-receipt-retry="${p.id}" data-receipt-request="${r.id}" data-qty="${p.quantity}" ${loading ? 'disabled' : ''}>Retry ${p.quantity}</button>`).join('') +
                (r.remainingQuantity > 0 ? `<button type="button" data-receive="${r.id}" data-qty="${r.remainingQuantity}" data-claimed="${r.quantity - r.remainingQuantity}" ${loading ? 'disabled' : ''}>Receive remaining ${r.remainingQuantity}</button>` : '') ||
                '<span class="muted">—</span>'
              }</td>
            </tr>`)
                  .join('')
              : '<tr><td colspan="4" class="muted">No requests</td></tr>'
          }
        </tbody>
      </table>
    </section>
  `;
}

async function loadSupply() {
  try {
    const [orders, stmts, notifs] = await Promise.all([
      client().listSupplyOrders(),
      client().listSupplierStatements(),
      client().listNotifications(),
    ]);
    supplyOrders = orders;
    statements = stmts;
    notifications = notifs;
    supplyUnavailable = false;
    render();
  } catch {
    supplyUnavailable = true;
    render();
  }
}

void restoreBrowserSession(API_BASE).then((restored) => {
  token = restored ?? '';
  render();
  if (token) {
    void refresh().catch((e) => setStatus(String(e)));
    void loadSupply();
    void loadReplenishments();
  }
});

// Dark mode default (ops app)
document.documentElement.classList.toggle(
  'dark',
  darkModeDefault({ load: () => { try { return localStorage.getItem('faltu_supplier_theme'); } catch { return null; } } }) === 'dark',
);

// Mark-read handlers
document.querySelectorAll('[data-markread]').forEach((btn) => {
  bindEvent(btn, 'click', () => {
    if (loading) return;
    const id = (btn as HTMLElement).dataset['markread']!;
    loading = true; render();
    void client()
      .markNotificationRead(id)
      .then(() => loadSupply())
      .then(() => { loading = false; render(); setStatus('Marked read'); })
      .catch((e) => { loading = false; render(); setStatus(String(e)); });
  });
});
document.querySelectorAll('#markall').forEach((btn) => {
  bindEvent(btn, 'click', () => {
    if (loading) return;
    loading = true; render();
    void client()
      .markAllNotificationsRead()
      .then(() => loadSupply())
      .then(() => { loading = false; render(); setStatus('All marked read'); })
      .catch((e) => { loading = false; render(); setStatus(String(e)); });
  });
});

// WebSocket push + auto-poll
const WS_URL = (import.meta.env.VITE_WS_URL as string | undefined) ?? 'ws://localhost:3001';
connectOpsSocket({
  url: WS_URL,
  getToken: () => token || null,
  onEvent: () => {
    if (token) {
      void refresh().catch(() => undefined);
      void loadSupply();
    }
  },
});
setInterval(() => {
  if (token) {
    void refresh().catch(() => undefined);
    void loadSupply();
  }
}, 120_000);
