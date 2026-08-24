/**
 * Support CS UI — Stage 1.
 * JWT: pnpm mint-token support
 */
import {
  createApiClient,
  type AuthUser,
  type Order,
  type OrderEvent,
  type Payment,
  type Notification,
  type DispatchQueueItem,
  type RiderLoad,
  type ReturnRequest,
  type WelfareAccrual,
} from '@faltu/api-client';
import { connectOpsSocket } from '@faltu/utils/ws';
import '../../../packages/modules/web-tokens/tokens.css';
import '../../../packages/modules/web-tokens/components.css';
import './style.css';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';
const DEMO_RIDER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const root = document.querySelector('#app');
if (!root) throw new Error('#app missing');

let token = (() => { try { return localStorage.getItem('faltu_support_token') ?? ''; } catch { return ''; } })();
let me: AuthUser | null = null;
let orderIdInput = '';
let order: Order | null = null;
let events: OrderEvent[] = [];
let payment: Payment | null = null;
let advice: { score: number; verdict: string; triggeredRules: string[] } | null = null;
let recent: Order[] = [];
let buyerFilter = '';
let notifications: Notification[] = [];
let riderIdInput = DEMO_RIDER;
let riderJobs: DispatchQueueItem[] = [];
let riderLoads: RiderLoad[] = [];
let welfare: { riderId: string; totalRides: number; totalPaisa: number; quarters: { quarter: string; rides: number; feePaisa: number }[]; rows: WelfareAccrual[] } | null = null;
let welfareRiderId = '';
let returns: ReturnRequest[] = [];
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

function setStatus(msg: string) {
  statusMsg = msg;
  render();
}

function welfareHtml(
  w: { riderId: string; totalRides: number; totalPaisa: number; quarters: { quarter: string; rides: number; feePaisa: number }[]; rows: WelfareAccrual[] },
) {
  return `
    <p style="margin:.5rem 0 .25rem"><b>${escapeHtml(w.riderId)}</b> · ${w.totalRides} rides · ₹${(w.totalPaisa / 100).toFixed(2)} total welfare</p>
    <table style="margin:.25rem 0 .5rem">
      <tr><th>Quarter</th><th>Rides</th><th>Fee</th></tr>
      ${w.quarters
        .map(
          (q) => `<tr><td>${escapeHtml(q.quarter)}</td><td>${q.rides}</td><td>₹${(q.feePaisa / 100).toFixed(2)}</td></tr>`,
        )
        .join('')}
    </table>
    <p class="muted" style="margin:0 0 .25rem">Latest ${w.rows.length} accrual rows</p>
    <table>
      <tr><th>Quarter</th><th>Ride</th><th>Fee</th><th>State</th></tr>
      ${w.rows
        .slice(0, 12)
        .map(
          (r) =>
            `<tr><td>${escapeHtml(r.quarter)}</td><td><code>${short(r.orderId)}</code></td><td>₹${(r.feePaisa / 100).toFixed(2)}</td><td>${escapeHtml(r.state)}</td></tr>`,
        )
        .join('')}
    </table>`;
}

function short(id: string) {
  return id.slice(0, 8);
}

