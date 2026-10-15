/**
 * Faltu Restaurant — the restaurant partner console (Mode F, Zomato shape).
 * Accept → prepare → ready, plus intake pause/resume. The stock surface is
 * intentionally absent: a cuisine store has no StockSlot rows (ETERNAL_SPLIT),
 * so there is no restock/read path to show. Kitchen role JWT only.
 */
import { createApiClient, } from '@faltu/api-client';
import '@faltu/web-tokens/tokens.css';
import '@faltu/web-tokens/components.css';
import './style.css';
import { darkModeDefault, escapeHtml, short, bindEvent, } from '@faltu/utils/ui';
import { classifyDelay, delayLabel, elapsedSeconds, formatElapsed, prepStartFor, } from '@faltu/utils/kds';
import { connectOpsSocket } from '@faltu/utils/ws';
import { primaryCta, storeStatusLabel, intakeAction, bucketOf } from './labels.js';
const API_BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';
const WS_URL = import.meta.env.VITE_WS_URL ?? 'ws://localhost:3001';
const root = document.querySelector('#app');
if (!root)
    throw new Error('#app missing');
const BUCKET_LABELS = {
    NEW: 'New',
    ACCEPTED: 'Accepted',
    PREPARING: 'Preparing',
    READY: 'Ready',
    HANDED_OFF: 'Handed off',
    COMPLETED: 'Completed',
    CANCELLED: 'Cancelled',
};
let token = (() => { try {
    return localStorage.getItem('faltu_restaurant_token') ?? '';
}
catch {
    return '';
} })();
let me = null;
let store = null;
let orders = [];
let notifications = [];
let tokenDraft = token;
let loading = false;
let toastTimer = null;
let wsLive = false;
/** Order ids last seen awaiting acceptance — drives the new-order chime. */
let seenNew = new Set();
let timerId = null;
let audioCtx = null;
/** 401 on a bearer request: wipe the stored session back to the login card. */
function sessionExpired() {
    token = '';
    tokenDraft = '';
    me = null;
    store = null;
    orders = [];
    notifications = [];
    loading = false;
    try {
        localStorage.removeItem('faltu_restaurant_token');
    }
    catch { /* private mode */ }
    render();
    setStatus('Session expired — sign in again');
}
function client() {
    return createApiClient({ baseUrl: API_BASE, getToken: () => token || null, onUnauthorized: sessionExpired });
}
/** Auto-dismissing toast; #status lives outside the re-rendered subtree. */
function setStatus(msg) {
    const el = document.getElementById('status');
    if (el) {
        el.textContent = msg;
        el.classList.toggle('toast', !!msg);
    }
    if (toastTimer)
        clearTimeout(toastTimer);
    if (msg) {
        toastTimer = setTimeout(() => { toastTimer = null; setStatus(''); }, 4500);
    }
}
function friendlyError(e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/403|forbidden/i.test(msg))
        return 'Not permitted for the kitchen role — use a kitchen token';
    if (/401|unauthor/i.test(msg))
        return 'Session expired — sign in again';
    return msg;
}
function actionFailed(e) {
    loading = false;
    render();
    setStatus(friendlyError(e));
}
/** Tick server-anchored prep clocks in place — never re-render the board. */
function tickTimers() {
    const now = Date.now();
    const byId = new Map(orders.map((o) => [String(o.id), o]));
    document.querySelectorAll('[data-timer-prep]').forEach((el) => {
        const o = byId.get(el.dataset['timerPrep'] ?? '');
        if (!o)
            return;
        const sec = elapsedSeconds(prepStartFor(o), now);
        const band = classifyDelay(sec == null ? 0 : Math.floor(sec / 60));
        const label = delayLabel(band);
        el.textContent = `${label ? `${label} ` : ''}${formatElapsed(sec) || '—'}`;
        el.classList.toggle('status-warning', band !== 'NORMAL');
    });
}
function startTimer() {
    if (timerId)
        return;
    timerId = setInterval(tickTimers, 1000);
}
function stopTimer() {
    if (!timerId)
        return;
    clearInterval(timerId);
    timerId = null;
}
/** Short chime when an order arrives awaiting acceptance. */
function playAlert() {
    try {
        if (!audioCtx)
            audioCtx = new AudioContext();
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.frequency.value = 880;
        gain.gain.value = 0.15;
        osc.start();
        gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.3);
        osc.stop(audioCtx.currentTime + 0.3);
    }
    catch { /* audio not available */ }
}
/**
 * Chime once per newly-arrived order. Suppressed on the first pass after login
 * so an existing queue does not fire a burst.
 */
