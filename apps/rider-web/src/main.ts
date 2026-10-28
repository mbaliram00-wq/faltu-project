/**
 * Rider delivery UI — Stage 1.
 * Dev login: POST /auth/dev-login · or paste a JWT from `pnpm n rider`.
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
import '@faltu/web-tokens/tokens.css';
import '@faltu/web-tokens/components.css';
import './style.css';
import { urgencyBorder, thumbZoneCss, formatPaisa, type PayoutSummary } from '@faltu/delivery-app';
import { darkModeDefault, escapeHtml, short, bindEvent } from '@faltu/utils/ui';
import { LoginOtpError, clearLegacyAuthStorage, readCsrfHeader, restoreBrowserSession, sendLoginOtp, verifyLoginOtp } from '@faltu/utils/login-otp';
import { connectOpsSocket, type OpsSocket } from '@faltu/utils/ws';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';
const WS_URL = (import.meta.env.VITE_WS_URL as string | undefined) ?? 'ws://localhost:3001';
/** Seed rider + store ids (packages/db/prisma/seed-ids.ts) — dev-login only. */
const SEED_RIDER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SEED_STORE_ID = '22222222-2222-4222-8222-222222222222';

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

const VEHICLES = ['bike', 'ev-bike', 'scooter', 'ev-scooter', 'car', 'ev-car'];

let token = '';
clearLegacyAuthStorage();
let me: AuthUser | null = null;
let orders: Order[] = [];
let dispatchQueue: DispatchQueueItem[] = [];
let myJobs: DispatchQueueItem[] = [];
let offers: DispatchOffer[] = [];
let vehicleType = '';
let welfare: MyWelfare | null = null;
let statusMsg = '';
let statusTone: 'ok' | 'err' = 'ok';
let activeTab: Tab = 'offers';
let earnings: PayoutSummary | null = null;
let notifications: Notification[] = [];
let loading = false;
let showPaste = false;
let authPhone = '';
let authCode = '';
let authPhase: 'phone' | 'otp' = 'phone';
let authError = '';
let ws: OpsSocket | null = null;

function client() {
  return createApiClient({ baseUrl: API_BASE, getToken: () => null });
}

function setStatus(msg: string, tone: 'ok' | 'err' = 'ok') { statusMsg = msg; statusTone = tone; render(); }
function errText(e: unknown) { return String(e).replace(/^Error:\s*/, ''); }

/** Order/dispatch status → badge tone class. */
const TONES: Record<string, string> = {
  DELIVERED: 'ok', RETURNED: 'ok', SETTLED: 'ok',
  PACKED: 'warn', READY: 'warn', RE_ATTEMPT: 'warn',
  ASSIGNED: 'info', PICKED_UP: 'info', IN_TRANSIT: 'info',
  FAILED_DELIVERY: 'err', CANCELLED: 'err',
};
function badge(status: unknown): string {
  const s = String(status);
  return `<span class="badge badge-${TONES[s] ?? 'muted'}">${escapeHtml(s)}</span>`;
}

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

async function apiEarnings(): Promise<PayoutSummary> {
  const res = await fetch(`${API_BASE}/payouts/earnings/me`, {
    credentials: 'include',
    headers: { Accept: 'application/json', ...readCsrfHeader() },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<PayoutSummary>;
}

async function devLogin(): Promise<void> {
  loading = true; render();
  try {
    const res = await fetch(`${API_BASE}/auth/dev-login`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId: SEED_RIDER_ID, role: 'rider' }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => null) as { error?: { message?: string } } | null;
      throw new Error(body?.error?.message ?? `HTTP ${res.status}`);
    }
    token = ((await res.json()) as { token: string }).token;
    /* cookie session */
    await refresh();
    connectSocket();
    setStatus('Signed in');
  } catch (e) {
    setStatus(errText(e), 'err');
  } finally {
    loading = false; render();
  }
}