function fmtWindow(ms: number): string {
  if (ms <= 0) return 'closed';
  const h = Math.floor(ms / 3_600_000);
  const m = Math.ceil((ms % 3_600_000) / 60_000);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function escapeHtml(s: string) {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

const NEXT: Record<string, string> = {
  PAYMENT_CONFIRMED: 'STORE_ACCEPTED',
  STORE_ACCEPTED: 'PICKING',
  PICKING: 'PACKED',
  PACKED: 'ASSIGNED',
  ASSIGNED: 'PICKED_UP',
  PICKED_UP: 'IN_TRANSIT',
  IN_TRANSIT: 'DELIVERED',
};

async function advanceToDelivered(orderId: string) {
  const api = client();
  let o = await api.getOrder(orderId);
  let guard = 0;
  while (o.status !== 'DELIVERED' && guard++ < 12) {
    const next = NEXT[String(o.status)];
    if (!next) throw new Error(`Cannot advance from ${String(o.status)}`);
    o = await api.transitionOrderStatus(orderId, next);
  }
  return o;
}

async function loadRecent() {
  const api = client();
  me = await api.me();
  recent = await api.listOrders(buyerFilter ? { buyerId: buyerFilter } : undefined);
  try {
    notifications = await api.listNotifications({ limit: 30 });
  } catch {
    notifications = [];
  }
  try {
    riderLoads = await api.listDispatchLoads();
  } catch {
    riderLoads = [];
  }
  try {
    returns = await api.listReturnRequests({ limit: 50 });
  } catch {
    returns = [];
  }
  render();
}

async function lookupRider(riderId: string) {
  const id = riderId.trim();
  riderIdInput = id;
  if (!id) {
    riderJobs = [];
    render();
    return;
  }
  riderJobs = await client().listMyDispatchAssignments(id);
  render();
}

async function lookup(id: string) {
  const api = client();
  orderIdInput = id;
  order = await api.getOrder(id);
  events = await api.getOrderEvents(id);
  try {
    payment = await api.getPaymentByOrder(id);
    if (payment.status === 'CONFIRMED') {
      advice = await api.getRefundAdvice(payment.id, 'Customer support case');
    } else advice = null;
  } catch {
    payment = null;
    advice = null;
  }
  render();
}

function render() {
  root!.innerHTML = `
    <main class="wrap">
      <h1>Faltu Support</h1>
      <p class="muted">CS tools · ${escapeHtml(API_BASE)} · <code>pnpm mint-token support</code></p>

      <section class="card">
        <label>Support JWT</label>
        <textarea id="token" rows="2">${escapeHtml(token)}</textarea>
        <div class="row">
          <button type="button" id="save">Save & load</button>
          <button type="button" id="reload" class="ghost">Recent orders</button>
        </div>
        ${me ? `<p class="muted">role <span class="badge">${escapeHtml(me.role)}</span></p>` : ''}
      </section>

      <section class="card">
        <label>Order UUID</label>
        <input id="orderId" value="${escapeHtml(orderIdInput)}" placeholder="order uuid" />
        <div class="row">
          <button type="button" id="lookup">Lookup</button>
        </div>
      </section>

      <section class="card">
        <label>Rider welfare lookup (compliance accruals)</label>
        <input id="welfareRider" value="${escapeHtml(welfareRiderId)}" placeholder="rider id" />
        <div class="row">
          <button type="button" id="lookupWelfare">Lookup welfare</button>
        </div>
        ${welfare ? welfareHtml(welfare) : '<p class="muted" style="margin:.5rem 0 0">No lookup yet</p>'}
      </section>

      <section class="card">
        <div class="row" style="justify-content:space-between;align-items:center;margin:0 0 .6rem">
          <h2 style="margin:0;font-size:1rem">Rider loads (${riderLoads.length})</h2>
          <button type="button" id="reloadLoads" class="ghost">Refresh loads</button>
        </div>
        <p class="muted" style="margin:0 0 .5rem"><code>GET /dispatch/loads</code> · load + km when GPS known</p>
        <table>
          <thead><tr><th>Rider</th><th>Active</th><th>km</th><th>Vehicle</th></tr></thead>
          <tbody>
            ${
              riderLoads.length
                ? riderLoads
                    .map(
                      (r) => `
              <tr>
                <td><code title="${escapeHtml(r.riderId)}">${short(r.riderId)}</code>
                  <button type="button" class="ghost" data-rider="${escapeHtml(r.riderId)}">Jobs</button>
                </td>
                <td><span class="badge">${r.active}</span></td>
                <td class="muted">${r.distanceKm != null ? r.distanceKm : '—'}</td>
                <td class="muted">${r.vehicleType ? escapeHtml(r.vehicleType) : '—'}</td>
              </tr>`,
                    )
                    .join('')
                : '<tr><td colspan="4" class="muted">Load support token</td></tr>'
            }
          </tbody>
        </table>
        <label style="margin-top:.75rem">Rider UUID (jobs)</label>
        <input id="riderId" value="${escapeHtml(riderIdInput)}" placeholder="rider uuid" />
        <div class="row">
          <button type="button" id="lookupRider">Lookup jobs</button>
        </div>
        ${
          riderJobs.length
            ? `<table style="margin-top:.5rem">
          <thead><tr><th>Order</th><th>Status</th><th>Total</th></tr></thead>
          <tbody>
            ${riderJobs
              .map(
                (j) => `
              <tr>
                <td><code>${short(String(j.id))}</code></td>
                <td><span class="badge">${escapeHtml(String(j.status))}</span></td>
                <td>${j.totalPaisa ?? '—'}</td>
              </tr>`,
              )
              .join('')}
          </tbody>
        </table>`
            : riderIdInput
              ? '<p class="muted" style="margin:.5rem 0 0">No active jobs for that rider</p>'
              : ''
        }
      </section>

      <section class="card">
        <div class="row" style="justify-content:space-between;align-items:center;margin:0 0 .6rem">
          <h2 style="margin:0;font-size:1rem">Return requests (${returns.length})</h2>
          <button type="button" id="reloadReturns" class="ghost">Refresh</button>
        </div>
        <p class="muted" style="margin:0 0 .5rem"><code>GET /returns</code> · inspect to refund+restock or reject</p>
        <table>
          <thead><tr><th>Order</th><th>Reason</th><th>Evidence</th><th>Status</th><th></th></tr></thead>
          <tbody>
            ${
              returns.length
                ? returns
                    .map(
                      (r) => `
              <tr>
                <td><code title="${escapeHtml(r.orderId)}">${short(r.orderId)}</code></td>
                <td class="muted">${escapeHtml(r.reasonCode)}${r.description ? ` · ${escapeHtml(r.description.slice(0, 40))}` : ''}</td>
                <td>
                  ${
                    r.evidenceUrls.length
                      ? r.evidenceUrls
                          .map(
                            (u) =>
                              `<a href="${escapeHtml(u)}" target="_blank" rel="noopener noreferrer"><img src="${escapeHtml(u)}" alt="return evidence" style="width:2.4rem;height:2.4rem;object-fit:cover;border-radius:4px;vertical-align:middle" /></a>`,
                          )
                          .join(' ')
                      : '<span class="muted">—</span>'
                  }
                </td>
                <td><span class="badge">${escapeHtml(r.status)}</span>${r.verified === true ? ' ✓' : r.verified === false ? ' ✗' : ''}</td>
                <td>
                  ${
                    r.status === 'PENDING'
                      ? `<button type="button" class="ghost" data-approve="${escapeHtml(r.id)}">Approve</button>
                         <button type="button" class="ghost" data-reject="${escapeHtml(r.id)}">Reject</button>`
                      : ''
                  }
                </td>
              </tr>`,
                    )
                    .join('')
                : '<tr><td colspan="5" class="muted">No return requests yet</td></tr>'
            }
          </tbody>
        </table>
      </section>

      ${
        order
          ? `<section class="card">
        <h2 style="margin:0 0 .5rem;font-size:1rem">Order <code>${short(String(order.id))}</code>
          <span class="badge">${escapeHtml(String(order.status))}</span>
          · ${order.totalPaisa ?? '—'} paisa
          ${order.deliveryNote ? ` · note “${escapeHtml(String(order.deliveryNote).slice(0, 60))}”` : ''}
          ${typeof order.returnWindowMsRemaining === 'number' && order.returnWindowMsRemaining > 0 ? ` · window ${fmtWindow(order.returnWindowMsRemaining)}` : ''}
        </h2>
        <div class="row">
          <button type="button" id="advance">→ Delivered</button>
          <button type="button" class="danger" id="cancel">Cancel order</button>
          ${
            String(order.status) === 'RETURN_REQUESTED'
              ? `<button type="button" id="completeReturn">Complete return</button>`
              : ''
          }
          ${
            ['RETURNED', 'REFUNDED', 'SETTLEMENT_PENDING'].includes(String(order.status))
              ? `<button type="button" id="settle">Settle</button>`
              : ''
          }
          ${
            payment
              ? `<button type="button" class="danger" id="refund">Refund payment</button>
                 <button type="button" id="cancelRefund">Cancel + refund</button>`
              : ''
          }
        </div>
        ${
          payment
            ? `<p class="muted">Payment <code>${short(String(payment.id))}</code>
               <span class="badge">${escapeHtml(String(payment.status))}</span>
               ${payment.amountPaisa} paisa</p>`
            : '<p class="muted">No payment row</p>'
        }
        ${
          advice
            ? `<p class="muted">Refund advice: <strong>${escapeHtml(advice.verdict)}</strong>
               (score ${advice.score}) ${advice.triggeredRules.join(', ') || 'no rules'}</p>`
            : ''
        }
        ${
          order.items?.length
            ? `<h3 style="margin:0.75rem 0 0.35rem;font-size:0.9rem">Items</h3>
               <ul class="muted" style="margin:0;padding-left:1.1rem">
                 ${order.items
                   .map(
                     (it) =>
                       `<li>${it.quantity}× <code>${short(String(it.productId))}</code> @ ₹${((it.unitPricePaisa ?? 0) / 100).toFixed(2)}${it.substituteOfProductId ? ' <span class="badge">substituted</span>' : ''}</li>`,
                   )
                   .join('')}
               </ul>`
            : ''
        }
        <h3 style="margin:0.75rem 0 0.35rem;font-size:0.9rem">Events</h3>
        <ul class="muted" style="margin:0;padding-left:1.1rem">
          ${
            events.length
              ? events
                  .map(
                    (e) =>
                      `<li>${escapeHtml(e.fromStatus)} → <strong>${escapeHtml(e.toStatus)}</strong>
                       ${e.note ? `<span class="muted">· ${escapeHtml(e.note)}</span>` : ''}
                       <span class="muted">by ${short(e.actorId)}</span></li>`,
                  )
                  .join('')
              : '<li>none</li>'
          }
        </ul>
      </section>`
          : ''
      }

      <section class="card">
        <div class="row" style="justify-content:space-between;align-items:center;margin:0 0 .5rem;gap:.5rem">
          <h2 style="margin:0;font-size:1rem">Recent orders${buyerFilter ? ` · buyer <code>${short(buyerFilter)}</code>` : ''}</h2>
          <input id="buyerFilter" value="${escapeHtml(buyerFilter)}" placeholder="buyer id (empty = all)" style="min-width:14rem" />
          <button type="button" class="ghost" id="applyBuyer">Filter</button>
        </div>
        <table>
          <thead><tr><th>Id</th><th>Status</th><th>Total</th><th></th></tr></thead>
          <tbody>
            ${
              recent.length
                ? recent
                    .slice(0, 30)
                    .map(
                      (o) => `
              <tr>
                <td><code>${short(String(o.id))}</code></td>
                <td><span class="badge">${escapeHtml(String(o.status))}</span></td>
                <td>${o.totalPaisa ?? '—'}</td>
                <td><button type="button" class="ghost" data-open="${o.id}">Open</button></td>
              </tr>`,
                    )
                    .join('')
                : '<tr><td colspan="4" class="muted">Load token to list</td></tr>'
            }
          </tbody>
        </table>
      </section>

      <section class="card">
        <h2 style="margin:0 0 .6rem;font-size:1rem">Notifications (global · ${notifications.length})</h2>
        <p class="muted" style="margin:0 0 .5rem">Support sees newest system-wide (same buffer as admin).</p>
        <table>
          <thead><tr><th>User</th><th>Title</th><th>Body</th><th></th></tr></thead>
          <tbody>
            ${
              notifications.length
                ? notifications
                    .map(
                      (n) => `
              <tr>
                <td><code>${short(String(n.userId))}</code></td>
                <td>${escapeHtml(n.title)}${n.read ? '' : ' <span class="badge">new</span>'}</td>
                <td class="muted">${escapeHtml(n.body)}</td>
                <td class="muted"><code>${short(String(n.id))}</code></td>
              </tr>`,
                    )
                    .join('')
                : '<tr><td colspan="4" class="muted">No notifications yet</td></tr>'
            }
          </tbody>
        </table>
      </section>

      <p class="status" role="status">${escapeHtml(statusMsg)}</p>
    </main>
  `;

on(document.querySelector('#save'), 'click', () => {
    token = (document.querySelector('#token') as HTMLTextAreaElement).value.trim();
    localStorage.setItem('faltu_support_token', token);
    void client()
      .me()
      .then((u) => {
        me = u;
        return loadRecent();
      })
      .then(() => setStatus('Loaded'))
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#reload'), 'click', () => {
    void loadRecent()
      .then(() => setStatus('Reloaded'))
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#applyBuyer'), 'click', () => {
    const input = document.querySelector('#buyerFilter') as HTMLInputElement | null;
    buyerFilter = input?.value.trim() ?? '';
    void loadRecent()
      .then(() => setStatus(buyerFilter ? `Orders for buyer ${short(buyerFilter)}` : 'All recent orders'))
      .catch((e: unknown) => setStatus(e instanceof Error ? e.message : String(e)));
  });
on(document.querySelector('#lookup'), 'click', () => {
    const id = (document.querySelector('#orderId') as HTMLInputElement).value.trim();
    void lookup(id)
      .then(() => setStatus('Order loaded'))
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#lookupWelfare'), 'click', () => {
    const api = client();
    const input = document.querySelector('#welfareRider') as HTMLInputElement | null;
    const riderId = input?.value.trim() ?? '';
    welfareRiderId = riderId;
    if (!riderId) {
      welfare = null;
      render();
      return;
    }
    void api
      .listWelfareAccruals({ riderId, limit: 200 })
      .then((rows: WelfareAccrual[]) => {
        const totalPaisa = rows.reduce((sum, r) => sum + r.feePaisa, 0);
        const byQuarter = new Map<string, { rides: number; feePaisa: number }>();
        for (const r of rows) {
          const q = byQuarter.get(r.quarter) ?? { rides: 0, feePaisa: 0 };
          q.rides += 1;
          q.feePaisa += r.feePaisa;
          byQuarter.set(r.quarter, q);
        }
        welfare = {
          riderId,
          totalRides: rows.length,
          totalPaisa,
          quarters: [...byQuarter.entries()].map(([quarter, v]) => ({ quarter, ...v })),
          rows,
        };
        render();
      })
      .catch((e: unknown) => {
        welfare = null;
        render();
        setStatus(e instanceof Error ? e.message : String(e));
      });
  });

on(document.querySelector('#lookupRider'), 'click', () => {
    const id = (document.querySelector('#riderId') as HTMLInputElement).value.trim();
    void lookupRider(id)
      .then(() => setStatus(`Rider jobs · ${riderJobs.length}`))
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#reloadLoads'), 'click', () => {
    void client()
      .listDispatchLoads()
      .then((rows) => {
        riderLoads = rows;
        render();
        setStatus(`Loads · ${rows.length} riders`);
      })
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#reloadReturns'), 'click', () => {
    void client()
      .listReturnRequests({ limit: 50 })
      .then((rows) => {
        returns = rows;
        render();
        setStatus(`Returns · ${rows.length}`);
      })
      .catch((e) => setStatus(String(e)));
  });
  document.querySelectorAll('[data-approve]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['approve']!;
      void client()
        .inspectReturnRequest(id, { verified: true })
        .then(() => loadRecent())
        .then(() => setStatus('Return approved · refund + restock'))
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-reject]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['reject']!;
      void client()
        .inspectReturnRequest(id, { verified: false })
        .then(() => loadRecent())
        .then(() => setStatus('Return rejected'))
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-rider]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['rider']!;
      void lookupRider(id)
        .then(() => setStatus(`Rider ${short(id)} · ${riderJobs.length} jobs`))
        .catch((e) => setStatus(String(e)));
    });
  });
