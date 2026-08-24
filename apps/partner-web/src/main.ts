/**
 * Partner dark-store UI — Stage 1.
 * JWT: pnpm mint-token partner  (includes storeId)
 * Assign uses POST /dispatch/assign (DispatchAssignment + order ASSIGNED).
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
} from '@faltu/api-client';
import { connectOpsSocket } from '@faltu/utils/ws';
import '../../../packages/modules/web-tokens/tokens.css';
import '../../../packages/modules/web-tokens/components.css';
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

function evidenceThumb(r: ReturnRequest | undefined): string {
  if (!r || !r.evidenceUrls.length) return '';
  return r.evidenceUrls
    .map(
      (u) =>
        `<a href="${escapeHtml(u)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(r.reasonCode)} — ${escapeHtml(r.description ?? '')}"><img src="${escapeHtml(u)}" alt="return evidence" style="width:2rem;height:2rem;object-fit:cover;border-radius:4px;vertical-align:middle;margin-right:.4rem" /></a>`,
    )
    .join('');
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
  orders = await api.listOrders(buyerFilter ? { buyerId: buyerFilter } : undefined);
  // /returns list is ops-only (admin/support); partners always get 403
  if (me && ['admin', 'support'].includes(me.role)) {
    try {
      const returns = await api.listReturnRequests({ limit: 200 });
      returnsById = new Map(returns.map((r) => [r.orderId, r]));
    } catch {
      returnsById = new Map();
    }
  }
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

function invFor(productId: string): InventoryLevel | undefined {
  return inventory.find((i) => i.productId === productId);
}

function render() {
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
        ${
          me
            ? `<p class="muted">role <span class="badge">${escapeHtml(me.role)}</span>
               store <code>${escapeHtml(String(me.storeId ?? storeId()))}</code></p>`
            : ''
        }
      </section>

      <section class="card">
        <h2 style="margin:0 0 .6rem;font-size:1rem">Store orders (${orders.length})${buyerFilter ? ` · buyer <code>${short(buyerFilter)}</code>` : ''}</h2>
        <p style="margin:0 0 .6rem">
          <input id="buyerFilter" value="${escapeHtml(buyerFilter)}" placeholder="buyer id (empty = all)" style="min-width:14rem" />
          <button type="button" class="ghost" id="applyBuyer">Filter</button>
        </p>
        <table>
          <thead><tr><th>Id</th><th>Status</th><th>Items</th><th>Total</th><th></th></tr></thead>
          <tbody>
            ${
              orders.length
                ? orders
                    .map(
                      (o) => {
                        const subCount = (o.items ?? []).filter((it) => it.substituteOfProductId).length;
                        const lines = (o.items ?? [])
                          .map((it) => {
                            const p = products.find((x) => x.id === it.productId);
                            const name = String(p?.name ?? short(it.productId));
                            return `${it.quantity}× ${name}${it.substituteOfProductId ? ' ⇄' : ''}`;
                          })
                          .join(' · ');
                        return `
              <tr>
                <td><code title="${o.id}">${short(String(o.id))}</code></td>
                <td><span class="badge">${escapeHtml(String(o.status))}</span>${
                  subCount > 0 ? ` <span class="badge" title="Picker substituted during packing">${subCount} substituted</span>` : ''
                }</td>
                <td class="muted" style="max-width:24rem">${escapeHtml(lines || '—')}${o.deliveryNote ? ` · <span title="delivery note">“${escapeHtml(String(o.deliveryNote).slice(0, 30))}”</span>` : ''}</td>
                <td>${o.totalPaisa ?? '—'}</td>
                <td class="row">
                  ${
                    o.status === 'PAYMENT_CONFIRMED'
                      ? `<button type="button" data-accept="${o.id}">Accept</button>`
                      : ''
                  }
                  ${
                    o.status === 'STORE_ACCEPTED' || o.status === 'PACKED'
                      ? `<button type="button" class="ghost" data-assign="${o.id}">Assign</button>`
                      : ''
                  }
                  ${
                    o.status === 'RETURN_REQUESTED'
                      ? `${evidenceThumb(returnsById.get(String(o.id)))}
                         <button type="button" data-complete-return="${o.id}">Complete return</button>`
                      : ''
                  }
                </td>
              </tr>`;
                      },
                    )
                    .join('')
                : '<tr><td colspan="5" class="muted">No store orders</td></tr>'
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
        <p class="muted" style="margin:0 0 .5rem">PACKED / ASSIGNED from <code>GET /dispatch/queue</code></p>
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
                      const canAssign = String(q.status) === 'PACKED';
                      return `
              <tr>
                <td><code>${short(String(q.id))}</code></td>
                <td><span class="badge">${escapeHtml(String(q.status))}</span></td>
                <td class="muted">${escapeHtml(rider)}</td>
                <td>
                  ${
                    canAssign
                      ? `<button type="button" data-dispatch="${q.id}">Dispatch</button>
                         <button type="button" class="ghost" data-offer="${q.id}">Offer</button>`
                      : q.assignment
                        ? `<span class="badge">assigned</span>`
                        : ''
                  }
                </td>
              </tr>`;
                    })
                    .join('')
                : '<tr><td colspan="4" class="muted">Empty (pack orders first)</td></tr>'
            }
          </tbody>
        </table>
      </section>

      <section class="card">
        <h2 style="margin:0 0 .6rem;font-size:1rem">Inventory / restock</h2>
        <table>
          <thead><tr><th>Product</th><th>Avail</th><th>Reserved</th><th></th></tr></thead>
          <tbody>
            ${
              products.length
                ? products
                    .map((p) => {
                      const inv = invFor(String(p.id));
                      return `
              <tr>
                <td>${escapeHtml(p.name)}<br/><code class="muted">${short(String(p.id))}</code></td>
                <td>${inv?.available ?? 0}${(inv?.available ?? 0) <= LOW_STOCK_QTY ? ' <span class="badge" title="at or below restock trigger">low</span>' : ''}</td>
                <td>${inv?.reserved ?? 0}</td>
                <td>
                  <button type="button" data-restock="${p.id}">+10</button>
                </td>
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
    localStorage.setItem('faltu_partner_token', token);
    void refresh()
      .then(() => setStatus('Loaded'))
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#reload'), 'click', () => {
    void refresh()
      .then(() => setStatus('Reloaded'))
      .catch((e) => setStatus(String(e)));
  });
  document.querySelectorAll('[data-accept]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['accept']!;
      void client()
        .transitionOrderStatus(id, 'STORE_ACCEPTED')
        .then(() => refresh())
        .then(() => setStatus(`Accepted ${short(id)}`))
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-complete-return]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['completeReturn']!;
      void client()
        .completeOrderReturn(id)
        .then((o) => {
          const refund =
            o.refund?.paymentStatus === 'REFUNDED'
              ? ` · refunded ${o.refund.amountPaisa}p`
              : '';
          return refresh().then(() =>
            setStatus(`Return complete ${short(id)} · ${o.status}${refund}`),
          );
        })
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-assign]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['assign']!;
      void (async () => {
        const api = client();
        let o = await api.getOrder(id);
        // walk prep → PACKED, then dispatch assign (creates DispatchAssignment + ASSIGNED)
        for (const s of ['PICKING', 'PACKED'] as const) {
          if (o.status === 'PACKED' || o.status === 'ASSIGNED') break;
          try {
            o = await api.transitionOrderStatus(id, s);
          } catch {
            /* skip illegal edge */
          }
        }
        if (String(o.status) === 'PACKED' || String(o.status) === 'ASSIGNED') {
          const a = await api.assignDispatch(id);
          await refresh();
          setStatus(`Dispatched · rider ${short(String(a.riderId ?? '—'))}`);
          return;
        }
        await refresh();
        setStatus(`Cannot dispatch from ${String(o.status)}`);
      })().catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-restock]').forEach((btn) => {
    on(btn, 'click', () => {
      const productId = (btn as HTMLElement).dataset['restock']!;
      void client()
        .restockInventory(storeId(), productId, 10)
        .then(() => refresh())
        .then(() => setStatus(`Restocked +10 ${short(productId)}`))
        .catch((e) => setStatus(String(e)));
    });
  });
