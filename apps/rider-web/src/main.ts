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
  type Notification,
} from '@faltu/api-client';
import '../../../packages/modules/web-tokens/tokens.css';
import '../../../packages/modules/web-tokens/components.css';
import './style.css';
import { urgencyBorder, thumbZoneCss } from '@faltu/delivery-app';
import { darkModeDefault, escapeHtml, short, bindEvent } from '@faltu/utils/ui';
import { connectOpsSocket } from '@faltu/utils/ws';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';
const root = document.querySelector('#app');
if (!root) throw new Error('#app missing');

type Tab = 'offers' | 'jobs' | 'deliver' | 'earnings' | 'welfare' | 'notifications';
const TABS: { id: Tab; label: string }[] = [
  { id: 'offers', label: 'Offers' },
  { id: 'jobs', label: 'Jobs' },
  { id: 'deliver', label: 'Deliver' },
  { id: 'earnings', label: 'Earnings' },
  { id: 'welfare', label: 'Welfare' },
  { id: 'notifications', label: 'Notifications' },
];

let token = (() => { try { return localStorage.getItem('faltu_rider_token') ?? ''; } catch { return ''; } })();
let me: AuthUser | null = null;
let orders: Order[] = [];
let dispatchQueue: DispatchQueueItem[] = [];
let myJobs: DispatchQueueItem[] = [];
let offers: DispatchOffer[] = [];
let vehicleType = '';
let welfare: MyWelfare | null = null;
let statusMsg = '';
let activeTab: Tab = 'offers';
let earnings: { currentWeek: { grossPaisa: number; netPaisa: number; orderCount: number }; lastSettledWeek: { week: string; netPaisa: number } | null; pendingPayouts: number } | null = null;
let notifications: Notification[] = [];
let loading = false;

function client() {
  return createApiClient({ baseUrl: API_BASE, getToken: () => token || null });
}



function setStatus(msg: string) { statusMsg = msg; render(); }


function assignmentFor(orderId: string): DispatchQueueItem | undefined { return dispatchQueue.find((q) => String(q.id) === String(orderId)); }

async function refresh() {
  const api = client();
  me = await api.me();
  orders = await api.listOrders();
  try { dispatchQueue = await api.listDispatchQueue(); } catch { dispatchQueue = []; }
  try { myJobs = await api.listMyDispatchAssignments(); } catch { myJobs = []; }
  try { offers = await api.listMyDispatchOffers(); } catch { offers = []; }
  try { welfare = await api.getMyWelfare(); } catch { welfare = null; }
  try { earnings = await apiEarnings(); } catch { earnings = null; }
  try { notifications = await api.listNotifications({ limit: 50 }); } catch { notifications = []; }
  render();
}

