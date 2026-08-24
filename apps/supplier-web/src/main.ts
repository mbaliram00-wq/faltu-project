/**
 * Supplier restock UI — Stage 1.
 * JWT: pnpm mint-token supplier
 */
import {
  createApiClient,
  type AuthUser,
  type InventoryLevel,
  type Store,
  type StoreProduct,
} from '@faltu/api-client';
import '../../../packages/modules/web-tokens/tokens.css';
import '../../../packages/modules/web-tokens/components.css';
import './style.css';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';
const DEMO_STORE = '22222222-2222-4222-8222-222222222222';
const root = document.querySelector('#app');
if (!root) throw new Error('#app missing');

let token = (() => { try { return localStorage.getItem('faltu_supplier_token') ?? ''; } catch { return ''; } })();
let me: AuthUser | null = null;
let store: Store | null = null;
let products: StoreProduct[] = [];
let inventory: InventoryLevel[] = [];
let q = '';
let supplyOrders: { id: string; storeId: string; status: string; grossPaisa: number; commissionPaisa: number; netPaisa: number; createdAt: string }[] = [];
let statements: { id: string; cycleStart: string; cycleEnd: string; grossPaisa: number; commissionPaisa: number; deductionsPaisa: number; netPaisa: number; status: string }[] = [];
/** Prototype-only supply endpoints 404 when ENABLE_PROTOTYPES=false — surface once instead of silent empties. */
let supplyUnavailable = false;
let statusMsg = '';

function client() {
  return createApiClient({ baseUrl: API_BASE, getToken: () => token || null });
}

function __boundHandlers() {
  return new WeakMap<EventTarget, Map<string, () => void>>();
}
const _bound = __boundHandlers();
/** Re-render rebinds listeners — dedupe per node+type so repeated renders don't stack handlers. */
function on(el: EventTarget | null, type: string, fn: () => void) {
  if (!el) return;
  const m = _bound.get(el) ?? new Map();
  const prev = m.get(type);
  if (prev) el.removeEventListener(type, prev);
  el.addEventListener(type, fn);
  m.set(type, fn);
  _bound.set(el, m);
}

function storeId(): string {
  return (me?.storeId as string | undefined) || DEMO_STORE;
}

function setStatus(msg: string) {
  statusMsg = msg;
  render();
}

function short(id: string) {
  return id.slice(0, 8);
}

function escapeHtml(s: string) {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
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

function render() {
  root!.innerHTML = `
    <main class="wrap">
      <h1>Faltu Supplier</h1>
      <p class="muted">Restock · ${escapeHtml(API_BASE)} · <code>pnpm mint-token supplier</code></p>

      <section class="card">
        <label>Supplier JWT</label>
        <textarea id="token" rows="2">${escapeHtml(token)}</textarea>
        <div class="row">
          <button type="button" id="save">Save & load</button>
          <button type="button" id="reload" class="ghost">Reload</button>
        </div>
        ${
          me
            ? `<p class="muted">role <span class="badge">${escapeHtml(me.role)}</span>
               store <code>${escapeHtml(storeId())}</code>
               ${store ? `· ${escapeHtml(store.name)}` : ''}</p>`
            : ''
        }
      </section>

      <section class="card">
        <h2 style="margin:0 0 .6rem;font-size:1rem">Supply orders (${supplyOrders.length})</h2>
        ${supplyUnavailable ? '<p class="muted" role="note">Supply endpoints need ENABLE_PROTOTYPES=true on the API</p>' : ''}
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
                    ? `<button type="button" data-so="${o.id}" data-so-to="ACCEPTED">Accept</button><button type="button" class="ghost" data-so="${o.id}" data-so-to="REJECTED">Reject</button>`
                    : o.status === 'ACCEPTED'
                      ? `<button type="button" data-so="${o.id}" data-so-to="FULFILLED">Fulfil</button>`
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

      <section class="card">
        <label>Search products</label>
        <div class="row">
          <input id="q" value="${escapeHtml(q)}" placeholder="name contains…" style="flex:1" />
          <button type="button" id="search" class="ghost">Search</button>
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
                  <button type="button" data-restock="${p.id}" data-qty="10">+10</button>
                  <button type="button" class="ghost" data-restock="${p.id}" data-qty="50">+50</button>
                </td>
              </tr>`;
                    })
                    .join('')
                : '<tr><td colspan="5" class="muted">No products</td></tr>'
            }
          </tbody>
        </table>
      </section>

      <p class="status" role="status">${escapeHtml(statusMsg)}</p>
    </main>
  `;

on(document.querySelector('#save'), 'click', () => {
    token = (document.querySelector('#token') as HTMLTextAreaElement).value.trim();
    localStorage.setItem('faltu_supplier_token', token);
    void refresh()
      .then(() => loadSupply())
      .then(() => setStatus('Loaded'))
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#reload'), 'click', () => {
    void refresh()
      .then(() => loadSupply())
      .then(() => setStatus('Reloaded'))
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#search'), 'click', () => {
    q = (document.querySelector('#q') as HTMLInputElement).value.trim();
    void refresh()
      .then(() => loadSupply())
      .then(() => setStatus(q ? `Filter “${q}”` : 'All products'))
      .catch((e) => setStatus(String(e)));
  });
  document.querySelectorAll('[data-so]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['so']!;
      const to = (btn as HTMLElement).dataset['soTo'] as 'ACCEPTED' | 'REJECTED' | 'FULFILLED';
      void client()
        .transitionSupplyOrder(id, to)
        .then(() => refresh())
        .then(() => setStatus(`Supply order ${to}`))
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-restock]').forEach((btn) => {
    on(btn, 'click', () => {
      const productId = (btn as HTMLElement).dataset['restock']!;
      const qty = Number((btn as HTMLElement).dataset['qty'] ?? '10');
      void client()
        .restockInventory(storeId(), productId, qty)
        .then(() => refresh())
        .then(() => setStatus(`Restocked +${qty} ${short(productId)}`))
        .catch((e) => setStatus(String(e)));
    });
  });
}

async function loadSupply() {
  try {
    const [orders, stmts] = await Promise.all([
      client().listSupplyOrders(),
      client().listSupplierStatements(),
    ]);
    supplyOrders = orders;
    statements = stmts;
    supplyUnavailable = false;
    render();
  } catch {
    // 404 when ENABLE_PROTOTYPES=false (or supplier-role token missing); catalog still works
    supplyUnavailable = true;
    render();
  }
}

render();
if (token) {
  void refresh().catch((e) => setStatus(String(e)));
  void loadSupply();
}
