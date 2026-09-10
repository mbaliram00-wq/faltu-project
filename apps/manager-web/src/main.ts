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
  type Payment,
  type ReturnRequest,
  type FeatureFlag,
  type PromoCode,
  type CityConfig,
} from '@faltu/api-client';
import { darkModeDefault, escapeHtml, short, bindEvent } from '@faltu/utils/ui';
import { connectOpsSocket } from '@faltu/utils/ws';
import '../../../packages/modules/web-tokens/tokens.css';
import '../../../packages/modules/web-tokens/components.css';
import './style.css';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';
const DEMO_STORE = '22222222-2222-4222-8222-222222222222';
const root = document.querySelector('#app');
if (!root) throw new Error('#app missing');

type Tab = 'orders' | 'dispatch' | 'stock' | 'payments' | 'returns' | 'config';

const TABS: { key: Tab; label: string }[] = [
  { key: 'orders', label: 'Orders' },
  { key: 'dispatch', label: 'Dispatch' },
  { key: 'stock', label: 'Stock' },
  { key: 'payments', label: 'Payments' },
  { key: 'returns', label: 'Returns' },
  { key: 'config', label: 'Config' },
];

let token = (() => { try { return localStorage.getItem('faltu_manager_token') ?? ''; } catch { return ''; } })();
let me: AuthUser | null = null;
let orders: Order[] = [];
let products: StoreProduct[] = [];
let inventory: InventoryLevel[] = [];
let dispatchQueue: DispatchQueueItem[] = [];
let riderLoads: RiderLoad[] = [];
let payments: Payment[] = [];
let returns: ReturnRequest[] = [];
let flags: FeatureFlag[] = [];
let promos: PromoCode[] = [];
let cities: CityConfig[] = [];
let statusFilter = '';
let statusMsg = '';
let activeTab: Tab = 'orders';
let loading = false;
let modalHtml = '';
let modalResolve: ((value: string | null) => void) | null = null;

function showModal(title: string, fields: { label: string; placeholder?: string; defaultValue?: string }[]): Promise<string | null> {
  return new Promise((resolve) => {
    modalResolve = resolve;
    modalHtml = `
      <div class="modal-overlay" style="position:fixed;inset:0;background:var(--color-scrim);display:flex;align-items:center;justify-content:center;z-index:9999">
        <div class="card" style="max-width:24rem;width:90%">
          <h3 style="margin:0 0 .6rem">${escapeHtml(title)}</h3>
          ${fields.map((f, i) => `
            <label>${escapeHtml(f.label)}</label>
            <input id="modal-field-${i}" value="${escapeHtml(f.defaultValue ?? '')}" placeholder="${escapeHtml(f.placeholder ?? '')}" />
          `).join('')}
          <div class="row" style="justify-content:flex-end;gap:.5rem;margin-top:.8rem">
            <button type="button" class="ghost" id="modal-cancel">Cancel</button>
            <button type="button" id="modal-ok">OK</button>
          </div>
        </div>
      </div>`;
    render();
    bindEvent(document.querySelector('#modal-cancel'), 'click', () => {
      modalHtml = '';
      modalResolve?.(null);
      render();
    });
    bindEvent(document.querySelector('#modal-ok'), 'click', () => {
      const values = fields.map((_, i) => (document.querySelector(`#modal-field-${i}`) as HTMLInputElement)?.value ?? '');
      modalHtml = '';
      modalResolve?.(values.join('\n'));
      render();
    });
  });
}

function dis() { return loading ? ' disabled' : ''; }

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





function invFor(productId: string) {
  return inventory.find((i) => i.productId === productId);
}

function switchTab(tab: Tab) {
  activeTab = tab;
  statusMsg = '';
  render();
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
  if (activeTab === 'payments') {
    try { payments = await api.listPayments(); } catch { payments = []; }
  } else if (activeTab === 'returns') {
    try { returns = await api.listReturnRequests(); } catch { returns = []; }
  } else if (activeTab === 'config') {
    try {
      [flags, promos, cities] = await Promise.all([api.listFlags(), api.listPromos({ includeDisabled: true }), api.listCities()]);
    } catch { flags = []; promos = []; cities = []; }
  }
  render();
}

async function refreshTab() {
  const api = client();
  try {
    if (activeTab === 'payments') payments = await api.listPayments();
    else if (activeTab === 'returns') returns = await api.listReturnRequests();
    else if (activeTab === 'config') {
      [flags, promos, cities] = await Promise.all([api.listFlags(), api.listPromos({ includeDisabled: true }), api.listCities()]);
    }
  } catch {}
  render();
}