on(document.querySelector('#advance'), 'click', () => {
    const id = order?.id;
    if (!id) return;
    void advanceToDelivered(id)
      .then(() => lookup(id))
      .then(() => setStatus('Advanced to Delivered'))
      .catch((e: unknown) => setStatus(e instanceof Error ? e.message : String(e)));
  });
on(document.querySelector('#cancel'), 'click', () => {
    if (!order) return;
    const reason = window.prompt('Cancel reason (annotated on event)', 'support-requested')?.trim();
    void client()
      .cancelOrder(String(order.id), reason ? { reason } : undefined)
      .then((o) => lookup(String(o.id)).then(() => o))
      .then((o) =>
        setStatus(
          o.refund?.paymentStatus === 'REFUNDED'
            ? `Cancelled · refunded ${o.refund.amountPaisa}p · ${o.status}`
            : `Cancelled · ${o.status}`,
        ),
      )
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#completeReturn'), 'click', () => {
    if (!order) return;
    void client()
      .completeOrderReturn(String(order.id))
      .then((o) => lookup(String(o.id)).then(() => o))
      .then((o) =>
        setStatus(
          o.refund?.paymentStatus === 'REFUNDED'
            ? `Return complete · refunded ${o.refund.amountPaisa}p · ${o.status}`
            : `Return complete · ${o.status}`,
        ),
      )
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#settle'), 'click', () => {
    if (!order) return;
    void client()
      .settleOrder(String(order.id))
      .then((o) => lookup(String(o.id)).then(() => o))
      .then((o) => setStatus(`Settled · ${o.status}`))
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#refund'), 'click', () => {
    if (!payment) return;
    void client()
      .refundPayment(String(payment.id))
      .then(() => lookup(String(order!.id)))
      .then(() => setStatus('Refunded'))
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#cancelRefund'), 'click', () => {
    if (!order) return;
    const id = String(order.id);
    void (async () => {
      try {
        await client().transitionOrderStatus(id, 'CANCELLED');
      } catch {
        /* already cancelled or illegal */
      }
      const pay = await client().getPaymentByOrder(id);
      if (pay.status === 'CONFIRMED') {
        await client().refundPayment(pay.id);
      }
      await lookup(id);
      setStatus('Cancel + refund attempted');
    })().catch((e) => setStatus(String(e)));
  });
  document.querySelectorAll('[data-open]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['open']!;
      void lookup(id)
        .then(() => setStatus(`Opened ${short(id)}`))
        .catch((e) => setStatus(String(e)));
    });
  });
}

render();
if (token) {
  void client()
    .me()
    .then((u) => {
      me = u;
      return loadRecent();
    })
    .catch((e) => setStatus(String(e)));
}
// Live push via ws-gateway (ops:orders); 120s poll stays as reconciliation.
const WS_URL = (import.meta.env.VITE_WS_URL as string | undefined) ?? 'ws://localhost:3001';
connectOpsSocket({
  url: WS_URL,
  getToken: () => token || null,
  onEvent: () => {
    if (token) void loadRecent().catch(() => undefined);
  },
});
setInterval(() => {
  if (token) void loadRecent().catch(() => undefined);
}, 120_000);