async function apiEarnings() {
  const res = await fetch(`${API_BASE}/payouts/earnings/me`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<{ currentWeek: { grossPaisa: number; netPaisa: number; orderCount: number }; lastSettledWeek: { week: string; netPaisa: number } | null; pendingPayouts: number }>;
}

function render() {
  root!.innerHTML = `
    <main class="wrap">
      <h1>Faltu Rider</h1>
      <p class="muted">Delivery · ${escapeHtml(API_BASE)} · <code>pnpm mint-token rider</code></p>

      <section class="card">
        <label>Rider JWT</label>
        <textarea id="token" rows="2">${escapeHtml(token)}</textarea>
        <div class="row">
          <button type="button" id="save" ${loading ? 'disabled' : ''}>Save & load</button>
          <button type="button" id="reload" class="ghost" ${loading ? 'disabled' : ''}>Reload</button>
          <select id="vt" style="flex:1">
            <option value="">Vehicle type</option>
            <option value="bike" ${vehicleType === 'bike' ? 'selected' : ''}>Bike</option>
            <option value="ev-bike" ${vehicleType === 'ev-bike' ? 'selected' : ''}>EV Bike</option>
            <option value="scooter" ${vehicleType === 'scooter' ? 'selected' : ''}>Scooter</option>
            <option value="ev-scooter" ${vehicleType === 'ev-scooter' ? 'selected' : ''}>EV Scooter</option>
            <option value="car" ${vehicleType === 'car' ? 'selected' : ''}>Car</option>
            <option value="ev-car" ${vehicleType === 'ev-car' ? 'selected' : ''}>EV Car</option>
          </select>
          <button type="button" id="ping-loc" class="ghost" ${loading ? 'disabled' : ''}>Share location</button>
          <button type="button" id="toggle-theme" class="ghost" title="Toggle dark mode">🌓</button>
        </div>
        ${me ? `<p class="muted">role <span class="badge">${escapeHtml(me.role)}</span> store <code>${escapeHtml(String(me.storeId ?? '—'))}</code> · my jobs <span class="badge">${myJobs.length}</span></p>` : ''}
      </section>

      <nav class="tabs" style="display:flex;gap:.25rem;margin-bottom:.75rem;flex-wrap:wrap">
        ${TABS.map((t) => `<button type="button" data-tab="${t.id}" class="tab${activeTab === t.id ? ' active' : ''}" style="padding:.4rem .75rem;border:1px solid var(--border,#ccc);background:${activeTab === t.id ? 'var(--accent,#3b82f6)' : 'transparent'};color:${activeTab === t.id ? '#fff' : 'inherit'};border-radius:4px;cursor:pointer;font-size:.85rem">${t.label}</button>`).join('')}
      </nav>

      <div id="tab-content"></div>

      <p class="muted" role="status">${escapeHtml(statusMsg)}</p>
      <p class="muted" style="font-size:.75rem">Nav links: Order type has no lat/lng — Google Maps deep links need coordinates from store/customer profiles (not available yet).</p>
    </main>
  `;

  const tc = document.getElementById('tab-content')!;
  if (activeTab === 'offers') renderOffers(tc);
  else if (activeTab === 'jobs') renderJobs(tc);
  else if (activeTab === 'deliver') renderDeliver(tc);
  else if (activeTab === 'earnings') renderEarnings(tc);
  else if (activeTab === 'welfare') renderWelfare(tc);
  else if (activeTab === 'notifications') renderNotifications(tc);

  bindEvent(document.querySelector('#save'), 'click', () => {
    token = (document.querySelector('#token') as HTMLTextAreaElement).value.trim();
    localStorage.setItem('faltu_rider_token', token);
    loading = true; render();
    void refresh().then(() => setStatus('Loaded')).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); });
  });
  bindEvent(document.querySelector('#reload'), 'click', () => {
    loading = true; render();
    void refresh().then(() => setStatus('Reloaded')).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); });
  });
  document.querySelector('#vt')?.addEventListener('change', (e) => {
    vehicleType = (e.target as HTMLSelectElement).value;
  });
  bindEvent(document.querySelector('#ping-loc'), 'click', () => {
    if (!navigator.geolocation) { setStatus('Geolocation not supported'); return; }
    loading = true; render();
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const vt = (document.querySelector('#vt') as HTMLSelectElement).value || undefined;
        void client().updateDispatchLocation(pos.coords.latitude, pos.coords.longitude, vt)
          .then((loc) => setStatus(`Location ${loc.lat.toFixed(3)}, ${loc.lng.toFixed(3)}${loc.vehicleType ? ', ' + loc.vehicleType : ''}`))
          .catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); });
      },
      (err) => { loading = false; render(); setStatus(`Location error: ${err.message}`); },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  });

  bindEvent(document.querySelector('#toggle-theme'), 'click', () => {
    const cur = document.documentElement.classList.contains('dark') ? 'dark' : 'light';
    const next = cur === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('faltu_rider_theme', next); } catch {}
    document.documentElement.classList.toggle('dark', next === 'dark');
  });

  document.querySelectorAll('[data-tab]').forEach((btn) => {
    bindEvent(btn, 'click', () => { activeTab = (btn as HTMLElement).dataset['tab'] as Tab; render(); });
  });
}