async function logout(): Promise<void> {
  try {
    await fetch(`${API_BASE}/auth/logout`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...readCsrfHeader() },
      body: '{}',
    });
  } catch { /* still clear local */ }
  ws?.close(); ws = null;
  token = '';
  clearLegacyAuthStorage();
  me = null; orders = []; dispatchQueue = []; myJobs = []; offers = [];
  welfare = null; earnings = null; notifications = [];
  setStatus('Signed out');
}

function tabCount(t: Tab): number {
  if (t === 'offers') return offers.length;
  if (t === 'jobs') return myJobs.length;
  if (t === 'notifications') return notifications.filter((n) => !n.read).length;
  return 0;
}

async function riderOtpSignIn(): Promise<void> {
  loading = true;
  authError = '';
  render();
  try {
    if (authPhase === 'phone') {
      await sendLoginOtp(API_BASE, authPhone, { role: 'rider' });
      authPhase = 'otp';
    } else {
      const session = await verifyLoginOtp(API_BASE, authPhone, authCode, { role: 'rider' });
      if (session.role !== 'rider') throw new LoginOtpError(403, 'ROLE_MISMATCH', 'This phone is not a rider account');
      token = session.token;
      /* cookie session */
      authCode = '';
      authPhase = 'phone';
      await refresh();
      connectSocket();
      setStatus('Signed in');
    }
  } catch (e) {
    authError = e instanceof LoginOtpError ? e.message : errText(e);
  } finally {
    loading = false;
    render();
  }
}

function renderSignIn(): void {
  root!.innerHTML = `
    <main class="wrap">
      <section class="card signin">
        <h1>Faltu Rider</h1>
        <p class="muted">Sign in with the rider number on your account. Login does not approve you to take deliveries.</p>
        ${authError ? `<p role="alert" class="badge badge-err">${escapeHtml(authError)}</p>` : ''}
        ${authPhase === 'phone' ? `
          <label for="auth-phone">Mobile number</label>
          <div class="row"><span aria-hidden="true">+91</span>
            <input id="auth-phone" inputmode="numeric" autocomplete="tel" maxlength="10" value="${escapeHtml(authPhone)}" placeholder="6666666666" ${loading ? 'disabled' : ''} />
          </div>
          <button type="button" id="auth-continue" ${loading ? 'disabled' : ''}>${loading ? 'Sending…' : 'Continue'}</button>
        ` : `
          <label for="auth-code">Code sent to +91 ${escapeHtml(authPhone)}</label>
          <input id="auth-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" value="${escapeHtml(authCode)}" ${loading ? 'disabled' : ''} />
          <div class="row">
            <button type="button" id="auth-continue" ${loading ? 'disabled' : ''}>${loading ? 'Checking…' : 'Verify'}</button>
            <button type="button" id="auth-back" class="ghost">Change number</button>
          </div>
        `}
        <button type="button" id="dev-login" class="ghost" ${loading ? 'disabled' : ''}>${loading ? 'Signing in…' : 'Dev sign in as rider'}</button>
        <p class="muted tiny">Dev sign-in needs <code>AUTH_DEV_LOGIN=1</code>. Off in production.</p>
        <button type="button" id="show-paste" class="link">${showPaste ? 'Hide JWT paste' : 'Use a JWT instead'}</button>
        ${showPaste ? `
          <label for="token">Rider JWT · <code>pnpm n rider</code></label>
          <textarea id="token" rows="3" spellcheck="false">${escapeHtml(token)}</textarea>
          <div class="row"><button type="button" id="save" ${loading ? 'disabled' : ''}>Save &amp; load</button></div>` : ''}
        <p class="status ${statusTone}" role="status">${escapeHtml(statusMsg)}</p>
      </section>
    </main>`;

  bindEvent(document.querySelector('#auth-phone'), 'input', () => {
    authPhone = (document.querySelector('#auth-phone') as HTMLInputElement).value.replace(/\D/g, '').slice(0, 10);
  });
  bindEvent(document.querySelector('#auth-code'), 'input', () => {
    authCode = (document.querySelector('#auth-code') as HTMLInputElement).value.replace(/\D/g, '').slice(0, 6);
  });
  bindEvent(document.querySelector('#auth-continue'), 'click', () => { void riderOtpSignIn(); });
  bindEvent(document.querySelector('#auth-back'), 'click', () => { authPhase = 'phone'; authCode = ''; authError = ''; render(); });
  bindEvent(document.querySelector('#dev-login'), 'click', () => { void devLogin(); });
  bindEvent(document.querySelector('#show-paste'), 'click', () => { showPaste = !showPaste; render(); });
  bindEvent(document.querySelector('#save'), 'click', () => {
    token = (document.querySelector('#token') as HTMLTextAreaElement).value.trim();
    /* cookie session */
    loading = true; render();
    void refresh().then(() => { connectSocket(); setStatus('Loaded'); }).catch((e) => setStatus(errText(e), 'err')).finally(() => { loading = false; render(); });
  });
}

