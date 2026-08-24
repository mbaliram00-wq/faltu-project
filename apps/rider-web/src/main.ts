/**
 * Rider delivery UI — Stage 1.
 * JWT: pnpm mint-token rider
 */
import {
  createApiClient,
  type AuthUser,
  type Order,
  type DispatchQueueItem,
  type DispatchOffer,
  type MyWelfare,
} from '@faltu/api-client';
import '../../../packages/modules/web-tokens/tokens.css';
import '../../../packages/modules/web-tokens/components.css';
import './style.css';
import { urgencyBorder, thumbZoneCss } from '@faltu/delivery-app';
import { darkModeDefault } from '@faltu/utils/ui';
import { connectOpsSocket } from '@faltu/utils/ws';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';
const root = document.querySelector('#app');
if (!root) throw new Error('#app missing');

let token = (() => { try { return localStorage.getItem('faltu_rider_token') ?? ''; } catch { return ''; } })();
let me: AuthUser | null = null;
let orders: Order[] = [];
let dispatchQueue: DispatchQueueItem[] = [];
let myJobs: DispatchQueueItem[] = [];
let offers: DispatchOffer[] = [];
let vehicleType = '';
let welfare: MyWelfare | null = null;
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

function assignmentFor(orderId: string): DispatchQueueItem | undefined {
  return dispatchQueue.find((q) => String(q.id) === String(orderId));
}

async function refresh() {
  const api = client();
  me = await api.me();
  orders = await api.listOrders();
  try {
    dispatchQueue = await api.listDispatchQueue();
  } catch {
    dispatchQueue = [];
  }
  try {
    myJobs = await api.listMyDispatchAssignments();
  } catch {
    myJobs = [];
  }
  try {
    offers = await api.listMyDispatchOffers();
  } catch {
    offers = [];
  }
  try {
    welfare = await api.getMyWelfare();
  } catch {
    welfare = null;
  }
  render();
}