function renderOffers(tc: HTMLElement) {
  tc.innerHTML = `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Offers (${offers.length})</h2>
      <p class="muted" style="margin:0 0 .5rem"><code>GET /dispatch/my-offers</code> · accept within countdown · auto-expires 30s</p>
      <table>
        <thead><tr><th>Order</th><th>Expires</th><th></th></tr></thead>
        <tbody>
          ${offers.length ? offers.map((of) => {
            const ms = Math.max(0, new Date(of.expiresAt).getTime() - Date.now());
            const urg = urgencyBorder(ms / 60000) === 'none' ? '' : `u-${urgencyBorder(ms / 60000)}`;
            return `<tr class="${urg}"><td><code>${short(of.orderId)}</code></td><td>${(ms / 1000).toFixed(0)}s</td><td><button type="button" data-accept-offer="${of.orderId}" ${loading ? 'disabled' : ''}>Accept</button> <button type="button" data-decline-offer="${of.orderId}" ${loading ? 'disabled' : ''}>Decline</button></td></tr>`;
          }).join('') : '<tr><td colspan="3" class="muted">No open offers</td></tr>'}
        </tbody>
      </table>
    </section>`;

  document.querySelectorAll('[data-accept-offer]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['acceptOffer']!;
      loading = true; render();
      void client().acceptDispatchOffer(id).then(() => refresh()).then(() => setStatus(`Accepted offer for ${short(id)}`)).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-decline-offer]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['declineOffer']!;
      loading = true; render();
      void client().declineDispatchOffer(id).then(() => refresh()).then(() => setStatus(`Declined offer for ${short(id)}`)).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); });
    });
  });
}

function renderJobs(tc: HTMLElement) {
  tc.innerHTML = `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">My jobs (${myJobs.length})</h2>
      <p class="muted" style="margin:0 0 .5rem"><code>GET /dispatch/my-assignments</code> · ASSIGNED / PICKED_UP / IN_TRANSIT</p>
      <table>
        <thead><tr><th>Order</th><th>Status</th><th>Total</th></tr></thead>
        <tbody>
          ${myJobs.length ? myJobs.map((j) => `
            <tr>
              <td><code>${short(String(j.id))}</code></td>
              <td><span class="badge">${escapeHtml(String(j.status))}</span></td>
              <td>${j.totalPaisa ?? '—'}</td>
            </tr>`).join('') : '<tr><td colspan="3" class="muted">No active jobs</td></tr>'}
        </tbody>
      </table>
    </section>
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Dispatch board (${dispatchQueue.length})</h2>
      <p class="muted" style="margin:0 0 .5rem">PACKED / ASSIGNED from <code>/dispatch/queue</code></p>
      <table>
        <thead><tr><th>Order</th><th>Status</th><th>Rider</th></tr></thead>
        <tbody>
          ${dispatchQueue.length ? dispatchQueue.map((q) => {
            const rid = q.assignment?.riderId ? short(String(q.assignment.riderId)) : '—';
            const mineRow = me?.sub && q.assignment?.riderId === me.sub;
            return `<tr><td><code>${short(String(q.id))}</code>${mineRow ? ' <span class="badge">you</span>' : ''}</td><td><span class="badge">${escapeHtml(String(q.status))}</span></td><td class="muted">${escapeHtml(rid)}</td></tr>`;
          }).join('') : '<tr><td colspan="3" class="muted">No packed/assigned jobs</td></tr>'}
        </tbody>
      </table>
    </section>`;
}