function render() {
  if (!me) { renderSignIn(); return; }

  root!.innerHTML = `
    <div class="topbar">
      <div class="brand"><span class="logo">faltu</span><h1>Rider</h1></div>
      <div class="topbar-actions">
        <span class="chip" title="${escapeHtml(me.sub)}"><i class="dot"></i>${escapeHtml(me.role)}${me.storeId ? ` · ${escapeHtml(short(String(me.storeId)))}` : ''}</span>
        <button type="button" id="toggle-theme" class="ghost" aria-label="Toggle dark mode">🌓</button>
        <button type="button" id="signout" class="ghost" aria-label="Sign out">Sign out</button>
      </div>
    </div>
    <main class="wrap">
      <section class="card shift">
        <div class="row">
          <select id="vt" aria-label="Vehicle type">
            <option value="">Vehicle type</option>
            ${VEHICLES.map((v) => `<option value="${v}" ${vehicleType === v ? 'selected' : ''}>${v}</option>`).join('')}
          </select>
          <button type="button" id="ping-loc" class="ghost" ${loading ? 'disabled' : ''}>Share location</button>
        </div>
        <div class="stats">
          <div class="stat"><span class="stat-num">${offers.length}</span><span class="stat-label">offers</span></div>
          <div class="stat"><span class="stat-num">${myJobs.length}</span><span class="stat-label">active jobs</span></div>
          <div class="stat"><span class="stat-num">${notifications.filter((n) => !n.read).length}</span><span class="stat-label">unread</span></div>
        </div>
      </section>

      <nav class="tabs" role="tablist">
        ${TABS.map((t) => {
          const n = tabCount(t.id);
          return `<button type="button" data-tab="${t.id}" class="tab-btn${activeTab === t.id ? ' active' : ''}" role="tab" aria-selected="${activeTab === t.id}">${t.label}${n ? ` <span class="pill">${n}</span>` : ''}</button>`;
        }).join('')}
      </nav>

      <div id="tab-content"></div>

      <p class="status ${statusTone}" role="status">${escapeHtml(statusMsg)}</p>
    </main>
  `;

  const tc = document.getElementById('tab-content')!;
  if (activeTab === 'offers') renderOffers(tc);
  else if (activeTab === 'jobs') renderJobs(tc);
  else if (activeTab === 'deliver') renderDeliver(tc);
  else if (activeTab === 'earnings') renderEarnings(tc);
  else if (activeTab === 'welfare') renderWelfare(tc);
  else if (activeTab === 'notifications') renderNotifications(tc);

  bindEvent(document.querySelector('#signout'), 'click', () => { void logout(); });
  bindEvent(document.querySelector('#toggle-theme'), 'click', () => {
    const cur = document.documentElement.classList.contains('dark') ? 'dark' : 'light';
    const next = cur === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('faltu_rider_theme', next); } catch { /* noop */ }
    document.documentElement.classList.toggle('dark', next === 'dark');
  });
  document.querySelector('#vt')?.addEventListener('change', (e) => {
    vehicleType = (e.target as HTMLSelectElement).value;
  });
  bindEvent(document.querySelector('#ping-loc'), 'click', () => {
    if (!navigator.geolocation) { setStatus('Geolocation not supported', 'err'); return; }
    loading = true; render();
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const vt = (document.querySelector('#vt') as HTMLSelectElement).value || undefined;
        void client().updateDispatchLocation(pos.coords.latitude, pos.coords.longitude, vt)
          .then((loc) => setStatus(`Location ${loc.lat.toFixed(3)}, ${loc.lng.toFixed(3)}${loc.vehicleType ? ', ' + loc.vehicleType : ''}`))
          .catch((e) => setStatus(errText(e), 'err')).finally(() => { loading = false; render(); });
      },
      (err) => { loading = false; render(); setStatus(`Location error: ${err.message}`, 'err'); },
      // First indoors fix takes 30-60s (lesson from GPS_FIX_TIMEOUT_MS in
      // delivery-mobile/src/api.ts) — 10s fails almost every time.
      { enableHighAccuracy: true, timeout: 30_000, maximumAge: 15_000 },
    );
  });
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    bindEvent(btn, 'click', () => { activeTab = (btn as HTMLElement).dataset['tab'] as Tab; render(); });
  });
}