function renderTabBar(): string {
  return `<div class="row" style="margin:0 0 .8rem;gap:.4rem;flex-wrap:wrap">
    ${TABS.map((t) =>
      `<button type="button" class="${t.key === activeTab ? '' : 'ghost'}" data-tab="${t.key}">${t.label}</button>`
    ).join('')}
  </div>`;
}

function renderOrders(): string {
  return `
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
                        ? `<button type="button" data-return="${o.id}"${dis()}>Returned</button>`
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
                  <button type="button" class="danger" data-cancel="${o.id}"${dis()}>Cancel</button>
                   <button type="button" class="ghost" data-events="${o.id}"${dis()}>Events</button>
                </td>
              </tr>`;
                  })
                  .join('')
              : '<tr><td colspan="5" class="muted">No orders</td></tr>'
          }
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
        <button type="button" id="auto-assign" class="ghost"${dis()}>Auto-assign</button>
      </div>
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
                      ? `<button type="button" data-dispatch="${q.id}"${dis()}>Dispatch</button>`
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
    </section>`;
}

function renderStock(): string {
  return `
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
                <td><button type="button" data-restock="${p.id}"${dis()}>+10</button></td>
              </tr>`;
                  })
                  .join('')
              : '<tr><td colspan="4" class="muted">No products</td></tr>'
          }
        </tbody>
      </table>
    </section>`;
}

function renderPayments(): string {
  return `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Payments (${payments.length})</h2>
      <table>
        <thead><tr><th>Id</th><th>Order</th><th>Amount</th><th>Status</th><th>Gateway Tx</th><th></th></tr></thead>
        <tbody>
          ${
            payments.length
              ? payments
                  .map((p) => {
                    const hasGw = p.gatewayTxId && p.gatewayTxId.length > 0;
                    return `<tr>
                <td><code>${short(p.id)}</code></td>
                <td><code>${short(p.orderId)}</code></td>
                <td>${p.amountPaisa}</td>
                <td><span class="badge">${escapeHtml(p.status)}</span></td>
                <td class="muted">${hasGw ? escapeHtml(p.gatewayTxId!) : '—'}</td>
                <td>${
                  p.status === 'PENDING' && !hasGw
                    ? `<button type="button" data-confirm="${p.id}"${dis()}>Confirm</button>`
                    : ''
                }</td>
              </tr>`;
                  })
                  .join('')
              : '<tr><td colspan="6" class="muted">No payments</td></tr>'
          }
        </tbody>
      </table>
    </section>`;
}

function renderReturns(): string {
  return `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Returns (${returns.length})</h2>
      <table>
        <thead><tr><th>Id</th><th>Order</th><th>Buyer</th><th>Reason</th><th>Status</th><th></th></tr></thead>
        <tbody>
          ${
            returns.length
              ? returns
                  .map((r) => {
                    const canInspect = r.status === 'PENDING' && r.verified === null;
                    const canResolve = r.status === 'PENDING' && r.verified === true;
                    return `<tr>
                <td><code>${short(r.id)}</code></td>
                <td><code>${short(r.orderId)}</code></td>
                <td class="muted">${short(r.buyerId)}</td>
                <td><span class="badge">${escapeHtml(r.reasonCode)}</span></td>
                <td><span class="badge">${escapeHtml(r.status)}</span></td>
                <td class="row">
                  ${canInspect ? `<button type="button" data-inspect-approve="${r.id}"${dis()}>Approve</button>
                    <button type="button" class="danger" data-inspect-reject="${r.id}"${dis()}>Reject</button>` : ''}
                  ${canResolve ? `<button type="button" data-resolve-refund="${r.id}"${dis()}>Refund</button>
                    <button type="button" data-resolve-reject="${r.id}"${dis()}>Reject</button>` : ''}
                </td>
              </tr>`;
                  })
                  .join('')
              : '<tr><td colspan="6" class="muted">No return requests</td></tr>'
          }
        </tbody>
      </table>
    </section>`;
}

