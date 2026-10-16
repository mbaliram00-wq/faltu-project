/**
 * Faltu Restaurant — the restaurant partner console (Mode F, Zomato shape).
 * Accept → prepare → ready, plus intake pause/resume. The stock surface is
 * intentionally absent: a cuisine store has no StockSlot rows (ETERNAL_SPLIT),
 * so there is no restock/read path to show. Serves kitchen/partner/manager/admin
 * JWTs; other roles get a signpost instead of a board (CONSOLE_ROLES).
 */
import {
  createApiClient,
  type AuthUser,
  type Notification,
  type Order,
  type Store,
} from '@faltu/api-client';
import '@faltu/web-tokens/tokens.css';
import '@faltu/web-tokens/components.css';
import './style.css';
import {
  darkModeDefault,
  escapeHtml,
  short,
  bindEvent,
} from '@faltu/utils/ui';
import {
  classifyDelay,
  delayLabel,
  elapsedSeconds,
  formatElapsed,
  prepStartFor,
  sortForKitchen,
} from '@faltu/utils/kds';
import { connectOpsSocket } from '@faltu/utils/ws';
import { primaryCta, storeStatusLabel, intakeAction, bucketOf, ticketLines } from './labels.js';
import { awaitingIds, freshIds, shouldChime } from './alerts.js';
import { ticketPrintHtml } from './ticket-print.js';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';
const WS_URL = (import.meta.env.VITE_WS_URL as string | undefined) ?? 'ws://localhost:3001';
const root = document.querySelector('#app');
if (!root) throw new Error('#app missing');

const BUCKET_LABELS: Record<string, string> = {
  NEW: 'New',
  ACCEPTED: 'Accepted',
  PREPARING: 'Preparing',
  READY: 'Ready',
  HANDED_OFF: 'Handed off',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

const ALERTS_KEY = 'faltu_restaurant_alerts';
/** Repeat the chime this often while a paid order still waits for acceptance. */
const CHIME_REPEAT_MS = 20_000;

let token = (() => { try { return localStorage.getItem('faltu_restaurant_token') ?? ''; } catch { return ''; } })();
let me: AuthUser | null = null;
let store: Store | null = null;
let orders: Order[] = [];
let notifications: Notification[] = [];
let tokenDraft = token;
/** KPT drafts by order id — a live-board re-render must not discard typing. */
const prepDrafts = new Map<string, string>();
let loading = false;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let wsLive = false;
/** Order ids last seen awaiting acceptance — drives the new-order chime. */
let seenNew: Set<string> | null = null;
/** Kitchen tickets the steward has expanded on the board. */
let expandedIds = new Set<string>();
/** IOOS picker (P5): the order whose dish list is open + the dishes ticked. */
let ioosPick: { id: string; selected: Set<string> } | null = null;
/** Persisted alert mute (P2). */
let muted = (() => { try { return localStorage.getItem(ALERTS_KEY) === 'off'; } catch { return false; } })();
let lastChimeAt = 0;
let timerId: ReturnType<typeof setInterval> | null = null;
let audioCtx: AudioContext | null = null;

/** 401 on a bearer request: wipe the stored session back to the login card. */
function sessionExpired(): void {
  token = '';
  tokenDraft = '';
  me = null;
  store = null;
  orders = [];
  notifications = [];
  loading = false;
  try { localStorage.removeItem('faltu_restaurant_token'); } catch { /* private mode */ }
  render();
  setStatus('Session expired — sign in again');
}

function client() {
  return createApiClient({ baseUrl: API_BASE, getToken: () => token || null, onUnauthorized: sessionExpired });
}

/** Auto-dismissing toast; #status lives outside the re-rendered subtree. */
function setStatus(msg: string) {
  const el = document.getElementById('status');
  if (el) {
    el.textContent = msg;
    el.classList.toggle('toast', !!msg);
  }
  if (toastTimer) clearTimeout(toastTimer);
  if (msg) {
    toastTimer = setTimeout(() => { toastTimer = null; setStatus(''); }, 4500);
  }
}

function friendlyError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/403|forbidden/i.test(msg)) return `Not permitted for the ${String(me?.role ?? 'signed-in')} role`;
  if (/401|unauthor/i.test(msg)) return 'Session expired — sign in again';
  return msg;
}

function actionFailed(e: unknown): void {
  loading = false;
  render();
  setStatus(friendlyError(e));
}

/**
 * Print one kitchen ticket through the OS print dialog (P3). No printer SDK:
 * the browser/OS owns device discovery and paper size. Pop-up blocked → the
 * user gets a nudge instead of silence.
 */