function renderOffers(tc: HTMLElement) {
  tc.innerHTML = `
    <section class="card">
      <h2>Offers (${offers.length})</h2>
      <p class="muted">Accept before the countdown ends — offers auto-expire after 30s.</p>
      <table>
        <thead><tr><th>Order</th><th>Expires</th><th></th></tr></thead>
        <tbody>
          ${offers.length ? offers.map((of) => {
            const ms = Math.max(0, new Date(of.expiresAt).getTime() - Date.now());
            const urg = urgencyBorder(ms / 60000);
            return `<tr class="${urg === 'none' ? '' : `u-${urg}`}"><td><code>${short(of.orderId)}</code></td><td><span class="countdown" data-expires="${new Date(of.expiresAt).getTime()}">${(ms / 1000).toFixed(0)}s</span></td><td class="actions"><button type="button" data-accept-offer="${of.orderId}" ${loading ? 'disabled' : ''}>Accept</button> <button type="button" data-decline-offer="${of.orderId}" class="ghost" ${loading ? 'disabled' : ''}>Decline</button></td></tr>`;
          }).join('') : '<tr><td colspan="3" class="empty">No open offers — new jobs arrive here live.</td></tr>'}
        </tbody>
      </table>
    </section>`;

  document.querySelectorAll('[data-accept-offer]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['acceptOffer']!;
      loading = true; render();
      void client().acceptDispatchOffer(id).then(() => refresh()).then(() => setStatus(`Accepted offer for ${short(id)}`)).catch((e) => setStatus(errText(e), 'err')).finally(() => { loading = false; render(); });
    });
  });
  document.querySelectorAll('[data-decline-offer]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['declineOffer']!;
      loading = true; render();
      void client().declineDispatchOffer(id).then(() => refresh()).then(() => setStatus(`Declined offer for ${short(id)}`)).catch((e) => setStatus(errText(e), 'err')).finally(() => { loading = false; render(); });
    });
  });
}

