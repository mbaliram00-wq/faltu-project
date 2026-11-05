/**
 * Support CS UI — Stage 1.
 * JWT: pnpm mint-token support
 */
import {
  createApiClient,
  ApiError,
  type AuthUser,
  type Order,
  type OrderEvent,
  type Payment,
  type Notification,
  type DispatchQueueItem,
  type RiderLoad,
  type ReturnRequest,
  type SupportCase,
  type SupportCaseMessage,
  type SupportTimelineEntry,
  type WelfareAccrual,
} from '@faltu/api-client';
import { connectOpsSocket } from '@faltu/utils/ws';
import { clearLegacyAuthStorage, readCsrfHeader, restoreBrowserSession, sendLoginOtp, verifyLoginOtp } from '@faltu/utils/login-otp';
import '@faltu/web-tokens/tokens.css';
import '@faltu/web-tokens/components.css';
import './style.css';
import { escapeHtml, short, bindEvent, connStatus } from '@faltu/utils/ui';
import { actionImpact, shortTarget, type SupportActionKind } from './lib/action-safety.js';
import { renderCaseTimeline } from './lib/case-timeline.js';
import { refundCaseIdForOrder } from './lib/refund-case.js';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';
const root = document.querySelector('#app');
if (!root) throw new Error('#app missing');

type Tab = 'orders' | 'dispatch' | 'returns' | 'cases' | 'welfare' | 'notifications';
const TABS: { id: Tab; label: string }[] = [
  { id: 'orders', label: 'Orders' },
  { id: 'dispatch', label: 'Dispatch' },
  { id: 'returns', label: 'Returns' },
  { id: 'cases', label: 'Cases' },
  { id: 'welfare', label: 'Welfare' },
  { id: 'notifications', label: 'Notifications' },
];

// Memory only. Drop any previously persisted token (audit: no JWT in localStorage).
try { localStorage.removeItem('faltu_support_token'); } catch { /* private mode */ }
let token = '';
clearLegacyAuthStorage();
let authPhone = '';
let authCode = '';
let authPhase: 'phone' | 'otp' = 'phone';
let authError = '';
let me: AuthUser | null = null;
let tab: Tab = 'orders';
let orderIdInput = '';
let order: Order | null = null;
let events: OrderEvent[] = [];
let payment: Payment | null = null;
let paymentLookupError = '';
let advice: { score: number; verdict: string; triggeredRules: string[] } | null = null;
let recent: Order[] = [];
let buyerFilter = '';
let notifications: Notification[] = [];
let riderIdInput = '';
let riderJobs: DispatchQueueItem[] = [];
let riderLoads: RiderLoad[] = [];
let welfare: { riderId: string; totalRides: number; totalPaisa: number; quarters: { quarter: string; rides: number; feePaisa: number }[]; rows: WelfareAccrual[] } | null = null;
let welfareRiderId = '';
let returns: ReturnRequest[] = [];
/** orderId → payment, fetched alongside returns for the status column. */
let returnPayments: Record<string, Payment | null> = {};
let cases: SupportCase[] = [];
let caseFilter = '';
let selectedCase: SupportCase | null = null;
/** Order-scoped support cases used by paid-order refund/cancellation controls. */
let orderRefundCases: SupportCase[] = [];
let selectedRefundCaseId: string | null = null;
let orderRefundCasesLoading = false;
let orderRefundCasesError = '';
let selectedCaseMessages: SupportCaseMessage[] = [];
/** Stage 1 W7: the case timeline (messages + the order's authoritative events). */
let selectedCaseTimeline: SupportTimelineEntry[] = [];
let caseReplyBody = '';
let statusMsg = '';
let loading = false;
/** Timestamp of the last successful authoritative load (freshness signal). */
let loadedAt = 0;
/** Data older than this is flagged stale in the header. */
const STALE_MS = 90_000;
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

let confirmResolve: ((value: boolean) => void) | null = null;

/**
 * Explicit confirmation for support actions that move money or are irreversible
 * (prompt §26 / §31). Returns true only when the agent confirms.
 */
function confirmModal(kind: SupportActionKind, target: string): Promise<boolean> {
  const impact = actionImpact(kind, shortTarget(target));
  return new Promise((resolve) => {
    confirmResolve = resolve;
    modalHtml = `
      <div class="modal-overlay" role="dialog" aria-modal="true" aria-label="${escapeHtml(impact.title)}">
        <div class="card" style="max-width:26rem;width:90%">
          <h3 style="margin:0 0 .4rem">${escapeHtml(impact.title)}</h3>
          <p class="muted" style="margin:0 0 .8rem">${escapeHtml(impact.message)}</p>
          <div class="row" style="justify-content:flex-end;gap:.5rem">
            <button type="button" class="ghost" id="confirm-no">Back</button>
            <button type="button" class="${impact.tone === 'danger' ? 'danger' : ''}" id="confirm-yes">${escapeHtml(impact.confirmLabel)}</button>
          </div>
        </div>
      </div>`;
    render();
    bindEvent(document.querySelector('#confirm-no'), 'click', () => {
      modalHtml = '';
      confirmResolve?.(false);
      render();
    });
    bindEvent(document.querySelector('#confirm-yes'), 'click', () => {
      modalHtml = '';
      confirmResolve?.(true);
      render();
    });
  });
}