function printTicket(o: Order): void {
  const w = window.open('', '_blank', 'width=420,height=640');
  if (!w) {
    setStatus('Pop-ups are blocked — allow pop-ups to print');
    return;
  }
  w.document.write(ticketPrintHtml(o, { storeName: store?.name }));
  w.document.close();
  w.focus();
  w.print();
}

/** Tick server-anchored clocks in place — never re-render the board. */
function tickTimers(): void {
  const now = Date.now();
  const byId = new Map(orders.map((o) => [String(o.id), o]));
  const paint = (el: HTMLElement, startIso: string | null | undefined) => {
    const sec = elapsedSeconds(startIso, now);
    const band = classifyDelay(sec == null ? 0 : Math.floor(sec / 60));
    const label = delayLabel(band);
    el.textContent = `${label ? `${label} ` : ''}${formatElapsed(sec) || '—'}`;
    el.classList.toggle('status-warning', band !== 'NORMAL');
  };
  document.querySelectorAll<HTMLElement>('[data-timer-prep]').forEach((el) => {
    const o = byId.get(el.dataset['timerPrep'] ?? '');
    if (o) paint(el, prepStartFor(o));
  });
  // Waiting-to-accept age: the accept lane needs the same delay bands as prep.
  document.querySelectorAll<HTMLElement>('[data-timer-new]').forEach((el) => {
    const o = byId.get(el.dataset['timerNew'] ?? '');
    if (o) paint(el, o.createdAt);
  });
}

function startTimer() {
  if (timerId) return;
  timerId = setInterval(tickTimers, 1000);
}

function stopTimer() {
  if (!timerId) return;
  clearInterval(timerId);
  timerId = null;
}

/** Short chime when an order arrives awaiting acceptance. */
function playAlert() {
  try {
    if (!audioCtx) audioCtx = new AudioContext();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.frequency.value = 880;
    gain.gain.value = 0.15;
    osc.start();
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.3);
    osc.stop(audioCtx.currentTime + 0.3);
  } catch { /* audio not available */ }
}

/**
 * Chime once per newly-arrived order. The first pass after login seeds
 * silently so an existing queue does not fire a burst.
 */
function announceNewOrders(): void {
  const { fresh, next } = freshIds(seenNew, awaitingIds(orders));
  if (fresh.length > 0 && !muted) {
    playAlert();
    lastChimeAt = Date.now();
  }
  seenNew = next;
}

/** Repeat the chime while a paid order still waits — stops once accepted. */
function chimeTick(): void {
  if (!shouldChime({
    hasAwaiting: awaitingIds(orders).length > 0,
    muted,
    lastChimeAt,
    now: Date.now(),
    repeatMs: CHIME_REPEAT_MS,
  })) return;
  playAlert();
  lastChimeAt = Date.now();
}

async function refresh() {
  const api = client();
  me = await api.me();
  // Wrong-role token: a buyer's own orders must not render as a board, and its
  // 90 pending rows must not drive the chime. The notice stands in for the board.
  if (!CONSOLE_ROLES.has(String(me?.role ?? ''))) {
    orders = [];
    notifications = [];
    store = null;
    render();
    return;
  }
  const sid = String(me?.storeId ?? '');
  orders = await api.listOrders().catch(() => []);
  // The restaurant board only drives orders the kitchen role can still act on.
  orders = orders.filter((o) => {
    const b = bucketOf(String(o.status));
    return b === 'NEW' || b === 'ACCEPTED' || b === 'PREPARING';
  });
  for (const id of [...prepDrafts.keys()]) {
    if (!orders.some((o) => String(o.id) === id)) prepDrafts.delete(id);
  }
  try { store = await api.getStore(sid); } catch { store = null; }
  try { notifications = await api.listNotifications({ limit: 50 }); } catch { notifications = []; }
  announceNewOrders();
  render();
}

/** Active orders the partner can still act on (shared KDS order: lane, then oldest first). */
function boardOrders(): Order[] {
  return sortForKitchen(orders);
}

/** Merchant reject reasons offered on the board (mirrors merchantRejectOrder). */
type RejectCode = 'IOOS' | 'KITCHEN_CLOSED' | 'TOO_BUSY' | 'OTHER';