function renderJobs(tc: HTMLElement) {
  tc.innerHTML = `
    <section class="card">
      <h2>My jobs (${myJobs.length})</h2>
      <p class="muted">ASSIGNED / PICKED_UP / IN_TRANSIT</p>
      <table>
        <thead><tr><th>Order</th><th>Status</th><th>Total</th></tr></thead>
        <tbody>
          ${myJobs.length ? myJobs.map((j) => `
            <tr>
              <td><code>${short(String(j.id))}</code></td>
              <td>${badge(j.status)}</td>
              <td>${j.totalPaisa != null ? formatPaisa(Number(j.totalPaisa)) : '—'}</td>
            </tr>`).join('') : '<tr><td colspan="3" class="empty">No active jobs — accept an offer to start.</td></tr>'}
        </tbody>
      </table>
    </section>
    <section class="card">
      <h2>Dispatch board (${dispatchQueue.length})</h2>
      <p class="muted">PACKED / ASSIGNED in your store</p>
      <table>
        <thead><tr><th>Order</th><th>Status</th><th>Rider</th></tr></thead>
        <tbody>
          ${dispatchQueue.length ? dispatchQueue.map((q) => {
            const rid = q.assignment?.riderId ? short(String(q.assignment.riderId)) : '—';
            const mineRow = me?.sub && q.assignment?.riderId === me.sub;
            return `<tr><td><code>${short(String(q.id))}</code>${mineRow ? ' <span class="badge badge-info">you</span>' : ''}</td><td>${badge(q.status)}</td><td class="muted">${escapeHtml(rid)}</td></tr>`;
          }).join('') : '<tr><td colspan="3" class="empty">Nothing packed or assigned yet.</td></tr>'}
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
      <h2>My deliveries (${myOrders.length})</h2>
      <table>
        <thead><tr><th>Id</th><th>Status</th><th>Total</th><th>Items</th><th>Note</th><th></th></tr></thead>
        <tbody>
          ${myOrders.length ? myOrders.map((o) => {
            const st = String(o.status);
            const note = o.deliveryNote ? String(o.deliveryNote).slice(0, 32) : '—';
            const items = (o.items ?? []).map((it) => `${it.quantity}× ${short(String(it.productId))}${it.substituteOfProductId ? ' ⇄' : ''}`).join(' · ') || '—';
            let actions = '';
            if (st === 'ASSIGNED') actions = `<button type="button" data-pickup="${o.id}" ${loading ? 'disabled' : ''}>Pick up</button>`;
            else if (st === 'PICKED_UP') actions = `<button type="button" data-transit="${o.id}" ${loading ? 'disabled' : ''}>In transit</button>`;
            else if (st === 'IN_TRANSIT') actions = `<button type="button" data-deliver="${o.id}" ${loading ? 'disabled' : ''}>Delivered</button> <button type="button" class="danger" data-fail="${o.id}" ${loading ? 'disabled' : ''}>Failed</button>`;
            else if (st === 'FAILED_DELIVERY') actions = `<button type="button" data-return="${o.id}" ${loading ? 'disabled' : ''}>Returned</button> <button type="button" class="ghost" data-reattempt="${o.id}" ${loading ? 'disabled' : ''}>Re-attempt</button>`;
            else if (st === 'DELIVERED' || st === 'RETURNED') actions = `<span class="badge badge-ok">done</span>`;
            return `<tr><td><code title="${escapeHtml(String(o.id))}">${short(String(o.id))}</code></td><td>${badge(st)}</td><td>${o.totalPaisa != null ? formatPaisa(Number(o.totalPaisa)) : '—'}</td><td class="muted">${escapeHtml(items)}</td><td class="muted">${escapeHtml(note)}</td><td class="actions">${actions}</td></tr>`;
          }).join('') : '<tr><td colspan="6" class="empty">No active deliveries assigned to you.</td></tr>'}
        </tbody>
      </table>
      <p class="muted tiny">Map deep links need store/customer coordinates — not exposed by the API yet.</p>
    </section>`;

  document.querySelectorAll('[data-pickup]').forEach((btn) => {
    bindEvent(btn, 'click', () => { const id = (btn as HTMLElement).dataset['pickup']!; loading = true; render(); void client().transitionOrderStatus(id, 'PICKED_UP').then(() => refresh()).then(() => setStatus(`Picked up ${short(id)}`)).catch((e) => setStatus(errText(e), 'err')).finally(() => { loading = false; render(); }); });
  });
  document.querySelectorAll('[data-transit]').forEach((btn) => {
    bindEvent(btn, 'click', () => { const id = (btn as HTMLElement).dataset['transit']!; loading = true; render(); void client().transitionOrderStatus(id, 'IN_TRANSIT').then(() => refresh()).then(() => setStatus(`In transit ${short(id)}`)).catch((e) => setStatus(errText(e), 'err')).finally(() => { loading = false; render(); }); });
  });
  document.querySelectorAll('[data-deliver]').forEach((btn) => {
    bindEvent(btn, 'click', () => { const id = (btn as HTMLElement).dataset['deliver']!; loading = true; render(); void client().transitionOrderStatus(id, 'DELIVERED').then(() => refresh()).then(() => setStatus(`Delivered ${short(id)}`)).catch((e) => setStatus(errText(e), 'err')).finally(() => { loading = false; render(); }); });
  });
  document.querySelectorAll('[data-fail]').forEach((btn) => {
    bindEvent(btn, 'click', () => { const id = (btn as HTMLElement).dataset['fail']!; loading = true; render(); void client().transitionOrderStatus(id, 'FAILED_DELIVERY').then(() => refresh()).then(() => setStatus(`Failed delivery ${short(id)}`)).catch((e) => setStatus(errText(e), 'err')).finally(() => { loading = false; render(); }); });
  });
  document.querySelectorAll('[data-return]').forEach((btn) => {
    bindEvent(btn, 'click', () => { const id = (btn as HTMLElement).dataset['return']!; loading = true; render(); void client().transitionOrderStatus(id, 'RETURNED').then(() => refresh()).then(() => setStatus(`Returned ${short(id)}`)).catch((e) => setStatus(errText(e), 'err')).finally(() => { loading = false; render(); }); });
  });
  document.querySelectorAll('[data-reattempt]').forEach((btn) => {
    bindEvent(btn, 'click', () => { const id = (btn as HTMLElement).dataset['reattempt']!; loading = true; render(); void client().transitionOrderStatus(id, 'RE_ATTEMPT').then(() => refresh()).then(() => setStatus(`Re-attempt ${short(id)}`)).catch((e) => setStatus(errText(e), 'err')).finally(() => { loading = false; render(); }); });
  });
}