function announceNewOrders() {
    const current = new Set(orders.filter((o) => bucketOf(String(o.status)) === 'NEW').map((o) => String(o.id)));
    if (seenNew.size === 0 && current.size > 0) {
        seenNew = current;
        return;
    }
    const fresh = [...current].filter((id) => !seenNew.has(id));
    if (fresh.length > 0)
        playAlert();
    seenNew = current;
}
async function refresh() {
    const api = client();
    me = await api.me();
    const sid = String(me?.storeId ?? '');
    orders = await api.listOrders().catch(() => []);
    // The restaurant board only drives orders the kitchen role can still act on.
    orders = orders.filter((o) => {
        const b = bucketOf(String(o.status));
        return b === 'NEW' || b === 'ACCEPTED' || b === 'PREPARING';
    });
    try {
        store = await api.getStore(sid);
    }
    catch {
        store = null;
    }
    try {
        notifications = await api.listNotifications({ limit: 50 });
    }
    catch {
        notifications = [];
    }
    announceNewOrders();
    render();
}
/** Active orders the partner can still act on, newest first. */
function boardOrders() {
    return [...orders].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}
/** Merchant reject reasons offered on the board (mirrors merchantRejectOrder). */
const REJECT_REASONS = [
    { code: 'IOOS', label: 'Item unavailable', needsItems: true },
    { code: 'KITCHEN_CLOSED', label: 'Kitchen closed', needsItems: false },
    { code: 'TOO_BUSY', label: 'Too busy', needsItems: false },
    { code: 'OTHER', label: 'Other', needsItems: false },
];
/** Statuses where the kitchen may still refuse (before it starts moving). */
const REJECTABLE = new Set(['PAYMENT_CONFIRMED', 'STORE_ACCEPTED']);
function renderBoard() {
    const shown = boardOrders();
    const rows = shown.length
        ? shown
            .map((o) => {
            const id = String(o.id);
            const st = String(o.status);
            const b = bucketOf(st);
            const cta = primaryCta(st);
            const timer = b === 'PREPARING'
                ? ` <span class="badge status-info" data-timer-prep="${id}">—</span>`
                : '';
            // KPT is declared once, on accept; the steward never re-enters it.
            const accept = cta && cta.to === 'STORE_ACCEPTED'
                ? `<button type="button" data-cta="${id}" data-to="${cta.to}"${loading ? ' disabled' : ''}>${cta.label}</button> <input aria-label="Prep minutes for ${short(id)}" type="number" min="1" max="180" value="15" data-prep="${id}" style="width:4.5rem"${loading ? ' disabled' : ''}>`
                : cta
                    ? `<button type="button" data-cta="${id}" data-to="${cta.to}"${loading ? ' disabled' : ''}>${cta.label}</button>`
                    : '<span class="muted">waiting for rider</span>';
            const prep = o.prepMinutes != null
                ? ` <span class="badge">prep ${o.prepMinutes}m</span>`
                : b === 'PREPARING'
                    ? ''
                    : '';
            const declines = REJECTABLE.has(st)
                ? REJECT_REASONS.map((r) => {
                    const items = r.needsItems
                        ? ` data-reject-items="${id}:${r.code}" data-item="${(o.items ?? [])
                            .map((i) => ({ productId: String(i.productId), name: i.name ?? short(String(i.productId)) }))
                            .map((it) => it.productId)
                            .join(',')}"`
                        : '';
                    return `<button type="button" class="ghost" data-reject="${id}" data-code="${r.code}"${items}${loading ? ' disabled' : ''}>${r.label}</button>`;
                }).join(' ')
                : '';
            // Buyer cancel parked by the kitchen's own accept (Zomato MAC).
            const mac = o.mac === 'PENDING'
                ? `<button type="button" data-mac="${id}" data-decision="confirm"${loading ? ' disabled' : ''}>Confirm cancel</button> <button type="button" class="ghost" data-mac="${id}" data-decision="deny"${loading ? ' disabled' : ''}>Keep order</button>`
                : '';
            return `
          <tr>
            <td><code>${short(id)}</code></td>
            <td><span class="badge ${b === 'NEW' ? 'status-warning' : b === 'PREPARING' ? 'status-info' : ''}">${BUCKET_LABELS[b] ?? b}</span></td>
            <td>${(o.items ?? []).length} items${prep}</td>
            <td>${accept}${timer} ${declines}${mac ? ` ${mac}` : ''}</td>
          </tr>`;
        })
            .join('')
        : '<tr><td colspan="4" class="muted">No active orders</td></tr>';
    return `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Orders (${shown.length})</h2>
      <table>
        <thead><tr><th scope="col">Id</th><th scope="col">Status</th><th scope="col">Items</th><th scope="col">Actions</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <p class="muted" style="margin:.5rem 0 0;font-size:.85rem">Restaurant orders skip stock reserve — the kitchen owns its own food (Mode F).</p>
    </section>`;
}
/** KPT the steward typed beside the Accept button (absent on other transitions). */
function prepMinutesFor(id) {
    const el = document.querySelector(`[data-prep="${id}"]`);
    const n = Number(el?.value ?? '');
    return Number.isFinite(n) && n >= 1 && n <= 180 ? { prepMinutes: Math.floor(n) } : undefined;
}
function renderIntake() {
    const intake = storeStatusLabel(store?.intakeMode, store?.isOpen);
    const action = intakeAction(store?.intakeMode);
    return `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Intake</h2>
      <p class="row" style="gap:.5rem;align-items:center">
        <span class="badge ${intake === 'Open' ? 'status-success' : 'status-warning'}">${escapeHtml(intake)}</span>
        ${action ? `<button type="button" class="ghost" data-intake="${action.to}"${loading ? ' disabled' : ''}>${action.label}</button>` : ''}
      </p>
      <p class="muted" style="margin:0;font-size:.85rem">Pausing stops new orders reaching this kitchen. Existing prep continues.</p>
    </section>`;
}
function renderNotifications() {
    const unread = notifications.filter((n) => !n.read).length;
    const body = notifications.length
        ? notifications
            .map((n) => `<tr class="${n.read ? '' : 'unread'}">
            <td class="muted">${escapeHtml(n.title)}</td>
            <td class="muted">${escapeHtml(n.body)}</td>
            <td>${n.read ? '' : `<button type="button" class="ghost" data-markread="${n.id}">Mark read</button>`}</td>
          </tr>`)
            .join('')
        : '<tr><td colspan="3" class="muted">No notifications</td></tr>';
    return `
    <section class="card">
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:.4rem">
        <h2 style="margin:0;font-size:1rem">Notifications (${notifications.length})</h2>
        ${unread ? `<button type="button" class="ghost" id="markall">Mark all read</button>` : ''}
      </div>
      <table>
        <thead><tr><th scope="col">Title</th><th scope="col">Body</th><th scope="col">Actions</th></tr></thead>
        <tbody>${body}</tbody>
      </table>
    </section>`;
}
function render() {
    const themeLabel = document.documentElement.classList.contains('dark') ? 'Light mode' : 'Dark mode';
    root.innerHTML = `
    <a class="skip-link" href="#restaurant-main">Skip to content</a>
    <main class="wrap" id="restaurant-main" tabindex="-1" aria-busy="${loading}">
      <h1>Faltu Restaurant</h1>
      <p class="muted">Partner console · ${escapeHtml(API_BASE)} · <code>pnpm mint-token kitchen</code>
        <span class="badge" id="live" role="status">${wsLive ? 'LIVE' : 'SYNCING'}</span>
        <button type="button" class="ghost" id="themeToggle" aria-label="${themeLabel} — toggle theme">${themeLabel}</button>
      </p>

      <section class="card">
        <label for="token">Kitchen JWT</label>
        <textarea id="token" rows="2">${escapeHtml(tokenDraft)}</textarea>
        <div class="row">
          <button type="button" id="save">Save &amp; load</button>
          <button type="button" id="reload" class="ghost">Reload</button>
        </div>
        ${me ? `<p class="muted">role <span class="badge">${escapeHtml(me.role)}</span> store <code>${escapeHtml(String(me.storeId ?? '—'))}</code></p>` : ''}
      </section>

      ${renderBoard()}
      ${renderIntake()}
      ${renderNotifications()}
    </main>
  `;
    bindEvent(document.querySelector('#token'), 'input', () => {
        tokenDraft = document.querySelector('#token').value;
    });
    bindEvent(document.querySelector('#save'), 'click', () => {
        token = document.querySelector('#token').value.trim();
        tokenDraft = token;
        localStorage.setItem('faltu_restaurant_token', token);
        void refresh().then(() => setStatus('Loaded')).catch((e) => setStatus(friendlyError(e)));
    });
    bindEvent(document.querySelector('#reload'), 'click', () => {
        void refresh().then(() => setStatus('Reloaded')).catch((e) => setStatus(friendlyError(e)));
    });
    bindEvent(document.querySelector('#markall'), 'click', () => {
        loading = true;
        render();
        void client()
            .markAllNotificationsRead()
            .then(() => refresh())
            .then(() => { loading = false; render(); setStatus('All marked read'); })
            .catch(actionFailed);
    });
    bindEvent(document.querySelector('#themeToggle'), 'click', () => {
        const dark = document.documentElement.classList.toggle('dark');
        try {
            localStorage.setItem('faltu_restaurant_theme', dark ? 'dark' : 'light');
        }
        catch { /* private mode */ }
        render();
    });
    document.querySelectorAll('[data-cta]').forEach((btn) => {
        bindEvent(btn, 'click', () => {
            const id = btn.dataset['cta'];
            const to = btn.dataset['to'];
            loading = true;
            render();
            void client()
                .transitionOrderStatus(id, to, prepMinutesFor(id))
                .then(() => refresh())
                .then(() => { loading = false; render(); setStatus(`Order ${to}`); })
                .catch(actionFailed);
        });
    });
    document.querySelectorAll('[data-reject]').forEach((btn) => {
        bindEvent(btn, 'click', () => {
            const id = btn.dataset['reject'];
            const code = btn.dataset['code'];
            const asItems = (btn.dataset['reject-items'] ?? '').split(':');
            const items = asItems[1] ? asItems[1].split(',').filter(Boolean) : [];
            const needsItems = asItems[1] !== undefined;
            if (needsItems && items.length === 0) {
                setStatus('Pick the items you cannot cook first');
                return;
            }
            if (!confirm(`Refuse order ${short(id)} (${code})?`))
                return;
            loading = true;
            render();
            void client()
                .merchantRejectOrder(id, needsItems ? { code, productIds: items } : { code })
                .then(() => refresh())
                .then(() => { loading = false; render(); setStatus(`Refused ${short(id)}`); })
                .catch(actionFailed);
        });
    });
    document.querySelectorAll('[data-mac]').forEach((btn) => {
        bindEvent(btn, 'click', () => {
            const id = btn.dataset['mac'];
            const decision = btn.dataset['decision'];
            if (!confirm(`${decision === 'confirm' ? 'Confirm the buyer cancel' : 'Keep the order'} for ${short(id)}?`))
                return;
            loading = true;
            render();
            void client()
                .decideMerchantCancel(id, decision)
                .then(() => refresh())
                .then(() => { loading = false; render(); setStatus(decision === 'confirm' ? `Cancelled ${short(id)}` : `Kept ${short(id)}`); })
                .catch(actionFailed);
        });
    });
    document.querySelectorAll('[data-intake]').forEach((btn) => {
        bindEvent(btn, 'click', () => {
            const to = btn.dataset['intake'];
            const sid = String(me?.storeId ?? '');
            if (!sid) {
                setStatus('No store on token');
                return;
            }
            loading = true;
            render();
            void client()
                .setStoreIntake(sid, to)
                .then(() => refresh())
                .then(() => { loading = false; render(); setStatus(`Intake ${to}`); })
                .catch(actionFailed);
        });
    });
    document.querySelectorAll('[data-markread]').forEach((btn) => {
        bindEvent(btn, 'click', () => {
            const id = btn.dataset['markread'];
            loading = true;
            render();
            void client()
                .markNotificationRead(id)
                .then(() => refresh())
                .then(() => { loading = false; render(); })
                .catch(actionFailed);
        });
    });
}
// Dark mode default (ops app)
document.documentElement.classList.toggle('dark', darkModeDefault({ load: () => { try {
        return localStorage.getItem('faltu_restaurant_theme');
    }
    catch {
        return null;
    } } }) === 'dark');
render();
if (token)
    void refresh().catch((e) => setStatus(friendlyError(e)));
startTimer();
connectOpsSocket({
    url: WS_URL,
    getToken: () => token || null,
    onEvent: () => { if (token)
        void refresh().catch(() => undefined); },
    onStatus: (state) => {
        wsLive = state === 'open';
        const badge = document.querySelector('#live');
        if (badge)
            badge.textContent = wsLive ? 'LIVE' : 'SYNCING';
    },
});
setInterval(() => { if (token)
    void refresh().catch(() => undefined); }, 120_000);
//# sourceMappingURL=main.js.map