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
import './style.css';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';
const DEMO_STORE = '22222222-2222-4222-8222-222222222222';
const root = document.querySelector('#app');
if (!root) throw new Error('#app missing');

let token = localStorage.getItem('werone_supplier_token') ?? '';
let me: AuthUser | null = null;
let store: Store | null = null;
let products: StoreProduct[] = [];
let inventory: InventoryLevel[] = [];
let q = '';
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
      <h1>WerOne Supplier</h1>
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
    localStorage.setItem('werone_supplier_token', token);
    void refresh()
      .then(() => setStatus('Loaded'))
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#reload'), 'click', () => {
    void refresh()
      .then(() => setStatus('Reloaded'))
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#search'), 'click', () => {
    q = (document.querySelector('#q') as HTMLInputElement).value.trim();
    void refresh()
      .then(() => setStatus(q ? `Filter “${q}”` : 'All products'))
      .catch((e) => setStatus(String(e)));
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

render();
if (token) void refresh().catch((e) => setStatus(String(e)));