function renderConfig(): string {
  return `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Feature flags (${flags.length})</h2>
      <table>
        <thead><tr><th>Key</th><th>Description</th><th>Enabled</th><th>Kill switch</th></tr></thead>
        <tbody>
          ${
            flags.length
              ? flags.map((f) => `<tr>
                  <td><code>${escapeHtml(f.key)}</code></td>
                  <td class="muted">${escapeHtml(f.description)}</td>
                  <td>${f.enabled ? '<span class="badge">on</span>' : '<span class="badge">off</span>'}</td>
                  <td>${f.killSwitch ? '<span class="badge danger">KILLED</span>' : '—'}</td>
                </tr>`).join('')
              : '<tr><td colspan="4" class="muted">No flags</td></tr>'
          }
        </tbody>
      </table>
    </section>
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Promos (${promos.length})</h2>
      <table>
        <thead><tr><th>Code</th><th>Kind</th><th>Discount</th><th>Min subtotal</th><th>Enabled</th></tr></thead>
        <tbody>
          ${
            promos.length
              ? promos.map((p) => `<tr>
                  <td><code>${escapeHtml(p.code)}</code></td>
                  <td class="muted">${escapeHtml(p.kind)}</td>
                  <td>${p.discountPaisa > 0 ? `${p.discountPaisa}p` : (p.discountPercent ?? 0) > 0 ? `${p.discountPercent}%` : '—'}</td>
                  <td>${p.minSubtotalPaisa}</td>
                  <td>${p.enabled ? '<span class="badge">on</span>' : '<span class="badge">off</span>'}</td>
                </tr>`).join('')
              : '<tr><td colspan="5" class="muted">No promos</td></tr>'
          }
        </tbody>
      </table>
    </section>
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Cities (${cities.length})</h2>
      <table>
        <thead><tr><th>Slug</th><th>Name</th><th>Fee</th><th>Free above</th><th>SLA</th><th>Hours</th></tr></thead>
        <tbody>
          ${
            cities.length
              ? cities.map((c) => `<tr>
                  <td><code>${escapeHtml(c.slug)}</code></td>
                  <td class="muted">${escapeHtml(c.name)}</td>
                  <td>${c.deliveryFeePaisa}p</td>
                  <td>${c.freeDeliveryAbovePaisa}p</td>
                  <td>${c.slaMinutes}m</td>
                  <td class="muted">${escapeHtml(c.openLocal)}–${escapeHtml(c.closeLocal)}</td>
                </tr>`).join('')
              : '<tr><td colspan="6" class="muted">No cities</td></tr>'
          }
        </tbody>
      </table>
    </section>`;
}

