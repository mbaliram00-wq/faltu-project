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
} from '@faltu/api-client';
import { darkModeDefault } from '@faltu/utils/ui';
import { connectOpsSocket } from '@faltu/utils/ws';
import '../../../packages/modules/web-tokens/tokens.css';
import '../../../packages/modules/web-tokens/components.css';
import './style.css';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';
const DEMO_STORE = '22222222-2222-4222-8222-222222222222';
const root = document.querySelector('#app');
if (!root) throw new Error('#app missing');

let token = (() => { try { return localStorage.getItem('faltu_manager_token') ?? ''; } catch { return ''; } })();
let me: AuthUser | null = null;
let orders: Order[] = [];
let products: StoreProduct[] = [];
let inventory: InventoryLevel[] = [];
let dispatchQueue: DispatchQueueItem[] = [];
let riderLoads: RiderLoad[] = [];
let statusFilter = '';
let statusMsg = '';

function client() {
  return createApiClient({ baseUrl: API_BASE, getToken: () => token || null });
}

function __boundHandlers() {
  return new WeakMap<EventTarget, Map<string, () => void>>();
}
const _bound = __boundHandlers();
/** Re-render rebinds listeners — dedupe per node+type so 30s polls don't stack handlers. */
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
  orders = await api.listOrders(statusFilter ? { status: statusFilter } : undefined);
  products = await api.listStoreProducts(sid);
  inventory = await api.listStoreInventory(sid);
  try {
    dispatchQueue = await api.listDispatchQueue();
  } catch {
    dispatchQueue = [];
  }
  try {
    riderLoads = await api.listDispatchLoads();
  } catch {
    riderLoads = [];
  }
  render();
}

function invFor(productId: string) {
  return inventory.find((i) => i.productId === productId);
}

function render() {
  root!.innerHTML = `
    <main class="wrap">
      <h1>Faltu Manager</h1>
      <p class="muted">Store control · ${escapeHtml(API_BASE)} · <code>pnpm mint-token manager</code></p>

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
                          ? `<button type="button" data-return="${o.id}">Returned</button>`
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
                  <button type="button" class="danger" data-cancel="${o.id}">Cancel</button>
                  <button type="button" class="ghost" data-events="${o.id}">Events</button>
                </td>
              </tr>`;
                    })
                    .join('')
                : '<tr><td colspan="5" class="muted">No orders</td></tr>'
            }
          </tbody>
        </table>
      </section>

      <section class="card">
        <h2 style="margin:0 0 .5rem;font-size:1rem">Rider loads (${riderLoads.length})</h2>
        <p class="muted" style="margin:0 0 .5rem"><code>GET /dispatch/loads</code> · load + km to store when GPS known</p>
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
          <button type="button" id="auto-assign" class="ghost" title="FIFO assign all PACKED">Auto-assign</button>
        </div>
        <p class="muted" style="margin:0 0 .5rem">PACKED / ASSIGNED · <code>GET /dispatch/queue</code></p>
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
                      ? `<button type="button" data-dispatch="${q.id}">Dispatch</button>`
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
      </section>

      <section class="card">
        <h2 style="margin:0 0 .6rem;font-size:1rem">Stock</h2>
        <table>
          <thead><tr><th>Product</th><th>Avail</th><th>Rsvd</th><th></th></tr></thead>
          <tbody>
            ${
              products.length
                ? products
                    .map((p) => {
                      const inv = invFor(String(p.id));
                      return `<tr>
                <td>${escapeHtml(p.name)}${(inv?.available ?? 0) <= 5 ? ' <span class="badge">low</span>' : ''}</td>
                <td>${inv?.available ?? 0}</td>
                <td>${inv?.reserved ?? 0}</td>
                <td><button type="button" data-restock="${p.id}">+10</button></td>
              </tr>`;
                    })
                    .join('')
                : '<tr><td colspan="4" class="muted">No products</td></tr>'
            }
          </tbody>
        </table>
      </section>

      <p class="status" role="status">${escapeHtml(statusMsg)}</p>
    </main>
  `;

on(document.querySelector('#save'), 'click', () => {
    token = (document.querySelector('#token') as HTMLTextAreaElement).value.trim();
    localStorage.setItem('faltu_manager_token', token);
    void refresh()
      .then(() => setStatus('Loaded'))
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#reload'), 'click', () => {
    void refresh()
      .then(() => setStatus('Reloaded'))
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#apply'), 'click', () => {
    statusFilter = (document.querySelector('#statusFilter') as HTMLInputElement).value.trim();
    void refresh().catch((e) => setStatus(String(e)));
  });
  document.querySelectorAll('[data-cancel]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['cancel']!;
      void client()
        .transitionOrderStatus(id, 'CANCELLED')
        .then(() => refresh())
        .then(() => setStatus(`Cancelled ${short(id)}`))
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-return]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['return']!;
      void client()
        .transitionOrderStatus(id, 'RETURNED')
        .then(() => refresh())
        .then(() => setStatus(`Returned ${short(id)} (stock released)`))
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-events]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['events']!;
      void client()
        .getOrderEvents(id)
        .then((ev) => setStatus(ev.map((e) => `${e.fromStatus}→${e.toStatus}`).join(' · ')))
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-restock]').forEach((btn) => {
    on(btn, 'click', () => {
      const productId = (btn as HTMLElement).dataset['restock']!;
      void client()
        .restockInventory(storeId(), productId, 10)
        .then(() => refresh())
        .then(() => setStatus(`Restocked ${short(productId)}`))
        .catch((e) => setStatus(String(e)));
    });
  });
on(document.querySelector('#auto-assign'), 'click', () => {
    void client()
      .autoAssignDispatch()
      .then((r) => refresh().then(() => r))
      .then((r) => setStatus(`Auto-assigned ${r.count} order(s)`))
      .catch((e) => setStatus(String(e)));
  });
  document.querySelectorAll('[data-dispatch]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['dispatch']!;
      void client()
        .assignDispatch(id)
        .then((a) => refresh().then(() => a))
        .then((a) =>
          setStatus(`Dispatched ${short(id)} · rider ${short(String(a.riderId ?? '—'))}`),
        )
        .catch((e) => setStatus(String(e)));
    });
  });
}

// S2.23 — dark mode default (ops app); stored 'light' override wins.
document.documentElement.classList.toggle(
  'dark',
  darkModeDefault({ load: () => { try { return localStorage.getItem('faltu_manager_theme'); } catch { return null; } } }) === 'dark',
);

render();
if (token) void refresh().catch((e) => setStatus(String(e)));
// Live push via ws-gateway (ops:orders); 120s poll stays as reconciliation.
// Module level: render() re-runs on every setStatus — one socket at module
// scope, not per render.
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