function render() {
  const active = orders.filter((o) =>
    ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'].includes(String(o.status)),
  );
  root!.innerHTML = `
    <main class="wrap">
      <h1>Faltu Rider</h1>
      <p class="muted">Delivery · ${escapeHtml(API_BASE)} · <code>pnpm mint-token rider</code></p>

      <section class="card">
        <label>Rider JWT</label>
        <textarea id="token" rows="2">${escapeHtml(token)}</textarea>
        <div class="row">
          <button type="button" id="save">Save & load</button>
          <button type="button" id="reload" class="ghost">Reload</button>
          <select id="vt" style="flex:1">
            <option value="">Vehicle type</option>
            <option value="bike" ${vehicleType === 'bike' ? 'selected' : ''}>Bike</option>
            <option value="ev-bike" ${vehicleType === 'ev-bike' ? 'selected' : ''}>EV Bike</option>
            <option value="scooter" ${vehicleType === 'scooter' ? 'selected' : ''}>Scooter</option>
            <option value="ev-scooter" ${vehicleType === 'ev-scooter' ? 'selected' : ''}>EV Scooter</option>
            <option value="car" ${vehicleType === 'car' ? 'selected' : ''}>Car</option>
            <option value="ev-car" ${vehicleType === 'ev-car' ? 'selected' : ''}>EV Car</option>
          </select>
          <button type="button" id="ping-loc" class="ghost" title="Demo Gurgaon coords">Share location</button>
        </div>
        ${
          me
            ? `<p class="muted">role <span class="badge">${escapeHtml(me.role)}</span>
               store <code>${escapeHtml(String(me.storeId ?? '—'))}</code>
               · my jobs <span class="badge">${myJobs.length}</span></p>`
            : ''
        }
      </section>

      <section class="card">
        <h2 style="margin:0 0 .6rem;font-size:1rem">Offers (${offers.length})</h2>
        <p class="muted" style="margin:0 0 .5rem"><code>GET /dispatch/my-offers</code> · accept within the countdown · auto-expires in 30s</p>
        <table>
          <thead><tr><th>Order</th><th>Expires</th><th></th></tr></thead>
          <tbody>
            ${
              offers.length
                ? offers
                    .map(
                      (of) => {
                        const ms = Math.max(0, new Date(of.expiresAt).getTime() - Date.now());
                        const urg = urgencyBorder(ms / 60000) === 'none' ? '' : `u-${urgencyBorder(ms / 60000)}`;
                        return `
              <tr class="${urg}">
                <td><code>${short(of.orderId)}</code></td>
                <td>${(ms / 1000).toFixed(0)}s</td>
                <td><button type="button" data-accept-offer="${of.orderId}">Accept</button>
                  <button type="button" data-decline-offer="${of.orderId}">Decline</button></td>
              </tr>`;
                      },
                    )
                    .join('')
                : '<tr><td colspan="3" class="muted">No open offers — partner assigns or offers you a job</td></tr>'
            }
          </tbody>
        </table>
      </section>

      <section class="card">
        <h2 style="margin:0 0 .6rem;font-size:1rem">My jobs (${myJobs.length})</h2>
        <p class="muted" style="margin:0 0 .5rem"><code>GET /dispatch/my-assignments</code> · ASSIGNED / PICKED_UP / IN_TRANSIT</p>
        <table>
          <thead><tr><th>Order</th><th>Status</th><th>Total</th></tr></thead>
          <tbody>
            ${
              myJobs.length
                ? myJobs
                    .map(
                      (j) => `
              <tr>
                <td><code>${short(String(j.id))}</code></td>
                <td><span class="badge">${escapeHtml(String(j.status))}</span></td>
                <td>${j.totalPaisa ?? '—'}</td>
              </tr>`,
                    )
                    .join('')
                : '<tr><td colspan="3" class="muted">No active jobs</td></tr>'
            }
          </tbody>
        </table>
      </section>

      <section class="card">
        <h2 style="margin:0 0 .6rem;font-size:1rem">Welfare fund (Karnataka act)</h2>
        ${
          welfare
            ? `<p class="muted" style="margin:0 0 .5rem">Your accruals are tracked per delivered ride (₹0.50/2W · ₹0.75/3W · ₹1.00/4W).</p>
               <table>
                 <thead><tr><th>Quarter</th><th>Rides</th><th>Fee (₹)</th></tr></thead>
                 <tbody>
                   ${
                     welfare.quarters.length
                       ? welfare.quarters
                           .map(
                             (q) =>
                               `<tr><td><code>${escapeHtml(q.quarter)}</code></td><td>${q.rides}</td><td>${(q.feePaisa / 100).toFixed(2)}</td></tr>`,
                           )
                           .join('')
                       : '<tr><td colspan="3" class="muted">No accruals yet</td></tr>'
                   }
                 </tbody>
               </table>
               <p class="muted" style="margin:.5rem 0 0">Total: <strong>${welfare.totalRides} rides</strong> · ₹${(welfare.totalPaisa / 100).toFixed(2)} accrued</p>
               <p class="muted" style="margin:.75rem 0 .25rem">Latest rides (per-ride fee)</p>
               <table>
                 <thead><tr><th>Order</th><th>Fee (₹)</th><th>State</th></tr></thead>
                 <tbody>
                   ${
                     welfare.rows.length
                       ? welfare.rows
                           .slice(0, 8)
                           .map(
                             (r) =>
                               `<tr><td><code>${short(r.orderId)}</code></td><td>${(r.feePaisa / 100).toFixed(2)}</td><td class="muted">${escapeHtml(r.state)}</td></tr>`,
                           )
                           .join('')
                       : '<tr><td colspan="3" class="muted">No rides yet</td></tr>'
                   }
                 </tbody>
               </table>`
            : '<p class="muted">Login to see your welfare accruals</p>'
        }
      </section>

      <section class="card">
        <h2 style="margin:0 0 .6rem;font-size:1rem">Dispatch board (${dispatchQueue.length})</h2>
        <p class="muted" style="margin:0 0 .5rem">PACKED / ASSIGNED from <code>/dispatch/queue</code></p>
        <table>
          <thead><tr><th>Order</th><th>Status</th><th>Rider</th></tr></thead>
          <tbody>
            ${
              dispatchQueue.length
                ? dispatchQueue
                    .map((q) => {
                      const rid = q.assignment?.riderId
                        ? short(String(q.assignment.riderId))
                        : '—';
                      const mineRow = me?.sub && q.assignment?.riderId === me.sub;
                      return `
              <tr>
                <td><code>${short(String(q.id))}</code>${mineRow ? ' <span class="badge">you</span>' : ''}</td>
                <td><span class="badge">${escapeHtml(String(q.status))}</span></td>
                <td class="muted">${escapeHtml(rid)}</td>
              </tr>`;
                    })
                    .join('')
                : '<tr><td colspan="3" class="muted">No packed/assigned jobs</td></tr>'
            }
          </tbody>
        </table>
      </section>

      <section class="card">
        <h2 style="margin:0 0 .6rem;font-size:1rem">Active (${active.length}) · all store (${orders.length})</h2>
        <table>
          <thead><tr><th>Id</th><th>Status</th><th>Total</th><th>Items</th><th>Asg</th><th>Note</th><th></th></tr></thead>
          <tbody>
            ${
              orders.length
                ? orders
                    .map((o) => {
                      const st = String(o.status);
                      const asg = assignmentFor(String(o.id));
                      const asgLabel = asg?.assignment?.riderId
                        ? short(String(asg.assignment.riderId))
                        : '—';
                      const note = o.deliveryNote
                        ? String(o.deliveryNote).slice(0, 32)
                        : '—';
                      const items = (o.items ?? [])
                        .map((it) => `${it.quantity}× ${short(String(it.productId))}${it.substituteOfProductId ? ' ⇄' : ''}`)
                        .join(' · ') || '—';
                      let actions = '';
                      if (st === 'ASSIGNED') {
                        actions = `<button type="button" data-pickup="${o.id}">Pick up</button>`;
                      } else if (st === 'PICKED_UP') {
                        actions = `<button type="button" data-transit="${o.id}">In transit</button>`;
                      } else if (st === 'IN_TRANSIT') {
                        actions = `
                          <button type="button" data-deliver="${o.id}">Delivered</button>
                          <button type="button" class="danger" data-fail="${o.id}">Failed</button>`;
                      } else if (st === 'FAILED_DELIVERY') {
                        actions = `
                          <button type="button" data-return="${o.id}">Returned</button>
                          <button type="button" class="ghost" data-reattempt="${o.id}">Re-attempt</button>`;
                      } else if (st === 'DELIVERED' || st === 'RETURNED') {
                        actions = `<span class="badge">done</span>`;
                      }
                      return `
              <tr>
                <td><code title="${o.id}">${short(String(o.id))}</code></td>
                <td><span class="badge">${escapeHtml(st)}</span></td>
                <td>${o.totalPaisa ?? '—'}</td>
                <td class="muted">${escapeHtml(asgLabel)}</td>
                <td class="row">${actions}</td>
              </tr>`;
                    })
                    .join('')
                : '<tr><td colspan="7" class="muted">No store orders</td></tr>'
            }
          </tbody>
        </table>
      </section>

      <p class="status" role="status">${escapeHtml(statusMsg)}</p>
    </main>
  `;

on(document.querySelector('#save'), 'click', () => {
    token = (document.querySelector('#token') as HTMLTextAreaElement).value.trim();
    localStorage.setItem('faltu_rider_token', token);
    void refresh()
      .then(() => setStatus('Loaded'))
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#reload'), 'click', () => {
    void refresh()
      .then(() => setStatus('Reloaded'))
      .catch((e) => setStatus(String(e)));
  });
  document.querySelector('#vt')?.addEventListener('change', (e) => {
    vehicleType = (e.target as HTMLSelectElement).value;
  });
on(document.querySelector('#ping-loc'), 'click', () => {
    // Demo coords near store (Gurgaon Sec 29)
    const vt = (document.querySelector('#vt') as HTMLSelectElement).value || undefined;
    void client()
      .updateDispatchLocation(28.461, 77.028, vt)
      .then((loc) => setStatus(`Location ${loc.lat.toFixed(3)}, ${loc.lng.toFixed(3)}${loc.vehicleType ? ', ' + loc.vehicleType : ''}`))
      .catch((e) => setStatus(String(e)));
  });

  document.querySelectorAll('[data-accept-offer]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['acceptOffer']!;
      void client()
        .acceptDispatchOffer(id)
        .then(() => refresh())
        .then(() => setStatus(`Accepted offer for ${short(id)}`))
        .catch((e) => setStatus(String(e)));
    });
  });

  document.querySelectorAll('[data-decline-offer]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['declineOffer']!;
      void client()
        .declineDispatchOffer(id)
        .then(() => refresh())
        .then(() => setStatus(`Declined offer for ${short(id)}`))
        .catch((e) => setStatus(String(e)));
    });
  });

  document.querySelectorAll('[data-pickup]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['pickup']!;
      void client()
        .transitionOrderStatus(id, 'PICKED_UP')
        .then(() => refresh())
        .then(() => setStatus(`Picked up ${short(id)}`))
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-transit]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['transit']!;
      void client()
        .transitionOrderStatus(id, 'IN_TRANSIT')
        .then(() => refresh())
        .then(() => setStatus(`In transit ${short(id)}`))
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-deliver]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['deliver']!;
      void client()
        .transitionOrderStatus(id, 'DELIVERED')
        .then(() => refresh())
        .then(() => setStatus(`Delivered ${short(id)}`))
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-fail]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['fail']!;
      void client()
        .transitionOrderStatus(id, 'FAILED_DELIVERY')
        .then(() => refresh())
        .then(() => setStatus(`Failed delivery ${short(id)}`))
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
  document.querySelectorAll('[data-reattempt]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['reattempt']!;
      void client()
        .transitionOrderStatus(id, 'RE_ATTEMPT')
        .then(() => refresh())
        .then(() => setStatus(`Re-attempt ${short(id)}`))
        .catch((e) => setStatus(String(e)));
    });
  });
}