function renderEarnings(tc: HTMLElement) {
  tc.innerHTML = `
    <section class="card">
      <h2>Earnings</h2>
      ${earnings ? `
        <div class="stats">
          <div class="stat"><span class="stat-num">${formatPaisa(earnings.currentWeek.grossPaisa)}</span><span class="stat-label">gross this week</span></div>
          <div class="stat"><span class="stat-num">${formatPaisa(earnings.currentWeek.netPaisa)}</span><span class="stat-label">net this week</span></div>
          <div class="stat"><span class="stat-num">${earnings.currentWeek.orderCount}</span><span class="stat-label">deliveries</span></div>
          <div class="stat"><span class="stat-num">${formatPaisa(earnings.pendingPayouts)}</span><span class="stat-label">pending payout</span></div>
        </div>
        <p class="muted">${earnings.lastSettledWeek ? `Last settled <code>${escapeHtml(earnings.lastSettledWeek.week)}</code> · ${formatPaisa(earnings.lastSettledWeek.netPaisa)}` : 'No settled weeks yet.'}</p>
      ` : '<p class="empty">Nothing to show yet.</p>'}
      <p class="muted tiny">Payouts run through the admin settlement cycle — no self-serve cash-out yet.</p>
    </section>`;
}

function renderWelfare(tc: HTMLElement) {
  tc.innerHTML = `
    <section class="card">
      <h2>Welfare fund (Karnataka act)</h2>
      ${welfare ? `
        <p class="muted">Accruals per ride: ₹0.50/2W · ₹0.75/3W · ₹1.00/4W.</p>
        <table>
          <thead><tr><th>Quarter</th><th>Rides</th><th>Fee</th></tr></thead>
          <tbody>
            ${welfare.quarters.length ? welfare.quarters.map((q) => `<tr><td><code>${escapeHtml(q.quarter)}</code></td><td>${q.rides}</td><td>${formatPaisa(q.feePaisa)}</td></tr>`).join('') : '<tr><td colspan="3" class="empty">No accruals yet.</td></tr>'}
          </tbody>
        </table>
        <p class="muted">Total: <strong>${welfare.totalRides} rides</strong> · ${formatPaisa(welfare.totalPaisa)} accrued</p>
        <p class="muted" style="margin-top:.75rem">Latest rides</p>
        <table>
          <thead><tr><th>Order</th><th>Fee</th><th>State</th></tr></thead>
          <tbody>
            ${welfare.rows.length ? welfare.rows.slice(0, 8).map((r) => `<tr><td><code>${short(r.orderId)}</code></td><td>${formatPaisa(r.feePaisa)}</td><td class="muted">${escapeHtml(r.state)}</td></tr>`).join('') : '<tr><td colspan="3" class="empty">No rides yet.</td></tr>'}
          </tbody>
        </table>` : '<p class="empty">Nothing to show yet.</p>'}
    </section>`;
}