function renderDeliver(tc: HTMLElement) {
  // Only the rider's own assigned deliveries are actionable. Store scope alone
  // is not ownership — the server enforces this too (order route `isAssignedRider`).
  const mine = new Set(myJobs.map((j) => String(j.id)));
  const myOrders = orders.filter((o) => mine.has(String(o.id)));
  tc.innerHTML = `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">My deliveries (${myOrders.length})</h2>
      <table>
        <thead><tr><th>Id</th><th>Status</th><th>Total</th><th>Items</th><th>Asg</th><th>Note</th><th></th></tr></thead>
        <tbody>
          ${myOrders.length ? myOrders.map((o) => {
            const st = String(o.status);
            const asg = assignmentFor(String(o.id));
            const asgLabel = asg?.assignment?.riderId ? short(String(asg.assignment.riderId)) : '—';
            const note = o.deliveryNote ? String(o.deliveryNote).slice(0, 32) : '—';
            const items = (o.items ?? []).map((it) => `${it.quantity}× ${short(String(it.productId))}${it.substituteOfProductId ? ' ⇄' : ''}`).join(' · ') || '—';
            let actions = '';
            if (st === 'ASSIGNED') actions = `<button type="button" data-pickup="${o.id}" ${loading ? 'disabled' : ''}>Pick up</button>`;
            else if (st === 'PICKED_UP') actions = `<button type="button" data-transit="${o.id}" ${loading ? 'disabled' : ''}>In transit</button>`;
            else if (st === 'IN_TRANSIT') actions = `<button type="button" data-deliver="${o.id}" ${loading ? 'disabled' : ''}>Delivered</button> <button type="button" class="danger" data-fail="${o.id}" ${loading ? 'disabled' : ''}>Failed</button>`;
            else if (st === 'FAILED_DELIVERY') actions = `<button type="button" data-return="${o.id}" ${loading ? 'disabled' : ''}>Returned</button> <button type="button" class="ghost" data-reattempt="${o.id}" ${loading ? 'disabled' : ''}>Re-attempt</button>`;
            else if (st === 'DELIVERED' || st === 'RETURNED') actions = `<span class="badge">done</span>`;
            return `<tr><td><code title="${o.id}">${short(String(o.id))}</code></td><td><span class="badge">${escapeHtml(st)}</span></td><td>${o.totalPaisa ?? '—'}</td><td class="muted">${escapeHtml(items)}</td><td class="muted">${escapeHtml(asgLabel)}</td><td>${escapeHtml(note)}</td><td class="row">${actions}</td></tr>`;
          }).join('') : '<tr><td colspan="7" class="muted">No active deliveries assigned to you</td></tr>'}
        </tbody>
      </table>
    </section>`;

  document.querySelectorAll('[data-pickup]').forEach((btn) => {
    bindEvent(btn, 'click', () => { const id = (btn as HTMLElement).dataset['pickup']!; loading = true; render(); void client().transitionOrderStatus(id, 'PICKED_UP').then(() => refresh()).then(() => setStatus(`Picked up ${short(id)}`)).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); }); });
  });
  document.querySelectorAll('[data-transit]').forEach((btn) => {
    bindEvent(btn, 'click', () => { const id = (btn as HTMLElement).dataset['transit']!; loading = true; render(); void client().transitionOrderStatus(id, 'IN_TRANSIT').then(() => refresh()).then(() => setStatus(`In transit ${short(id)}`)).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); }); });
  });
  document.querySelectorAll('[data-deliver]').forEach((btn) => {
    bindEvent(btn, 'click', () => { const id = (btn as HTMLElement).dataset['deliver']!; loading = true; render(); void client().transitionOrderStatus(id, 'DELIVERED').then(() => refresh()).then(() => setStatus(`Delivered ${short(id)}`)).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); }); });
  });
  document.querySelectorAll('[data-fail]').forEach((btn) => {
    bindEvent(btn, 'click', () => { const id = (btn as HTMLElement).dataset['fail']!; loading = true; render(); void client().transitionOrderStatus(id, 'FAILED_DELIVERY').then(() => refresh()).then(() => setStatus(`Failed delivery ${short(id)}`)).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); }); });
  });
  document.querySelectorAll('[data-return]').forEach((btn) => {
    bindEvent(btn, 'click', () => { const id = (btn as HTMLElement).dataset['return']!; loading = true; render(); void client().transitionOrderStatus(id, 'RETURNED').then(() => refresh()).then(() => setStatus(`Returned ${short(id)}`)).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); }); });
  });
  document.querySelectorAll('[data-reattempt]').forEach((btn) => {
    bindEvent(btn, 'click', () => { const id = (btn as HTMLElement).dataset['reattempt']!; loading = true; render(); void client().transitionOrderStatus(id, 'RE_ATTEMPT').then(() => refresh()).then(() => setStatus(`Re-attempt ${short(id)}`)).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); }); });
  });
}

function renderEarnings(tc: HTMLElement) {
  tc.innerHTML = `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Earnings</h2>
      ${earnings ? `
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:.5rem;margin-bottom:.75rem">
          <div class="card" style="padding:.5rem;text-align:center"><p class="muted" style="margin:0;font-size:.75rem">This week (gross)</p><p style="margin:.25rem 0 0;font-size:1.1rem;font-weight:600">₹${(earnings.currentWeek.grossPaisa / 100).toFixed(2)}</p></div>
          <div class="card" style="padding:.5rem;text-align:center"><p class="muted" style="margin:0;font-size:.75rem">This week (net)</p><p style="margin:.25rem 0 0;font-size:1.1rem;font-weight:600">₹${(earnings.currentWeek.netPaisa / 100).toFixed(2)}</p></div>
          <div class="card" style="padding:.5rem;text-align:center"><p class="muted" style="margin:0;font-size:.75rem">Orders</p><p style="margin:.25rem 0 0;font-size:1.1rem;font-weight:600">${earnings.currentWeek.orderCount}</p></div>
          <div class="card" style="padding:.5rem;text-align:center"><p class="muted" style="margin:0;font-size:.75rem">Pending payout</p><p style="margin:.25rem 0 0;font-size:1.1rem;font-weight:600">₹${(earnings.pendingPayouts / 100).toFixed(2)}</p></div>
        </div>
        ${earnings.lastSettledWeek ? `<p class="muted" style="margin:0 0 .5rem">Last settled: <code>${escapeHtml(earnings.lastSettledWeek.week)}</code> · ₹${(earnings.lastSettledWeek.netPaisa / 100).toFixed(2)}</p>` : '<p class="muted" style="margin:0 0 .5rem">No settled weeks yet</p>'}
      ` : '<p class="muted">Login to see earnings</p>'}
    </section>
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Request payout</h2>
      <p class="muted" style="margin:0 0 .5rem">Admin-initiated via settlement cycle. No self-serve payout yet.</p>
    </section>`;
}