function renderTabContent(): string {
  switch (activeTab) {
    case 'orders': return renderOrders();
    case 'dispatch': return renderDispatch();
    case 'stock': return renderStock();
    case 'payments': return renderPayments();
    case 'returns': return renderReturns();
    case 'config': return renderConfig();
  }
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

      ${renderTabBar()}
      ${renderTabContent()}

      <p class="status" role="status">${escapeHtml(statusMsg)}</p>
    </main>
    ${modalHtml}
  `;

  bindEvent(document.querySelector('#save'), 'click', () => {
    token = (document.querySelector('#token') as HTMLTextAreaElement).value.trim();
    localStorage.setItem('faltu_manager_token', token);
    loading = true;
    void refresh()
      .then(() => setStatus('Loaded'))
      .catch((e) => setStatus(String(e)))
      .finally(() => { loading = false; });
  });
  bindEvent(document.querySelector('#reload'), 'click', () => {
    loading = true;
    void refresh()
      .then(() => setStatus('Reloaded'))
      .catch((e) => setStatus(String(e)))
      .finally(() => { loading = false; });
  });
  bindEvent(document.querySelector('#apply'), 'click', () => {
    statusFilter = (document.querySelector('#statusFilter') as HTMLInputElement).value.trim();
    void refresh().catch((e) => setStatus(String(e)));
  });
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      switchTab((btn as HTMLElement).dataset['tab'] as Tab);
    });
  });
  document.querySelectorAll('[data-cancel]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['cancel']!;
      loading = true;
      void client().transitionOrderStatus(id, 'CANCELLED').then(() => refresh())
        .then(() => setStatus(`Cancelled ${short(id)}`))
        .catch((e) => setStatus(String(e)))
        .finally(() => { loading = false; });
    });
  });
  document.querySelectorAll('[data-return]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['return']!;
      loading = true;
      void client().transitionOrderStatus(id, 'RETURNED').then(() => refresh())
        .then(() => setStatus(`Returned ${short(id)} (stock released)`))
        .catch((e) => setStatus(String(e)))
        .finally(() => { loading = false; });
    });
  });
  document.querySelectorAll('[data-events]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['events']!;
      loading = true;
      void client().getOrderEvents(id)
        .then((ev) => setStatus(ev.map((e) => `${e.fromStatus}→${e.toStatus}`).join(' · ')))
        .catch((e) => setStatus(String(e)))
        .finally(() => { loading = false; });
    });
  });
  document.querySelectorAll('[data-restock]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const productId = (btn as HTMLElement).dataset['restock']!;
      loading = true;
      void client().restockInventory(storeId(), productId, 10).then(() => refresh())
        .then(() => setStatus(`Restocked ${short(productId)}`))
        .catch((e) => setStatus(String(e)))
        .finally(() => { loading = false; });
    });
  });
  bindEvent(document.querySelector('#auto-assign'), 'click', () => {
    loading = true;
    void client().autoAssignDispatch().then((r) => refresh().then(() => r))
      .then((r) => setStatus(`Auto-assigned ${r.count} order(s)`))
      .catch((e) => setStatus(String(e)))
      .finally(() => { loading = false; });
  });
  document.querySelectorAll('[data-dispatch]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['dispatch']!;
      loading = true;
      void client().assignDispatch(id).then((a) => refresh().then(() => a))
        .then((a) => setStatus(`Dispatched ${short(id)} · rider ${short(String(a.riderId ?? '—'))}`))
        .catch((e) => setStatus(String(e)))
        .finally(() => { loading = false; });
    });
  });
  document.querySelectorAll('[data-confirm]').forEach((btn) => {
    bindEvent(btn, 'click', async () => {
      const id = (btn as HTMLElement).dataset['confirm']!;
      const gwTx = await showModal('Gateway transaction ID', [{ label: 'Gateway Tx ID', placeholder: 'txn_...' }]);
      if (!gwTx) return;
      loading = true;
      void client().confirmPayment(id, gwTx).then(() => refreshTab())
        .then(() => setStatus(`Confirmed payment ${short(id)}`))
        .catch((e) => setStatus(String(e)))
        .finally(() => { loading = false; });
    });
  });
  document.querySelectorAll('[data-inspect-approve]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['inspectApprove']!;
      loading = true;
      void client().inspectReturnRequest(id, { verified: true }).then(() => refreshTab())
        .then(() => setStatus(`Approved return ${short(id)}`))
        .catch((e) => setStatus(String(e)))
        .finally(() => { loading = false; });
    });
  });
  document.querySelectorAll('[data-inspect-reject]').forEach((btn) => {
    bindEvent(btn, 'click', async () => {
      const id = (btn as HTMLElement).dataset['inspectReject']!;
      const notes = await showModal('Rejection notes', [{ label: 'Notes', placeholder: 'Reason for rejection' }]);
      if (notes === null) return;
      loading = true;
      void client().inspectReturnRequest(id, { verified: false, notes }).then(() => refreshTab())
        .then(() => setStatus(`Rejected return ${short(id)}`))
        .catch((e) => setStatus(String(e)))
        .finally(() => { loading = false; });
    });
  });
  document.querySelectorAll('[data-resolve-refund]').forEach((btn) => {
    bindEvent(btn, 'click', async () => {
      const id = (btn as HTMLElement).dataset['resolveRefund']!;
      const amt = await showModal('Refund amount', [{ label: 'Amount (paisa)', placeholder: 'e.g. 5000' }]);
      if (!amt) return;
      const amount = Number(amt);
      loading = true;
      void client().resolveReturnRequest(id, { type: 'REFUND', amountPaisa: amount })
        .then(() => refreshTab()).then(() => setStatus(`Refunded return ${short(id)}`))
        .catch((e) => setStatus(String(e)))
        .finally(() => { loading = false; });
    });
  });
  document.querySelectorAll('[data-resolve-reject]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['resolveReject']!;
      loading = true;
      void client().resolveReturnRequest(id, { type: 'REJECTED' }).then(() => refreshTab())
        .then(() => setStatus(`Rejected return ${short(id)}`))
        .catch((e) => setStatus(String(e)))
        .finally(() => { loading = false; });
    });
  });
}

// Dark mode default (ops app); stored 'light' override wins.
document.documentElement.classList.toggle(
  'dark',
  darkModeDefault({ load: () => { try { return localStorage.getItem('faltu_manager_theme'); } catch { return null; } } }) === 'dark',
);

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