// S1.10 — dark mode default (ops app); stored 'light' override wins.
document.documentElement.classList.toggle(
  'dark',
  darkModeDefault({ load: () => { try { return localStorage.getItem('faltu_theme'); } catch { return null; } } }) === 'dark',
);
const styleEl = document.createElement('style');
styleEl.textContent = thumbZoneCss();
document.head.appendChild(styleEl);

render();
if (token) void refresh().catch((e) => setStatus(String(e)));
// Live push via ws-gateway on the rider's own channel (dispatch.assigned);
// 120s poll stays as reconciliation. Channel = user:{sub} from the JWT,
// re-read per connect so a pasted token rebinds. No sub → no socket (the
// rider role can't subscribe ops:*; polling alone would silently degrade).
const WS_URL = (import.meta.env.VITE_WS_URL as string | undefined) ?? 'ws://localhost:3001';
const riderSub = (): string | null => {
  try {
    const payload = JSON.parse(atob(token.split('.')[1] ?? '')) as { sub?: string };
    return payload.sub ?? null;
  } catch {
    return null;
  }
};
if (riderSub()) {
  connectOpsSocket({
    url: WS_URL,
    getToken: () => token || null,
    getChannel: () => {
      const sub = riderSub();
      return sub ? `user:${sub}` : undefined;
    },
    onEvent: () => {
      if (token) void refresh().catch(() => undefined);
    },
  });
}
setInterval(() => {
  if (token) void refresh().catch(() => undefined);
}, 120_000);