on(document.querySelector('#applyBuyer'), 'click', () => {
    const input = document.querySelector('#buyerFilter') as HTMLInputElement | null;
    buyerFilter = input?.value.trim() ?? '';
    void refresh()
      .then(() => setStatus(buyerFilter ? `Orders for buyer ${short(buyerFilter)}` : 'All store orders'))
      .catch((e) => setStatus(String(e)));
  });
  on(document.querySelector('#auto-assign'), 'click', () => {
    void client()
      .autoAssignDispatch()
      .then((r) => refresh().then(() => r))
      .then((r) => setStatus(`Auto-assigned ${r.count} order(s)`))
      .catch((e) => setStatus(String(e)));
  });
  document.querySelectorAll('[data-offer]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['offer']!;
      void client()
        .createDispatchOffers(id)
        .then((r) => refresh().then(() => r))
        .then((r) => setStatus(`Offered ${short(id)} to ${r.count} rider(s) — they must accept`))
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-dispatch]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['dispatch']!;
      void client()
        .assignDispatch(id)
        .then((a) => refresh().then(() => a))
        .then((a) => setStatus(`Dispatched ${short(id)} · rider ${short(String(a.riderId ?? '—'))}`))
        .catch((e) => setStatus(String(e)));
    });
  });
}

render();
if (token) void refresh().catch((e) => setStatus(String(e)));
// Live push via ws-gateway (ops:orders); 120s poll stays as reconciliation.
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