const REJECT_REASONS: { code: RejectCode; label: string; needsItems: boolean }[] = [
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
          const timer =
            b === 'PREPARING'
              ? ` <span class="badge status-info" data-timer-prep="${id}">—</span>`
              : b === 'NEW'
                ? ` <span class="badge status-info" data-timer-new="${id}">—</span>`
                : '';
          // KPT is declared once, on accept; the steward never re-enters it.
          const accept =
            cta && cta.to === 'STORE_ACCEPTED'
              ? `<button type="button" data-cta="${id}" data-to="${cta.to}"${loading ? ' disabled' : ''}>${cta.label}</button> <input aria-label="Prep minutes for ${short(id)}" type="number" min="1" max="180" value="${escapeHtml(prepDrafts.get(id) ?? '15')}" data-prep="${id}" style="width:4.5rem"${loading ? ' disabled' : ''}>`
              : cta
                ? `<button type="button" data-cta="${id}" data-to="${cta.to}"${loading ? ' disabled' : ''}>${cta.label}</button>`
                : '<span class="muted">waiting for rider</span>';
          const prep =
            o.prepMinutes != null
              ? ` <span class="badge">prep ${o.prepMinutes}m</span>`
              : b === 'PREPARING'
                ? ''
                : '';
          // P5 IOOS: "Item unavailable" opens a per-dish picker; the other
          // reasons refuse immediately. The backend 86s exactly the ticked lines.
          const picking = REJECTABLE.has(st) && ioosPick?.id === String(id);
          const picker = picking
            ? `<div class="reject-picker" role="group" aria-label="Dishes unavailable in ${short(id)}">${(o.items ?? [])
                .map((i) => {
                  const pid = String(i.productId);
                  return `<label><input type="checkbox" data-ioos-item="${pid}"${
                    ioosPick?.selected.has(pid) ? ' checked' : ''
                  }> ${escapeHtml(String(i.name ?? short(pid)))}</label>`;
                })
                .join(' ')} <button type="button" data-ioos-go="${id}"${loading ? ' disabled' : ''}>Refuse &amp; 86 selected</button> <button type="button" class="ghost" data-ioos-cancel="${id}">Keep order</button></div>`
            : '';
          const declines =
            REJECTABLE.has(st) && !picking
              ? REJECT_REASONS.map((r) =>
                  r.needsItems
                    ? `<button type="button" class="ghost" data-ioos-start="${id}"${loading ? ' disabled' : ''}>${r.label}</button>`
                    : `<button type="button" class="ghost" data-reject="${id}" data-code="${r.code}"${loading ? ' disabled' : ''}>${r.label}</button>`,
                ).join(' ')
              : '';
          // Buyer cancel parked by the kitchen's own accept (Zomato MAC).
          const mac =
            o.mac === 'PENDING'
              ? `<button type="button" data-mac="${id}" data-decision="confirm"${loading ? ' disabled' : ''}>Confirm cancel</button> <button type="button" class="ghost" data-mac="${id}" data-decision="deny"${loading ? ' disabled' : ''}>Keep order</button>`
              : '';
          const isOpen = expandedIds.has(String(id));
          const lines = ticketLines(o);
          const count = lines.length;
          const detail = isOpen
            ? `<tr class="ticket-detail"><td colspan="4">
                ${
                  count
                    ? `<ul class="ticket-lines">${lines
                        .map(
                          (l) =>
                            `<li>${
                              l.veg === null
                                ? ''
                                : `<span class="veg-dot ${l.veg ? 'is-veg' : 'is-nonveg'}" role="img" aria-label="${l.veg ? 'Veg' : 'Non-veg'}"></span>`
                            }<strong>${l.qty}×</strong> ${escapeHtml(l.name ?? short(l.productId))}${
                              l.mods.length ? `<span class="muted"> — ${escapeHtml(l.mods.join(' · '))}</span>` : ''
                            }</li>`,
                        )
                        .join('')}</ul>`
                    : '<p class="muted" style="margin:0">No item details on this read</p>'
                }
                ${o.deliveryNote ? `<p class="ticket-note"><strong>Delivery note:</strong> ${escapeHtml(String(o.deliveryNote))}</p>` : ''}
              </td></tr>`
            : '';
          return `
          <tr>
            <td><code>${short(id)}</code></td>
            <td><span class="badge ${b === 'NEW' ? 'status-warning' : b === 'PREPARING' ? 'status-info' : ''}">${BUCKET_LABELS[b] ?? b}</span></td>
            <td><button type="button" class="ghost ticket-toggle" data-expand="${id}" aria-expanded="${isOpen}">${isOpen ? '▾' : '▸'} ${count} item${count === 1 ? '' : 's'}</button>${prep}</td>
            <td>${accept}${timer} ${declines}${picker}${mac ? ` ${mac}` : ''} <button type="button" class="ghost" data-print="${id}" aria-label="Print ticket for ${short(id)}">Print</button></td>
          </tr>${detail}`;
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
function prepMinutesFor(id: string): { prepMinutes?: number } | undefined {
  const el = document.querySelector(`[data-prep="${id}"]`) as HTMLInputElement | null;
  const raw = prepDrafts.get(id) ?? el?.value ?? '';
  const n = Number(raw);
  return Number.isFinite(n) && n >= 1 && n <= 180 ? { prepMinutes: Math.floor(n) } : undefined;
}

/** Intake is partner/manager (own store) or admin in the routes — hide the control otherwise. */
const INTAKE_ROLES = new Set(['partner', 'manager', 'admin']);

/** Roles this console drives. A buyer token lists the buyer's own orders — never a kitchen board. */
const CONSOLE_ROLES = new Set(['kitchen', 'partner', 'manager', 'admin']);

function renderIntake() {
  const intake = storeStatusLabel(store?.intakeMode, store?.isOpen);
  const action = intakeAction(store?.intakeMode);
  const role = String(me?.role ?? '');
  // A store-less admin (no JWT storeId) has no store to PATCH — read-only card.
  const canManage = INTAKE_ROLES.has(role) && Boolean(me?.storeId);
  return `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Intake</h2>
      <p class="row" style="gap:.5rem;align-items:center">
        <span class="badge ${intake === 'Open' ? 'status-success' : 'status-warning'}">${escapeHtml(intake)}</span>
        ${
          action && canManage
            ? `<button type="button" class="ghost" data-intake="${action.to}"${loading ? ' disabled' : ''}>${action.label}</button>`
            : action && !INTAKE_ROLES.has(role)
              ? '<span class="muted" style="font-size:.8rem">Owner or manager only</span>'
              : ''
        }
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

/** Not a restaurant role: signpost instead of the board (its buttons would all 403). */
function renderRoleNotice() {
  const role = String(me?.role ?? 'unknown');
  return `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Not a restaurant console role</h2>
      <p class="muted" style="margin:0">
        Signed in as <span class="badge">${escapeHtml(role)}</span>. This console serves
        <code>kitchen</code>, <code>partner</code>, <code>manager</code>, and <code>admin</code> tokens.
      </p>
    </section>`;
}

function render() {
  const themeLabel = document.documentElement.classList.contains('dark') ? 'Light mode' : 'Dark mode';
  root!.innerHTML = `
    <a class="skip-link" href="#restaurant-main">Skip to content</a>
    <main class="wrap" id="restaurant-main" tabindex="-1" aria-busy="${loading}">
      <h1>Faltu Restaurant</h1>
      <p class="muted">Partner console · ${escapeHtml(API_BASE)} · <code>pnpm mint-token kitchen|partner|manager|admin</code>
        <span class="badge" id="live" role="status">${wsLive ? 'LIVE' : 'SYNCING'}</span>
        <button type="button" class="ghost" id="themeToggle" aria-label="${themeLabel} — toggle theme">${themeLabel}</button>
        <button type="button" class="ghost" id="alertToggle" aria-pressed="${muted}" aria-label="New-order alert sound">${muted ? 'Alerts muted' : 'Alerts on'}</button>
      </p>

      <section class="card">
        <label for="token">Staff JWT</label>
        <textarea id="token" rows="2">${escapeHtml(tokenDraft)}</textarea>
        <div class="row">
          <button type="button" id="save">Save &amp; load</button>
          <button type="button" id="reload" class="ghost">Reload</button>
        </div>
        ${me ? `<p class="muted">role <span class="badge">${escapeHtml(me.role)}</span> store <code>${escapeHtml(String(me.storeId ?? '—'))}</code></p>` : ''}
      </section>

      ${
        me && !CONSOLE_ROLES.has(String(me.role))
          ? renderRoleNotice()
          : renderBoard() + renderIntake() + renderNotifications()
      }
    </main>
  `;

  bindEvent(document.querySelector('#token'), 'input', () => {
    tokenDraft = (document.querySelector('#token') as HTMLTextAreaElement).value;
  });
  document.querySelectorAll('[data-prep]').forEach((el) => {
    bindEvent(el, 'input', () => {
      prepDrafts.set((el as HTMLElement).dataset['prep']!, (el as HTMLInputElement).value);
    });
  });
  bindEvent(document.querySelector('#save'), 'click', () => {
    token = (document.querySelector('#token') as HTMLTextAreaElement).value.trim();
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
    try { localStorage.setItem('faltu_restaurant_theme', dark ? 'dark' : 'light'); } catch { /* private mode */ }
    render();
  });
  bindEvent(document.querySelector('#alertToggle'), 'click', () => {
    muted = !muted;
    try { localStorage.setItem(ALERTS_KEY, muted ? 'off' : 'on'); } catch { /* private mode */ }
    render();
    setStatus(muted ? 'Order alerts muted' : 'Order alerts on');
  });
  document.querySelectorAll('[data-expand]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['expand']!;
      if (expandedIds.has(id)) expandedIds.delete(id);
      else expandedIds.add(id);
      render();
    });
  });
  document.querySelectorAll('[data-print]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['print']!;
      const o = orders.find((x) => String(x.id) === id);
      if (o) printTicket(o);
    });
  });
  document.querySelectorAll('[data-cta]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['cta']!;
      const to = (btn as HTMLElement).dataset['to']!;
      // render() rebuilds the inputs — read the typed KPT before it runs.
      const prep = prepMinutesFor(id);
      loading = true;
      render();
      void client()
        .transitionOrderStatus(id, to, prep)
        .then(() => refresh())
        .then(() => { loading = false; render(); setStatus(`Order ${to}`); })
        .catch(actionFailed);
    });
  });
  document.querySelectorAll('[data-ioos-start]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      ioosPick = { id: (btn as HTMLElement).dataset['ioosStart']!, selected: new Set() };
      render();
    });
  });
  document.querySelectorAll('[data-ioos-item]').forEach((box) => {
    bindEvent(box, 'change', () => {
      if (!ioosPick) return;
      const pid = (box as HTMLInputElement).dataset['ioosItem']!;
      if ((box as HTMLInputElement).checked) ioosPick.selected.add(pid);
      else ioosPick.selected.delete(pid);
    });
  });
  document.querySelectorAll('[data-ioos-cancel]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      ioosPick = null;
      render();
    });
  });
  document.querySelectorAll('[data-ioos-go]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['ioosGo']!;
      const items = [...(ioosPick?.selected ?? [])];
      if (items.length === 0) {
        setStatus('Tick the dishes you cannot cook first');
        return;
      }
      if (!confirm(`Refuse order ${short(id)} and 86 ${items.length} dish${items.length > 1 ? 'es' : ''}?`)) return;
      loading = true;
      ioosPick = null;
      render();
      void client()
        .merchantRejectOrder(id, { code: 'IOOS', productIds: items })
        .then(() => refresh())
        .then(() => { loading = false; render(); setStatus(`Refused ${short(id)}`); })
        .catch(actionFailed);
    });
  });
  document.querySelectorAll('[data-reject]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['reject']!;
      const code = (btn as HTMLElement).dataset['code']! as RejectCode;
      if (!confirm(`Refuse order ${short(id)} (${code})?`)) return;
      loading = true;
      render();
      void client()
        .merchantRejectOrder(id, { code })
        .then(() => refresh())
        .then(() => { loading = false; render(); setStatus(`Refused ${short(id)}`); })
        .catch(actionFailed);
    });
  });
  document.querySelectorAll('[data-mac]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['mac']!;
      const decision = (btn as HTMLElement).dataset['decision']! as 'confirm' | 'deny';
      if (!confirm(`${decision === 'confirm' ? 'Confirm the buyer cancel' : 'Keep the order'} for ${short(id)}?`)) return;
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
      const to = (btn as HTMLElement).dataset['intake']!;
      const sid = String(me?.storeId ?? '');
      if (!sid) { setStatus('No store on token'); return; }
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
      const id = (btn as HTMLElement).dataset['markread']!;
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
document.documentElement.classList.toggle(
  'dark',
  darkModeDefault({ load: () => { try { return localStorage.getItem('faltu_restaurant_theme'); } catch { return null; } } }) === 'dark',
);

render();
if (token) void refresh().catch((e) => setStatus(friendlyError(e)));
startTimer();

connectOpsSocket({
  url: WS_URL,
  getToken: () => token || null,
  onEvent: () => { if (token) void refresh().catch(() => undefined); },
  onStatus: (state) => {
    wsLive = state === 'open';
    const badge = document.querySelector('#live');
    if (badge) badge.textContent = wsLive ? 'LIVE' : 'SYNCING';
  },
});
setInterval(() => { if (token) void refresh().catch(() => undefined); }, 120_000);
setInterval(chimeTick, 5_000);