function renderNotifications(tc: HTMLElement) {
  tc.innerHTML = `
    <section class="card">
      <h2>Notifications (${notifications.length})</h2>
      ${notifications.length ? `<table>
        <thead><tr><th>Type</th><th>Title</th><th>Body</th><th></th></tr></thead>
        <tbody>
          ${notifications.map((n) => `<tr class="${n.read ? '' : 'unread'}"><td>${badge(n.type)}</td><td>${escapeHtml(n.title)}</td><td class="muted ellipsis">${escapeHtml(n.body)}</td><td>${n.read ? '<span class="muted">read</span>' : '<span class="dot-badge" title="Unread"></span>'}</td></tr>`).join('')}
        </tbody>
      </table>` : '<p class="empty">No notifications yet.</p>'}
    </section>`;
}

function connectSocket(): void {
  if (!token) return;
  void fetch(`${API_BASE}/auth/me`, { headers: { authorization: `Bearer ${token}` }, credentials: 'include' })
    .then((r) => r.json())
    .then((b: { sub?: string; userId?: string }) => {
      const sub = b.userId ?? b.sub;
      if (!sub) return;
      ws?.close();
      ws = connectOpsSocket({
        url: WS_URL,
        getToken: () => token || null,
        getChannel: () => `user:${sub}`,
        onEvent: () => { if (token) void refresh().catch(() => undefined); },
      });
    })
    .catch(() => undefined);
}

document.documentElement.classList.toggle('dark',
  darkModeDefault({ load: () => { try { return localStorage.getItem('faltu_rider_theme') ?? localStorage.getItem('faltu_theme'); } catch { return null; } } }) === 'dark',
);
const styleEl = document.createElement('style');
styleEl.textContent = thumbZoneCss();
document.head.appendChild(styleEl);

void restoreBrowserSession(API_BASE).then((restored) => {
  token = restored ?? '';
  render();
  if (token) void refresh().then(() => connectSocket()).catch((e) => setStatus(errText(e), 'err'));
});

/** Live offer countdown — text + urgency only, no full re-render. */
setInterval(() => {
  document.querySelectorAll<HTMLElement>('[data-expires]').forEach((el) => {
    const ms = Math.max(0, Number(el.dataset['expires']) - Date.now());
    el.textContent = `${(ms / 1000).toFixed(0)}s`;
    const row = el.closest('tr');
    if (row) {
      row.classList.remove('u-amber', 'u-red');
      const urg = urgencyBorder(ms / 60000);
      if (urg !== 'none') row.classList.add(`u-${urg}`);
    }
  });
}, 1000);
setInterval(() => { if (token) void refresh().catch(() => undefined); }, 120_000);