function renderWelfare(tc: HTMLElement) {
  tc.innerHTML = `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Welfare fund (Karnataka act)</h2>
      ${welfare ? `
        <p class="muted" style="margin:0 0 .5rem">Accruals per ride: ₹0.50/2W · ₹0.75/3W · ₹1.00/4W.</p>
        <table>
          <thead><tr><th>Quarter</th><th>Rides</th><th>Fee (₹)</th></tr></thead>
          <tbody>
            ${welfare.quarters.length ? welfare.quarters.map((q) => `<tr><td><code>${escapeHtml(q.quarter)}</code></td><td>${q.rides}</td><td>${(q.feePaisa / 100).toFixed(2)}</td></tr>`).join('') : '<tr><td colspan="3" class="muted">No accruals yet</td></tr>'}
          </tbody>
        </table>
        <p class="muted" style="margin:.5rem 0 0">Total: <strong>${welfare.totalRides} rides</strong> · ₹${(welfare.totalPaisa / 100).toFixed(2)} accrued</p>
        <p class="muted" style="margin:.75rem 0 .25rem">Latest rides</p>
        <table>
          <thead><tr><th>Order</th><th>Fee (₹)</th><th>State</th></tr></thead>
          <tbody>
            ${welfare.rows.length ? welfare.rows.slice(0, 8).map((r) => `<tr><td><code>${short(r.orderId)}</code></td><td>${(r.feePaisa / 100).toFixed(2)}</td><td class="muted">${escapeHtml(r.state)}</td></tr>`).join('') : '<tr><td colspan="3" class="muted">No rides yet</td></tr>'}
          </tbody>
        </table>` : '<p class="muted">Login to see welfare accruals</p>'}
    </section>`;
}

function renderNotifications(tc: HTMLElement) {
  tc.innerHTML = `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Notifications (${notifications.length})</h2>
      ${notifications.length ? `<table>
        <thead><tr><th>Type</th><th>Title</th><th>Body</th><th>Read</th></tr></thead>
        <tbody>
          ${notifications.map((n) => `<tr><td><span class="badge">${escapeHtml(n.type)}</span></td><td>${escapeHtml(n.title)}</td><td class="muted" style="max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(n.body)}</td><td>${n.read ? '✓' : '•'}</td></tr>`).join('')}
        </tbody>
      </table>` : '<p class="muted">No notifications</p>'}
    </section>`;
}

document.documentElement.classList.toggle('dark',
  darkModeDefault({ load: () => { try { return localStorage.getItem('faltu_rider_theme') ?? localStorage.getItem('faltu_theme'); } catch { return null; } } }) === 'dark',
);
const styleEl = document.createElement('style');
styleEl.textContent = thumbZoneCss();
document.head.appendChild(styleEl);

render();
if (token) void refresh().catch((e) => setStatus(String(e)));

const WS_URL = (import.meta.env.VITE_WS_URL as string | undefined) ?? 'ws://localhost:3001';
const riderSub = (): string | null => {
  try { const payload = JSON.parse(atob(token.split('.')[1] ?? '')) as { sub?: string }; return payload.sub ?? null; } catch { return null; }
};
if (riderSub()) {
  connectOpsSocket({
    url: WS_URL,
    getToken: () => token || null,
    getChannel: () => { const sub = riderSub(); return sub ? `user:${sub}` : undefined; },
    onEvent: () => { if (token) void refresh().catch(() => undefined); },
  });
}
setInterval(() => { if (token) void refresh().catch(() => undefined); }, 120_000);