function client() {
  return createApiClient({ baseUrl: API_BASE, getToken: () => null });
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



function fmtWindow(ms: number): string {
  if (ms <= 0) return 'closed';
  const h = Math.floor(ms / 3_600_000);
  const m = Math.ceil((ms % 3_600_000) / 60_000);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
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
  try {
    cases = await api.listSupportCases(caseFilter ? { status: caseFilter as SupportCase['status'], limit: 50 } : { limit: 50 });
  } catch {
    cases = [];
  }
  try {
    const ids = [...new Set(returns.map((r) => r.orderId))];
    const settled = await Promise.allSettled(ids.map((id) => api.getPaymentByOrder(id)));
    returnPayments = Object.fromEntries(ids.map((id, i) => [id, settled[i].status === 'fulfilled' ? settled[i].value : null]));
  } catch {
    returnPayments = {};
  }
  loadedAt = Date.now();
  render();
}

/**
 * Freshness signal. Updates in place (no full re-render) so a background refresh
 * never yanks the agent's scroll or focus. Cached support context must never be
 * mistaken for authoritative current state (prompt §25 / §28).
 */
function updateConnStatus() {
  const el = document.querySelector('#connStatus');
  if (!el) return;
  const s = connStatus({ loadedAt: loadedAt || null, staleMs: STALE_MS, offlineLabel: 'Offline — showing last loaded context' });
  el.textContent = s.text;
  el.className = s.className;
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

function selectedOrderRefundCaseIdFor(orderId: string): string | null {
  const selected = orderRefundCases.find((item) => item.id === selectedRefundCaseId) ?? null;
  return selected ? refundCaseIdForOrder(selected, orderId, String(payment?.userId ?? '')) : null;
}

async function lookup(id: string) {
  const api = client();
  orderIdInput = id;
  order = null;
  payment = null;
  paymentLookupError = '';
  advice = null;
  events = [];
  orderRefundCases = [];
  selectedRefundCaseId = null;
  orderRefundCasesLoading = true;
  orderRefundCasesError = '';
  render();
  try {
    order = await api.getOrder(id);
    const [loadedEvents, paymentResult] = await Promise.all([
      api.getOrderEvents(id).catch(() => [] as OrderEvent[]),
      api.getPaymentByOrder(id).then(
        (loadedPayment) => ({ payment: loadedPayment, error: '' }),
        (err: unknown) => ({
          payment: null,
          error: err instanceof ApiError && err.status === 404
            ? ''
            : err instanceof Error
              ? err.message
              : 'Payment status could not be verified',
        }),
      ),
    ]);
    events = loadedEvents;
    payment = paymentResult.payment;
    paymentLookupError = paymentResult.error;
    advice = null;
    if (payment?.status === 'CONFIRMED') {
      try {
        advice = await api.getRefundAdvice(payment.id, 'Customer support case');
      } catch {
        // Advice is informational only; never discard the authoritative payment status.
        advice = null;
      }
    }
    try {
      orderRefundCases = payment?.status === 'CONFIRMED' || payment?.status === 'REFUNDED'
        ? await api.listSupportCases({ orderId: String(order.id), limit: 200 })
        : [];
      const eligible = orderRefundCases.filter((item) =>
        item.orderId === String(order.id) &&
        item.buyerId === payment?.userId &&
        item.riderId === null &&
        item.intent === 'refund' &&
        (item.status === 'OPEN' || item.status === 'RESOLVED')
      );
      // Financial authorization must be explicit; do not auto-select even
      // when exactly one candidate exists.
      if (!eligible.some((item) => item.id === selectedRefundCaseId)) {
        selectedRefundCaseId = null;
      }
    } catch (err) {
      orderRefundCases = [];
      selectedRefundCaseId = null;
      orderRefundCasesError = err instanceof Error ? err.message : String(err);
    }
    loadedAt = Date.now();
  } finally {
    orderRefundCasesLoading = false;
    render();
  }
}

function tabBarHtml() {
  return `<nav class="tabs" style="display:flex;gap:0;margin:0 0 .5rem;border-bottom:1px solid var(--border,#ddd)">
    ${TABS.map(
      (t) => `<button type="button" class="tab${tab === t.id ? ' active' : ''}" data-tab="${t.id}" style="padding:.4rem .8rem;border:none;background:none;cursor:pointer;font-weight:${tab === t.id ? 700 : 400};border-bottom:2px solid ${tab === t.id ? 'var(--accent,#2563eb)' : 'transparent'}">${t.label}</button>`,
    ).join('')}
  </nav>`;
}

function ordersHtml() {
  const eligibleRefundCases = order
    ? orderRefundCases.filter((item) =>
        item.orderId === String(order.id) &&
        item.buyerId === payment?.userId &&
        item.riderId === null &&
        item.intent === 'refund' &&
        (item.status === 'OPEN' || item.status === 'RESOLVED')
      )
    : [];
  const selectedRefundCase = eligibleRefundCases.find((item) => item.id === selectedRefundCaseId) ?? null;
  const currentRefundCaseId = order && selectedRefundCase
    ? refundCaseIdForOrder(selectedRefundCase, String(order.id))
    : null;
  const paidPaymentNeedsRefundCase = payment?.status === 'CONFIRMED';
  const refundAuditRepairAvailable = payment?.status === 'REFUNDED';
  const refundCaseActionRequired = paidPaymentNeedsRefundCase || refundAuditRepairAvailable;
  const refundActionLabel = refundAuditRepairAvailable ? 'Record refund audit' : 'Refund payment';
  const refundActionAvailable =
    !!payment &&
    (payment.status === 'CONFIRMED' || payment.status === 'REFUNDED') &&
    !!currentRefundCaseId;
  const cancelDisabled =
    loading ||
    orderRefundCasesLoading ||
    !!paymentLookupError ||
    (paidPaymentNeedsRefundCase && !currentRefundCaseId);
  let html = `
    <section class="card">
      <label>Order UUID</label>
      <input id="orderId" value="${escapeHtml(orderIdInput)}" placeholder="order uuid" />
      <div class="row">
        <button type="button" id="lookup" disabled="${loading}">Lookup</button>
      </div>
    </section>`;

  if (order) {
    html += `
    <section class="card">
      <h2 style="margin:0 0 .5rem;font-size:1rem">Order <code>${short(String(order.id))}</code>
        <span class="badge">${escapeHtml(String(order.status))}</span>
        · ${order.totalPaisa ?? '—'} paisa
        ${order.deliveryNote ? ` · note "${escapeHtml(String(order.deliveryNote).slice(0, 60))}"` : ''}
        ${typeof order.returnWindowMsRemaining === 'number' && order.returnWindowMsRemaining > 0 ? ` · window ${fmtWindow(order.returnWindowMsRemaining)}` : ''}
      </h2>
      <div class="row">
        <button type="button" id="advance" disabled="${loading}">→ Delivered</button>
        <button type="button" class="danger" id="cancel" ${cancelDisabled ? 'disabled' : ''}>Cancel order</button>
        ${String(order.status) === 'RETURN_REQUESTED' ? `<button type="button" id="completeReturn" disabled="${loading}">Complete return</button>` : ''}
        ${['RETURNED', 'REFUNDED', 'SETTLEMENT_PENDING'].includes(String(order.status)) ? `<button type="button" id="settle" disabled="${loading}">Settle</button>` : ''}
        ${payment && (payment.status === 'CONFIRMED' || payment.status === 'REFUNDED') ? `<button type="button" class="danger" id="refund" ${loading || !refundActionAvailable ? 'disabled' : ''}>${refundActionLabel}</button>` : ''}
      </div>
      ${payment
        ? `<p class="muted">Payment <code>${short(String(payment.id))}</code> <span class="badge">${escapeHtml(String(payment.status))}</span> ${payment.amountPaisa} paisa</p>`
        : paymentLookupError
          ? '<p class="muted">Payment row unavailable</p>'
          : '<p class="muted">No payment row</p>'}
      ${paymentLookupError
        ? `<p class="muted">Payment status could not be verified: ${escapeHtml(paymentLookupError)}. Retry the order lookup before cancelling.</p>`
        : ''}
      ${refundCaseActionRequired
        ? `<div style="margin:.5rem 0;padding:.6rem;border:1px solid var(--border,#ddd);border-radius:.5rem">
            <label for="refundCaseSelect">Refund authorization case</label>
            ${orderRefundCasesLoading
              ? '<p class="muted">Loading cases linked to this order…</p>'
              : orderRefundCasesError
                ? `<p class="muted">Could not load linked cases: ${escapeHtml(orderRefundCasesError)}</p><button type="button" class="ghost" id="retryOrderRefundCases">Retry case lookup</button>`
                : `<select id="refundCaseSelect" ${loading ? 'disabled' : ''}>
                    <option value="">Select an OPEN/RESOLVED refund case</option>
                    ${eligibleRefundCases.map((item) => `<option value="${escapeHtml(item.id)}" ${selectedRefundCaseId === item.id ? 'selected' : ''}>${escapeHtml(item.subject)} · ${item.status}</option>`).join('')}
                  </select>
                  ${eligibleRefundCases.length ? '' : '<p class="muted">No OPEN/RESOLVED refund-intent case is linked to this order.</p>'}`
            }
          </div>`
        : ''}
      ${paidPaymentNeedsRefundCase
        ? currentRefundCaseId
          ? `<p class="muted">Refund authorization: linked case <code>${short(currentRefundCaseId)}</code>. The server validates it again before moving money.</p>`
          : '<p class="muted">Support cancellation and refunds for a confirmed payment require an OPEN or RESOLVED refund-intent case linked to this exact order. Select the matching case above.</p>'
        : ''}
      ${refundAuditRepairAvailable
        ? currentRefundCaseId
          ? `<p class="muted">Payment is already REFUNDED. The action records/repairs the Support case audit note only; it does not send another PSP refund request.</p>`
          : '<p class="muted">Payment is already REFUNDED. Select the linked OPEN/RESOLVED refund-intent case to record the Support audit note; this will not move money again.</p>'
        : ''}
      ${advice
        ? `<p class="muted">Refund advice: <strong>${escapeHtml(advice.verdict)}</strong> (score ${advice.score}) ${advice.triggeredRules.join(', ') || 'no rules'}</p>`
        : ''}
      ${order.items?.length
        ? `<h3 style="margin:0.75rem 0 0.35rem;font-size:0.9rem">Items</h3>
           <ul class="muted" style="margin:0;padding-left:1.1rem">
             ${order.items.map((it) => `<li>${it.quantity}× <code>${short(String(it.productId))}</code> @ ₹${((it.unitPricePaisa ?? 0) / 100).toFixed(2)}${it.substituteOfProductId ? ' <span class="badge">substituted</span>' : ''}</li>`).join('')}
           </ul>`
        : ''}
      <h3 style="margin:0.75rem 0 0.35rem;font-size:0.9rem">Events</h3>
      <ul class="muted" style="margin:0;padding-left:1.1rem">
        ${events.length
          ? events.map((e) => `<li>${escapeHtml(e.fromStatus)} → <strong>${escapeHtml(e.toStatus)}</strong> ${e.note ? `<span class="muted">· ${escapeHtml(e.note)}</span>` : ''} <span class="muted">by ${short(e.actorId)}</span></li>`).join('')
          : '<li>none</li>'}
      </ul>
    </section>`;
  }

  html += `
    <section class="card">
      <div class="row" style="justify-content:space-between;align-items:center;margin:0 0 .5rem;gap:.5rem">
        <h2 style="margin:0;font-size:1rem">Recent orders${buyerFilter ? ` · buyer <code>${short(buyerFilter)}</code>` : ''}</h2>
        <input id="buyerFilter" value="${escapeHtml(buyerFilter)}" placeholder="buyer id (empty = all)" style="min-width:14rem" />
        <button type="button" class="ghost" id="applyBuyer" disabled="${loading}">Filter</button>
      </div>
      <table>
        <thead><tr><th>Id</th><th>Status</th><th>Total</th><th></th></tr></thead>
        <tbody>
          ${recent.length
            ? recent.slice(0, 30).map((o) => `<tr><td><code>${short(String(o.id))}</code></td><td><span class="badge">${escapeHtml(String(o.status))}</span></td><td>${o.totalPaisa ?? '—'}</td><td><button type="button" class="ghost" data-open="${o.id}">Open</button></td></tr>`).join('')
            : '<tr><td colspan="4" class="muted">Load token to list</td></tr>'}
        </tbody>
      </table>
    </section>`;
  return html;
}

function dispatchHtml() {
  return `
    <section class="card">
      <div class="row" style="justify-content:space-between;align-items:center;margin:0 0 .6rem">
        <h2 style="margin:0;font-size:1rem">Rider loads (${riderLoads.length})</h2>
        <button type="button" id="reloadLoads" class="ghost" disabled="${loading}">Refresh loads</button>
      </div>
      <p class="muted" style="margin:0 0 .5rem"><code>GET /dispatch/loads</code> · load + km when GPS known</p>
      <table>
        <thead><tr><th>Rider</th><th>Active</th><th>km</th><th>Vehicle</th></tr></thead>
        <tbody>
          ${riderLoads.length
            ? riderLoads.map((r) => `<tr><td><code title="${escapeHtml(r.riderId)}">${short(r.riderId)}</code><button type="button" class="ghost" data-rider="${escapeHtml(r.riderId)}">Jobs</button></td><td><span class="badge">${r.active}</span></td><td class="muted">${r.distanceKm != null ? r.distanceKm : '—'}</td><td class="muted">${r.vehicleType ? escapeHtml(r.vehicleType) : '—'}</td></tr>`).join('')
            : '<tr><td colspan="4" class="muted">Load support token</td></tr>'}
        </tbody>
      </table>
      <label style="margin-top:.75rem">Rider UUID (jobs)</label>
      <input id="riderId" value="${escapeHtml(riderIdInput)}" placeholder="rider uuid" />
      <div class="row">
        <button type="button" id="lookupRider" disabled="${loading}">Lookup jobs</button>
      </div>
      ${riderJobs.length
        ? `<table style="margin-top:.5rem"><thead><tr><th>Order</th><th>Status</th><th>Total</th></tr></thead><tbody>${riderJobs.map((j) => `<tr><td><code>${short(String(j.id))}</code></td><td><span class="badge">${escapeHtml(String(j.status))}</span></td><td>${j.totalPaisa ?? '—'}</td></tr>`).join('')}</tbody></table>`
        : riderIdInput
          ? '<p class="muted" style="margin:.5rem 0 0">No active jobs for that rider</p>'
          : ''}
    </section>`;
}

function returnsHtml() {
  return `
    <section class="card">
      <div class="row" style="justify-content:space-between;align-items:center;margin:0 0 .6rem">
        <h2 style="margin:0;font-size:1rem">Return requests (${returns.length})</h2>
        <button type="button" id="reloadReturns" class="ghost" disabled="${loading}">Refresh</button>
      </div>
      <p class="muted" style="margin:0 0 .5rem"><code>GET /returns</code> · inspect to refund+restock or reject</p>
      <table>
        <thead><tr><th>Order</th><th>Reason</th><th>Evidence</th><th>Status</th><th>Payment</th><th></th></tr></thead>
        <tbody>
          ${returns.length
            ? returns.map((r) => {
                const pay = returnPayments[r.orderId];
                const payCell = pay
                  ? `<span class="badge">${escapeHtml(pay.status)}</span>${pay.amountPaisa != null ? ` ${pay.amountPaisa}p` : ''}`
                  : '<span class="muted">—</span>';
                return `<tr><td><code title="${escapeHtml(r.orderId)}">${short(r.orderId)}</code></td><td class="muted">${escapeHtml(r.reasonCode)}${r.description ? ` · ${escapeHtml(r.description.slice(0, 40))}` : ''}</td><td>${r.evidenceUrls.length ? r.evidenceUrls.map((u) => `<a href="${escapeHtml(u)}" target="_blank" rel="noopener noreferrer"><img src="${escapeHtml(u)}" alt="return evidence" style="width:2.4rem;height:2.4rem;object-fit:cover;border-radius:4px;vertical-align:middle" /></a>`).join(' ') : '<span class="muted">—</span>'}</td><td><span class="badge">${escapeHtml(r.status)}</span>${r.verified === true ? ' ✓' : r.verified === false ? ' ✗' : ''}</td><td>${payCell}</td><td>${r.status === 'PENDING' ? `<button type="button" class="ghost" data-approve="${escapeHtml(r.id)}" disabled="${loading}">Approve</button><button type="button" class="ghost" data-reject="${escapeHtml(r.id)}" disabled="${loading}">Reject</button>` : ''}</td></tr>`;
              }).join('')
            : '<tr><td colspan="6" class="muted">No return requests yet</td></tr>'}
        </tbody>
      </table>
    </section>`;
}

function casesHtml() {
  const statusBadge = (s: string) => `<span class="badge">${escapeHtml(s)}</span>`;
  return `
    <section class="card">
      <div class="row" style="justify-content:space-between;align-items:center;margin:0 0 .6rem">
        <h2 style="margin:0;font-size:1rem">Support cases (${cases.length})</h2>
        <div class="row" style="gap:.4rem;align-items:center">
          <select id="caseFilter" style="max-width:9rem">
            <option value=""${caseFilter === '' ? ' selected' : ''}>All statuses</option>
            <option value="OPEN"${caseFilter === 'OPEN' ? ' selected' : ''}>OPEN</option>
            <option value="RESOLVED"${caseFilter === 'RESOLVED' ? ' selected' : ''}>RESOLVED</option>
            <option value="CLOSED"${caseFilter === 'CLOSED' ? ' selected' : ''}>CLOSED</option>
          </select>
          <button type="button" id="reloadCases" class="ghost" disabled="${loading}">Refresh</button>
        </div>
      </div>
      <p class="muted" style="margin:0 0 .5rem"><code>GET /support</code> · buyer replies while OPEN; ops reply/status/intent</p>
      <table>
        <thead><tr><th>Subject</th><th>Buyer</th><th>Order</th><th>Intent</th><th>Status</th><th></th></tr></thead>
        <tbody>
          ${cases.length
            ? cases.map((c) => `<tr><td>${escapeHtml(c.subject)}</td><td><code>${c.buyerId ? short(c.buyerId) : '—'}</code></td><td>${c.orderId ? `<code title="${escapeHtml(c.orderId)}">${short(c.orderId)}</code>` : '<span class="muted">—</span>'}</td><td class="muted">${escapeHtml(c.intent)}</td><td>${statusBadge(c.status)}</td><td><button type="button" class="ghost" data-case-open="${escapeHtml(c.id)}" disabled="${loading}">Open</button></td></tr>`).join('')
            : '<tr><td colspan="6" class="muted">No cases yet</td></tr>'}
        </tbody>
      </table>
      ${selectedCase ? `
        <div style="margin-top:1rem;border-top:1px solid var(--border,#ddd);padding-top:.8rem">
          <div class="row" style="justify-content:space-between;align-items:center;margin:0 0 .5rem">
            <h3 style="margin:0;font-size:.95rem">${escapeHtml(selectedCase.subject)} ${statusBadge(selectedCase.status)} <span class="muted">${escapeHtml(selectedCase.intent)}</span></h3>
            <div class="row" style="gap:.4rem">
              ${selectedCase.status !== 'CLOSED' ? `
                <button type="button" class="ghost" data-case-resolve="${escapeHtml(selectedCase.id)}" disabled="${loading}">${selectedCase.status === 'OPEN' ? 'Resolve' : 'Reopen'}</button>
                <button type="button" class="ghost" data-case-close="${escapeHtml(selectedCase.id)}" disabled="${loading}">Close</button>
              ` : ''}
            </div>
          </div>
          ${renderCaseTimeline(selectedCaseTimeline)}
          <div style="display:flex;flex-direction:column;gap:.35rem;margin-bottom:.6rem">
            ${selectedCaseMessages.length
              ? selectedCaseMessages.map((m) => `<div style="padding:.4rem .6rem;background:${m.authorRole === 'buyer' ? 'var(--bg-subtle,#f4f4f5)' : 'var(--bg-muted,#eef2ff)'};border-radius:6px"><strong>${escapeHtml(m.authorRole)}</strong> <span class="muted">${escapeHtml(m.createdAt)}</span><br/>${escapeHtml(m.body)}</div>`).join('')
              : '<p class="muted" style="margin:0">No messages loaded</p>'}
          </div>
          ${selectedCase.status !== 'CLOSED' ? `
            <label>Reply</label>
            <textarea id="caseReply" rows="2" placeholder="Reply to buyer…">${escapeHtml(caseReplyBody)}</textarea>
            <div class="row" style="margin-top:.4rem">
              <button type="button" id="caseSendReply" disabled="${loading}">Send reply</button>
            </div>
          ` : '<p class="muted">Case closed — no further replies.</p>'}
        </div>
      ` : ''}
    </section>`;
}

function welfareHtmlSection() {
  return `
    <section class="card">
      <label>Rider welfare lookup (compliance accruals)</label>
      <input id="welfareRider" value="${escapeHtml(welfareRiderId)}" placeholder="rider id" />
      <div class="row">
        <button type="button" id="lookupWelfare" disabled="${loading}">Lookup welfare</button>
      </div>
      ${welfare ? welfareHtml(welfare) : '<p class="muted" style="margin:.5rem 0 0">No lookup yet</p>'}
    </section>`;
}

function notificationsHtml() {
  return `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Notifications (global · ${notifications.length})</h2>
      <p class="muted" style="margin:0 0 .5rem">Support sees newest system-wide (same buffer as admin).</p>
      <table>
        <thead><tr><th>User</th><th>Title</th><th>Body</th><th></th></tr></thead>
        <tbody>
          ${notifications.length
            ? notifications.map((n) => `<tr><td><code>${short(String(n.userId))}</code></td><td>${escapeHtml(n.title)}${n.read ? '' : ' <span class="badge">new</span>'}</td><td class="muted">${escapeHtml(n.body)}</td><td class="muted"><code>${short(String(n.id))}</code></td></tr>`).join('')
            : '<tr><td colspan="4" class="muted">No notifications yet</td></tr>'}
        </tbody>
      </table>
    </section>`;
}

function render() {
  root!.innerHTML = `
    <main class="wrap">
      <h1>Faltu Support</h1>
      <p class="muted">CS tools · ${escapeHtml(API_BASE)} · <code>pnpm mint-token support</code></p>
      <p id="connStatus" role="status" aria-live="polite" class="muted"></p>

      <section class="card">
        <h2 style="margin:0 0 .4rem;font-size:1rem">Support sign-in</h2>
        <p class="muted">Support phone + OTP. No public registration.</p>
        ${authError ? `<p role="alert" class="badge status-error">${escapeHtml(authError)}</p>` : ''}
        ${authPhase === 'phone' ? `
          <label for="auth-phone">Mobile number</label>
          <div class="row"><span aria-hidden="true">+91</span>
            <input id="auth-phone" inputmode="numeric" autocomplete="tel" maxlength="10" value="${escapeHtml(authPhone)}" placeholder="3333333333" ${loading ? 'disabled' : ''} />
          </div>
          <button type="button" id="auth-send" ${loading ? 'disabled' : ''}>${loading ? 'Sending…' : 'Continue'}</button>
        ` : `
          <label for="auth-code">Code sent to +91 ${escapeHtml(authPhone)}</label>
          <input id="auth-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" value="${escapeHtml(authCode)}" ${loading ? 'disabled' : ''} />
          <div class="row">
            <button type="button" id="auth-verify" ${loading ? 'disabled' : ''}>${loading ? 'Checking…' : 'Verify'}</button>
            <button type="button" id="auth-back" class="ghost">Change number</button>
          </div>
        `}
        ${me ? `<p class="muted">role <span class="badge">${escapeHtml(me.role)}</span></p>` : ''}
        ${import.meta.env.DEV ? `
        <details>
          <summary>Paste a token (dev)</summary>
          <textarea id="token" rows="2" placeholder="paste token (not stored in the DOM)" autocomplete="off"></textarea>
          <div class="row">
            <button type="button" id="save" disabled="${loading}">Save & load</button>
            <button type="button" id="reload" class="ghost" disabled="${loading}">Recent orders</button>
          </div>
        </details>
        ` : ''}
      </section>

      ${tabBarHtml()}

      ${tab === 'orders' ? ordersHtml() : ''}
      ${tab === 'dispatch' ? dispatchHtml() : ''}
      ${tab === 'returns' ? returnsHtml() : ''}
      ${tab === 'cases' ? casesHtml() : ''}
      ${tab === 'welfare' ? welfareHtmlSection() : ''}
      ${tab === 'notifications' ? notificationsHtml() : ''}

      <p class="status" role="status">${escapeHtml(statusMsg)}</p>
    </main>
    ${modalHtml}
  `;

  bindEvent(document.querySelector('#auth-phone'), 'input', () => {
    authPhone = (document.querySelector('#auth-phone') as HTMLInputElement).value.replace(/\D/g, '').slice(0, 10);
  });
  bindEvent(document.querySelector('#auth-code'), 'input', () => {
    authCode = (document.querySelector('#auth-code') as HTMLInputElement).value.replace(/\D/g, '').slice(0, 6);
  });
  bindEvent(document.querySelector('#auth-send'), 'click', () => {
    loading = true;
    authError = '';
    render();
    void sendLoginOtp(API_BASE, authPhone, { role: 'support' }).then(() => {
      authPhase = 'otp';
    }).catch((e) => {
      authError = e instanceof Error ? e.message : 'Send failed';
    }).finally(() => {
      loading = false;
      render();
    });
  });
  bindEvent(document.querySelector('#auth-verify'), 'click', () => {
    loading = true;
    authError = '';
    render();
    void verifyLoginOtp(API_BASE, authPhone, authCode, { role: 'support' }).then((session) => {
      if (session.role !== 'support') throw new Error('This phone is not a support account');
      token = session.token;
      authCode = '';
      authPhase = 'phone';
      return client().me().then((u) => { me = u; return loadRecent(); });
    }).then(() => setStatus('Loaded')).catch((e) => {
      authError = e instanceof Error ? e.message : 'Verify failed';
    }).finally(() => {
      loading = false;
      render();
    });
  });
  bindEvent(document.querySelector('#auth-back'), 'click', () => { authPhase = 'phone'; authCode = ''; authError = ''; render(); });
  const saveBtn = document.querySelector('#save');
  if (saveBtn) bindEvent(saveBtn, 'click', () => {
    token = (document.querySelector('#token') as HTMLTextAreaElement).value.trim();
    // Memory only — do not persist JWT to localStorage (XSS + shared-machine risk).
    try { localStorage.removeItem('faltu_support_token'); } catch { /* private mode */ }
    (document.querySelector('#token') as HTMLTextAreaElement).value = '';
    loading = true; render();
    void client()
      .me()
      .then((u) => { me = u; return loadRecent(); })
      .then(() => setStatus('Loaded'))
      .catch((e) => setStatus(String(e)))
      .finally(() => { loading = false; render(); });
  });
  bindEvent(document.querySelector('#reload'), 'click', () => {
    loading = true; render();
    void loadRecent().then(() => setStatus('Reloaded')).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); });
  });

  document.querySelectorAll('[data-tab]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      tab = (btn as HTMLElement).dataset['tab'] as Tab;
      render();
    });
  });

  if (tab === 'orders') {
    bindEvent(document.querySelector('#lookup'), 'click', () => {
      const id = (document.querySelector('#orderId') as HTMLInputElement).value.trim();
      loading = true; render();
      void lookup(id).then(() => setStatus('Order loaded')).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); });
    });
    bindEvent(document.querySelector('#applyBuyer'), 'click', () => {
      const input = document.querySelector('#buyerFilter') as HTMLInputElement | null;
      buyerFilter = input?.value.trim() ?? '';
      loading = true; render();
      void loadRecent()
        .then(() => setStatus(buyerFilter ? `Orders for buyer ${short(buyerFilter)}` : 'All recent orders'))
        .catch((e: unknown) => setStatus(e instanceof Error ? e.message : String(e)))
        .finally(() => { loading = false; render(); });
    });
    if (order) {
      bindEvent(document.querySelector('#refundCaseSelect'), 'change', () => {
        const selected = document.querySelector('#refundCaseSelect') as HTMLSelectElement | null;
        selectedRefundCaseId = selected?.value || null;
        render();
      });
      bindEvent(document.querySelector('#retryOrderRefundCases'), 'click', () => {
        void lookup(String(order.id));
      });
      bindEvent(document.querySelector('#advance'), 'click', () => {
        void (async () => {
          const id = order?.id;
          if (!id) return;
          if (!(await confirmModal('FORCE_DELIVERED', String(id)))) return;
          loading = true; render();
          void advanceToDelivered(id).then(() => lookup(id)).then(() => setStatus('Advanced to Delivered')).catch((e: unknown) => setStatus(e instanceof Error ? e.message : String(e))).finally(() => { loading = false; render(); });
        })();
      });
      bindEvent(document.querySelector('#cancel'), 'click', () => {
        void (async () => {
          if (!order) return;
          if (paymentLookupError) {
            setStatus('Cancellation blocked: payment status could not be verified. Retry the order lookup.');
            return;
          }
          const caseId = selectedOrderRefundCaseIdFor(String(order.id)) ?? undefined;
          if (payment?.status === 'CONFIRMED' && !caseId) {
            setStatus('Cancellation blocked: open an OPEN/RESOLVED refund-intent case linked to this order.');
            return;
          }
          const reason = await showModal('Cancel reason', [{ label: 'Reason', defaultValue: 'support-requested' }]);
          if (reason === null) return;
          if (!(await confirmModal('CANCEL_ORDER', String(order.id)))) return;
          loading = true; render();
          try {
            const cancelled = await client().cancelOrder(String(order.id), {
              ...(reason ? { reason } : {}),
              ...(caseId ? { caseId } : {}),
            });
            const refund = cancelled.refund;
            const outcome = refund?.paymentStatus === 'REFUND_BLOCKED'
              ? 'refund blocked; no provider request was sent'
              : refund?.ledgerStatus === 'PENDING'
                ? 'refund pending provider confirmation; wait for webhook reconciliation'
                : refund?.ledgerStatus === 'FAILED'
                  ? 'provider refund failed; inspect the refund ledger before retrying'
                  : refund?.ledgerStatus === 'PROCESSED' || refund?.paymentStatus === 'REFUNDED'
                    ? 'refund processed'
                    : refund
                      ? `refund outcome unconfirmed (payment ${refund.paymentStatus}); inspect the refund ledger before retrying`
                      : null;
            setStatus(
              outcome
                ? `Cancellation ${cancelled.status} · ${outcome}`
                : `Cancellation completed · ${cancelled.status}`,
            );
            try {
              await lookup(String(order.id));
            } catch {
              setStatus(
                outcome
                  ? `Cancellation ${cancelled.status} · ${outcome}; order details could not be refreshed.`
                  : `Cancellation completed · ${cancelled.status}; order details could not be refreshed.`,
              );
            }
          } catch (e) {
            setStatus(String(e));
          } finally {
            loading = false;
            render();
          }
        })();
      });
      bindEvent(document.querySelector('#completeReturn'), 'click', () => {
        void (async () => {
          if (!order) return;
          if (!(await confirmModal('COMPLETE_RETURN', String(order.id)))) return;
          loading = true; render();
          void client()
            .completeOrderReturn(String(order.id))
            .then((o) => lookup(String(o.id)).then(() => o))
            .then((o) => setStatus(o.refund?.paymentStatus === 'REFUNDED' ? `Return complete · refunded ${o.refund.amountPaisa}p · ${o.status}` : `Return complete · ${o.status}`))
            .catch((e) => setStatus(String(e)))
            .finally(() => { loading = false; render(); });
        })();
      });
      bindEvent(document.querySelector('#settle'), 'click', () => {
        void (async () => {
          if (!order) return;
          if (!(await confirmModal('SETTLE_ORDER', String(order.id)))) return;
          loading = true; render();
          void client()
            .settleOrder(String(order.id))
            .then((o) => lookup(String(o.id)).then(() => o))
            .then((o) => setStatus(`Settled · ${o.status}`))
            .catch((e) => setStatus(String(e)))
            .finally(() => { loading = false; render(); });
        })();
      });
      bindEvent(document.querySelector('#refund'), 'click', () => {
        void (async () => {
          if (!order || !payment || (payment.status !== 'CONFIRMED' && payment.status !== 'REFUNDED')) return;
          const auditRepair = payment.status === 'REFUNDED';
          const caseId = selectedOrderRefundCaseIdFor(String(order.id));
          if (!caseId) {
            setStatus('Refund blocked: open an OPEN/RESOLVED refund-intent case linked to this order.');
            return;
          }
          if (!(await confirmModal(auditRepair ? 'RECORD_REFUND_AUDIT' : 'REFUND_PAYMENT', String(payment.id)))) return;
          loading = true; render();
          try {
            const updated = await client().refundPayment(String(payment.id), { caseId });
            setStatus(
              auditRepair
                ? `Payment remains ${updated.status} · Support refund audit note recorded`
                : `Refund request recorded · payment status ${updated.status}`,
            );
            try {
              await lookup(String(order.id));
            } catch {
              setStatus(`Refund request recorded · payment status ${updated.status}; order details could not be refreshed.`);
            }
          } catch (e) {
            setStatus(String(e));
          } finally {
            loading = false;
            render();
          }
        })();
      });
    }
    document.querySelectorAll('[data-open]').forEach((btn) => {
      bindEvent(btn, 'click', () => {
        const id = (btn as HTMLElement).dataset['open']!;
        void lookup(id).then(() => setStatus(`Opened ${short(id)}`)).catch((e) => setStatus(String(e)));
      });
    });
  }

  if (tab === 'dispatch') {
    bindEvent(document.querySelector('#lookupRider'), 'click', () => {
      const id = (document.querySelector('#riderId') as HTMLInputElement).value.trim();
      loading = true; render();
      void lookupRider(id).then(() => setStatus(`Rider jobs · ${riderJobs.length}`)).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); });
    });
    bindEvent(document.querySelector('#reloadLoads'), 'click', () => {
      loading = true; render();
      void client().listDispatchLoads().then((rows) => { riderLoads = rows; render(); setStatus(`Loads · ${rows.length} riders`); }).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); });
    });
    document.querySelectorAll('[data-rider]').forEach((btn) => {
      bindEvent(btn, 'click', () => {
        const id = (btn as HTMLElement).dataset['rider']!;
        void lookupRider(id).then(() => setStatus(`Rider ${short(id)} · ${riderJobs.length} jobs`)).catch((e) => setStatus(String(e)));
      });
    });
  }

  if (tab === 'returns') {
    bindEvent(document.querySelector('#reloadReturns'), 'click', () => {
      loading = true; render();
      void client().listReturnRequests({ limit: 50 }).then((rows) => { returns = rows; render(); setStatus(`Returns · ${rows.length}`); }).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); });
    });
    document.querySelectorAll('[data-approve]').forEach((btn) => {
      bindEvent(btn, 'click', () => {
        void (async () => {
          const id = (btn as HTMLElement).dataset['approve']!;
          if (!(await confirmModal('RETURN_APPROVE', id))) return;
          loading = true; render();
          void client().inspectReturnRequest(id, { verified: true }).then(() => loadRecent()).then(() => setStatus('Return approved · refund + restock')).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); });
        })();
      });
    });
    document.querySelectorAll('[data-reject]').forEach((btn) => {
      bindEvent(btn, 'click', () => {
        void (async () => {
          const id = (btn as HTMLElement).dataset['reject']!;
          if (!(await confirmModal('RETURN_REJECT', id))) return;
          loading = true; render();
          void client().inspectReturnRequest(id, { verified: false }).then(() => loadRecent()).then(() => setStatus('Return rejected')).catch((e) => setStatus(String(e))).finally(() => { loading = false; render(); });
        })();
      });
    });
  }

  if (tab === 'cases') {
    bindEvent(document.querySelector('#reloadCases'), 'click', () => {
      const sel = document.querySelector('#caseFilter') as HTMLSelectElement | null;
      caseFilter = sel?.value ?? '';
      loading = true; render();
      void client().listSupportCases(caseFilter ? { status: caseFilter as SupportCase['status'], limit: 50 } : { limit: 50 })
        .then((rows) => { cases = rows; selectedCase = null; selectedCaseMessages = []; selectedCaseTimeline = []; render(); setStatus(`Cases · ${rows.length}`); })
        .catch((e) => setStatus(String(e)))
        .finally(() => { loading = false; render(); });
    });
    document.querySelectorAll('[data-case-open]').forEach((btn) => {
      bindEvent(btn, 'click', () => {
        const id = (btn as HTMLElement).dataset['caseOpen']!;
        loading = true; render();
        void client().getSupportCase(id)
          .then((c) => { selectedCase = c; selectedCaseMessages = c.messages ?? []; caseReplyBody = ''; })
          .then(() => client().getSupportCaseTimeline(id))
          .then((t) => { selectedCaseTimeline = t.entries; })
          .catch(() => { selectedCaseTimeline = []; })
          .then(() => setStatus(`Opened case ${short(id)}`))
          .catch((e) => setStatus(String(e)))
          .finally(() => { loading = false; render(); });
      });
    });
    document.querySelectorAll('[data-case-resolve]').forEach((btn) => {
      bindEvent(btn, 'click', () => {
        const id = (btn as HTMLElement).dataset['caseResolve']!;
        const next = selectedCase?.status === 'OPEN' ? 'RESOLVED' : 'OPEN';
        loading = true; render();
        void client().updateSupportCase(id, { status: next })
          .then((c) => { selectedCase = c; })
          .then(() => setStatus(`Case → ${next}`))
          .catch((e) => setStatus(String(e)))
          .finally(() => { loading = false; render(); });
      });
    });
    document.querySelectorAll('[data-case-close]').forEach((btn) => {
      bindEvent(btn, 'click', () => {
        void (async () => {
          const id = (btn as HTMLElement).dataset['caseClose']!;
          if (!(await confirmModal('CLOSE_CASE', id))) return;
          loading = true; render();
          void client().updateSupportCase(id, { status: 'CLOSED' })
            .then((c) => { selectedCase = c; })
            .then(() => setStatus('Case closed'))
            .catch((e) => setStatus(String(e)))
            .finally(() => { loading = false; render(); });
        })();
      });
    });
    bindEvent(document.querySelector('#caseSendReply'), 'click', () => {
      const id = selectedCase?.id;
      if (!id) return;
      const body = (document.querySelector('#caseReply') as HTMLTextAreaElement | null)?.value.trim() ?? '';
      if (!body) { setStatus('Reply body required'); return; }
      loading = true; render();
      void client().replySupportCase(id, { body })
        .then((m) => { selectedCaseMessages = [...selectedCaseMessages, m]; caseReplyBody = ''; })
        .then(() => setStatus('Reply sent'))
        .catch((e) => setStatus(String(e)))
        .finally(() => { loading = false; render(); });
    });
  }

  if (tab === 'welfare') {
    bindEvent(document.querySelector('#lookupWelfare'), 'click', () => {
      const api = client();
      const input = document.querySelector('#welfareRider') as HTMLInputElement | null;
      const riderId = input?.value.trim() ?? '';
      welfareRiderId = riderId;
      if (!riderId) { welfare = null; render(); return; }
      loading = true; render();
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
          welfare = { riderId, totalRides: rows.length, totalPaisa, quarters: [...byQuarter.entries()].map(([quarter, v]) => ({ quarter, ...v })), rows };
        })
        .catch((e: unknown) => { welfare = null; setStatus(e instanceof Error ? e.message : String(e)); })
        .finally(() => { loading = false; render(); });
    });
  }
  updateConnStatus();
}

void restoreBrowserSession(API_BASE).then((restored) => {
  token = restored ?? '';
  render();
  if (token) {
    void client()
      .me()
      .then((u) => { me = u; return loadRecent(); })
      .catch((e) => setStatus(String(e)));
  }
});
const WS_URL = (import.meta.env.VITE_WS_URL as string | undefined) ?? 'ws://localhost:3001';
connectOpsSocket({
  url: WS_URL,
  getToken: () => token || null,
  onEvent: () => { if (token) void loadRecent().catch(() => undefined); },
});
setInterval(() => {
  if (token) void loadRecent().catch(() => undefined);
}, 120_000);
// Freshness ticker — text-only, no full re-render.
setInterval(updateConnStatus, 5_000);
window.addEventListener('online', updateConnStatus);
window.addEventListener('offline', updateConnStatus);
