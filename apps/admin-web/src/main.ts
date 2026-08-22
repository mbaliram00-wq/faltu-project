/**
 * Minimal admin ops UI for Stage 1.
 * JWT from: pnpm mint-token admin
 */
import {
  createApiClient,
  type Order,
  type Payment,
  type AuthUser,
  type ReturnRequest,
  type Notification,
  type DispatchQueueItem,
  type RiderLoad,
  type FeatureFlag,
  type WelfareSummary,
  type CityConfig,
  type OpsMetrics,
  type SlaBreach,
} from '@faltu/api-client';
import { darkModeDefault } from '@faltu/utils/ui';
import { connectOpsSocket } from '@faltu/utils/ws';
import '../../../packages/modules/web-tokens/tokens.css';
import '../../../packages/modules/web-tokens/components.css';
import './style.css';
import { FLEET_VIEW, projectRider, pruneStale, STALE_MS, type FleetPoint } from './fleet-map.js';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';
const root = document.querySelector('#app');
if (!root) throw new Error('#app missing');

let token = localStorage.getItem('faltu_admin_token') ?? '';
let me: AuthUser | null = null;
let orders: Order[] = [];
let lookupOrder: (Order & { returnWindowMsRemaining?: number }) | null = null;
let returnsById = new Map<string, ReturnRequest>();
let payments: Payment[] = [];
let notifications: Notification[] = [];
let dispatchQueue: DispatchQueueItem[] = [];
let riderLoads: RiderLoad[] = [];
let featureFlags: FeatureFlag[] = [];
/** REALTIME_OPS_DASHBOARD.md legs — /ops/metrics + /ops/alerts (admin). */
let opsMetrics: OpsMetrics | null = null;
let slaBreaches: SlaBreach[] = [];
/** Live rider fixes off the ops:fleet channel (fleet-ops bridge). */
const fleetPoints = new Map<string, FleetPoint>();
let serviceHealth: { monolith: boolean; gateway: boolean | null } = { monolith: false, gateway: null };
const drState: string | null = null;
const drStreak: number | null = null;
const drReason: string | null = null;
const platformMsg = '';
let prescriptions: { id: string; userId: string; issuedBy: string; status: string }[] = [];
let statusFilter = '';
let buyerFilter = '';
let statusMsg = '';
let welfare: WelfareSummary | null = null;
let welfareQuarter = currentQuarter();
let cities: CityConfig[] = [];

function client() {
  return createApiClient({
    baseUrl: API_BASE,
    getToken: () => token || null,
  });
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

async function refresh() {
  const api = client();
  me = await api.me();
  orders = await api.listOrders({
    ...(statusFilter ? { status: statusFilter } : {}),
    ...(buyerFilter ? { buyerId: buyerFilter } : {}),
  });
  try {
    const returns = await api.listReturnRequests({ limit: 200 });
    returnsById = new Map(returns.map((r) => [r.orderId, r]));
  } catch {
    returnsById = new Map();
  }
  payments = await api.listPayments();
  try {
    notifications = await api.listNotifications({ limit: 40 });
  } catch {
    notifications = [];
  }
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
  try {
    featureFlags = await api.listFlags();
  } catch {
    featureFlags = [];
  }
  try {
    opsMetrics = await api.getOpsMetrics();
  } catch {
    opsMetrics = null;
  }
  try {
    slaBreaches = (await api.getOpsAlerts()).slaBreaches;
  } catch {
    slaBreaches = [];
  }
  // Service health row (REALTIME_OPS_DASHBOARD.md) — best-effort pings.
  for (const [id, p] of fleetPoints) {
    if (Date.now() - p.updatedAt > STALE_MS) fleetPoints.delete(id);
  }
  await pollServiceHealth();
  try {
    welfare = await api.getWelfareSummary('KARNATAKA', welfareQuarter);
  } catch {
    welfare = null;
  }
  try {
    cities = await api.listCities({});
  } catch {
    cities = [];
  }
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

function evidenceThumb(r: ReturnRequest | undefined): string {
  if (!r || !r.evidenceUrls.length) return '';
  return r.evidenceUrls
    .map(
      (u) =>
        `<a href="${escapeHtml(u)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(r.reasonCode)} — ${escapeHtml(r.description ?? '')}"><img src="${escapeHtml(u)}" alt="return evidence" style="width:2rem;height:2rem;object-fit:cover;border-radius:4px;vertical-align:middle;margin-right:.4rem" /></a>`,
    )
    .join('');
}

function fmtWindow(ms: number): string {
  if (ms <= 0) return 'closed';
  const h = Math.floor(ms / 3_600_000);
  const m = Math.ceil((ms % 3_600_000) / 60_000);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function recentQuarters(): string[] {
  const now = new Date();
  const y = now.getUTCFullYear();
  const q = Math.floor(now.getUTCMonth() / 3) + 1;
  return [0, 1, 2, 3].map((back) => {
    const t = q - back - 1;
    const yy = y + Math.floor(t / 4);
    const qq = ((t % 4) + 4) % 4 + 1;
    return `${yy}-Q${qq}`;
  });
}

function currentQuarter(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-Q${Math.floor(now.getUTCMonth() / 3) + 1}`;
}

/** Live rider positions as an SVG scatter over the anchor-city box (no tiles). */
function fleetSvg(): string {
  const pts = pruneStale([...fleetPoints.values()], Date.now());
  if (pts.length === 0) return '<p class="muted">no live fixes yet — waiting on ops:fleet</p>';
  // idle vs busy (REALTIME_OPS_DASHBOARD.md): a rider with active load is busy
  const busy = new Set(riderLoads.filter((l) => l.active > 0).map((l) => l.riderId));
  const dots = pts
    .map((p) => {
      const c = projectRider(p.lat, p.lng);
      if (!c) return '';
      const fill = busy.has(p.riderId) ? '#fbbf24' : '#4ade80';
      return `<circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="2.2" fill="${fill}"><title>${escapeHtml(p.riderId)}${p.speedKmh !== undefined ? ` · ${Math.round(p.speedKmh)} km/h` : ''}</title></circle>`;
    })
    .join('');
  return `<svg viewBox="0 0 100 100" role="img" aria-label="Live rider positions" style="width:100%;max-width:260px;height:auto;background:#10141f;border:.5px solid #2a3145;border-radius:.5rem">${dots}</svg><p class="muted"><span style="color:#4ade80">●</span> idle <span style="color:#fbbf24">●</span> busy · ${pts.length} on map</p>`;
}

let renderTimer: ReturnType<typeof setTimeout> | null = null;
/** Coalesce ping-driven re-renders — a full innerHTML rebuild per GPS frame thrashes the DOM. */
function scheduleRender(): void {
  if (renderTimer) return;
  renderTimer = setTimeout(() => {
    renderTimer = null;
    render();
  }, 400);
}

/** Service health row pings (doc cadence: every 10s). Gateway read may be
 * cross-origin-blocked → unknown rather than red. */
async function pollServiceHealth(): Promise<void> {
  try {
    serviceHealth.monolith = (await fetch(`${API_BASE}/readyz`)).ok;
  } catch {
    serviceHealth.monolith = false;
  }
  try {
    const r = await fetch(`${WS_URL.replace(/^ws/, 'http')}/health`);
    const b = (await r.json().catch(() => null)) as { status?: string } | null;
    serviceHealth.gateway = r.ok && b?.status === 'ok';
  } catch {
    serviceHealth.gateway = null;
  }
}

function render() {
  root!.innerHTML = `
    <main class="wrap">
      <h1>Faltu Admin Ops</h1>
      <p class="muted">Stage 1 · ${escapeHtml(API_BASE)} · use <code>pnpm mint-token admin</code></p>

      <section class="card">
        <label>Admin JWT</label>
        <textarea id="token" rows="2">${escapeHtml(token)}</textarea>
        <div class="row">
          <button type="button" id="save">Save & load</button>
          <button type="button" id="reload" class="ghost">Reload</button>
        </div>
        ${me ? `<p class="muted">Signed in as <span class="badge">${escapeHtml(me.role)}</span> ${escapeHtml(me.sub)}</p>` : ''}
      </section>

      <section class="card">
        <div class="row" style="align-items:end">
          <div style="flex:1">
            <label>Order status filter</label>
            <input id="statusFilter" value="${escapeHtml(statusFilter)}" placeholder="e.g. PAYMENT_CONFIRMED" />
          </div>
          <button type="button" id="applyFilter" class="ghost">Apply</button>
          <div style="flex:1">
            <label>Buyer filter</label>
            <input id="buyerFilter" value="${escapeHtml(buyerFilter)}" placeholder="buyer id (empty = all)" />
          </div>
          <button type="button" id="applyBuyer" class="ghost">Buyer</button>
        </div>
        <label>Order UUID (lookup)</label>
        <div class="row">
          <input id="lookupId" placeholder="order uuid" />
          <button type="button" id="lookupBtn" class="ghost">Lookup</button>
        </div>
      </section>

      <section class="card">
        <h2 style="margin:0 0 .5rem;font-size:1rem">Ops dashboard</h2>
        ${
          opsMetrics
            ? `<p class="muted" style="margin:.2rem 0 .5rem">
                 velocity <strong>${opsMetrics.velocity.perMinute}</strong>/min ·
                 fleet <strong>${opsMetrics.fleet ? `${opsMetrics.fleet.availableRiders}/${opsMetrics.fleet.poolSize}` : '—'}</strong> idle ·
                 surge ×<strong>${opsMetrics.fleet ? opsMetrics.fleet.surgeMultiplier : '—'}</strong>
               </p>
          <table>
            <thead><tr><th>Open status</th><th>Orders</th></tr></thead>
            <tbody>
              ${Object.entries(opsMetrics.activeByStatus)
                .sort((a, b) => b[1] - a[1])
                .map(
                  ([status, count]) =>
                    `<tr><td><span class="badge">${escapeHtml(status)}</span></td><td>${count}</td></tr>`,
                )
                .join('') || '<tr><td colspan="2" class="muted">no open orders</td></tr>'}
            </tbody>
          </table>
          ${
            opsMetrics.topSurgeZones.length
              ? `<h3 style="font-size:.9rem;margin:.6rem 0 .3rem">Top surge zones</h3>
          <table>
            <thead><tr><th>Zone</th><th>Demand</th><th>Supply</th><th>×Mult</th></tr></thead>
            <tbody>${opsMetrics.topSurgeZones
              .map(
                (z) =>
                  `<tr><td><code>${escapeHtml(String(z.cell).slice(0, 10))}…</code></td><td>${z.demand}</td><td>${z.supply}</td><td>${z.multiplier}</td></tr>`,
              )
              .join('')}</tbody>
          </table>`
              : ''
          }`
            : '<p class="muted">metrics unavailable (admin token + API up required)</p>'
        }
        <h3 style="font-size:.9rem;margin:.6rem 0 .3rem">SLA breaches &gt;45 min</h3>
        ${
          slaBreaches.length
            ? `<table>
          <thead><tr><th>Order</th><th>Status</th><th>Stuck</th></tr></thead>
          <tbody>${slaBreaches
            .slice(0, 10)
            .map(
              (b) =>
                `<tr><td><code>${escapeHtml(short(b.orderId))}</code></td><td><span class="badge">${escapeHtml(b.status)}</span></td><td>${b.minutesStuck} min</td></tr>`,
            )
            .join('')}</tbody>
        </table>
        ${slaBreaches.length > 10 ? `<p class="muted">+${slaBreaches.length - 10} more</p>` : ''}`
            : '<p class="muted">none 🎉</p>'
        }
        <h3 style="font-size:.9rem;margin:.6rem 0 .3rem">Fleet map <span class="muted">(ops:fleet live)</span></h3>
        ${fleetSvg()}
        <p class="muted">services: monolith ${serviceHealth.monolith ? '✅' : '❌'} · gateway ${serviceHealth.gateway === null ? 'n/a' : serviceHealth.gateway ? '✅' : '❌'}</p>
      </section>

      ${
        lookupOrder
          ? `<section class="card">
        <h2 style="margin:0 0 .5rem;font-size:1rem">Lookup <code>${short(String(lookupOrder.id))}</code>
          <span class="badge">${escapeHtml(String(lookupOrder.status))}</span>
          · ${lookupOrder.totalPaisa ?? '—'} paisa</h2>
        <p class="muted" style="margin:0 0 .5rem">
          ${(lookupOrder.items ?? []).length} line(s) · buyer <code>${short(String(lookupOrder.buyerId))}</code>
          ${lookupOrder.deliveryNote ? ` · note “${escapeHtml(String(lookupOrder.deliveryNote).slice(0, 60))}”` : ''}
          ${
            typeof lookupOrder.returnWindowMsRemaining === 'number'
              ? ` · return window ${fmtWindow(lookupOrder.returnWindowMsRemaining)}`
              : ''
          }
        </p>
        <div class="row">
          ${String(lookupOrder.status) in NEXT ? `<button type="button" data-advance="${lookupOrder.id}">→ Delivered</button>` : ''}
          <button type="button" class="ghost" id="lookupClear">Clear</button>
        </div>
      </section>`
          : ''
      }

      <section class="card">
        <h2 style="margin:0 0 .6rem;font-size:1rem">Orders (${orders.length})</h2>
        <table>
          <thead>
            <tr><th>Id</th><th>Status</th><th>Total</th><th>Actions</th></tr>
          </thead>
          <tbody>
            ${
              orders.length
                ? orders
                    .map(
                      (o) => `
              <tr>
                <td><code title="${o.id}">${short(String(o.id))}</code></td>
                <td>
                  <span class="badge">${escapeHtml(String(o.status))}</span>
                  ${
                    !['DELIVERED', 'CANCELLED', 'RETURNED', 'REFUNDED', 'SETTLED', 'FAILED_DELIVERY'].includes(String(o.status)) &&
                    Date.now() - new Date(String(o.updatedAt ?? '')).getTime() > 45 * 60 * 1000
                      ? '<span class="badge">stuck</span>'
                      : ''
                  }
                </td>
                <td>${o.totalPaisa ?? '—'}</td>
                <td class="row">
                  <button type="button" class="ghost" data-events="${o.id}">Events</button>
                  ${
                    ['CREATED','PENDING_PAYMENT','PAYMENT_CONFIRMED','STORE_ACCEPTED','PICKING','PACKED'].includes(String(o.status))
                      ? `<button type="button" class="danger" data-cancel="${o.id}">Cancel</button>`
                      : ''
                  }
                  ${String(o.status) in NEXT ? `<button type="button" data-advance="${o.id}">→ Delivered</button>` : ''}
                  ${
                    String(o.status) === 'RETURN_REQUESTED'
                      ? `${evidenceThumb(returnsById.get(String(o.id)))}
                         <button type="button" data-complete-return="${o.id}">Complete return</button>`
                      : ''
                  }
                  ${
                    ['RETURNED', 'REFUNDED', 'SETTLEMENT_PENDING'].includes(String(o.status))
                      ? `<button type="button" data-settle="${o.id}">Settle</button>`
                      : ''
                  }
                </td>
              </tr>`,
                    )
                    .join('')
                : '<tr><td colspan="4" class="muted">No orders</td></tr>'
            }
          </tbody>
        </table>
      </section>

      <section class="card">
        <h2 style="margin:0 0 .6rem;font-size:1rem">Rider loads (${riderLoads.length})</h2>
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
        <h2 style="margin:0 0 .6rem;font-size:1rem">City config (hot-update · Redis overlay)</h2>
        <p class="muted" style="margin:0 0 .5rem">PATCH /config/cities/:slug — effective immediately, no restart. Anchors/timezone stay code-bound.</p>
        <table>
          <thead>
            <tr><th>City</th><th>Fee (paisa)</th><th>Free ≥ (paisa)</th><th>SLA (min)</th><th>Hours</th><th>Radius (km)</th><th></th></tr>
          </thead>
          <tbody>
            ${
              cities.length
                ? cities
                    .map((c) => {
                      const slug = escapeHtml(String(c.slug));
                      return `
              <tr>
                <td><strong>${escapeHtml(String(c.name ?? c.slug))}</strong><br/><code class="muted">${slug}</code></td>
                <td><input class="city-input" data-city="${slug}" data-f="deliveryFeePaisa" type="number" min="0" step="100" value="${c.deliveryFeePaisa ?? 0}" /></td>
                <td><input class="city-input" data-city="${slug}" data-f="freeDeliveryAbovePaisa" type="number" min="0" step="100" value="${c.freeDeliveryAbovePaisa ?? 0}" /></td>
                <td><input class="city-input" data-city="${slug}" data-f="slaMinutes" type="number" min="1" value="${c.slaMinutes ?? 10}" /></td>
                <td><input class="city-input" data-city="${slug}" data-f="openLocal" type="time" value="${escapeHtml(String(c.openLocal ?? ''))}" />
                    <input class="city-input" data-city="${slug}" data-f="closeLocal" type="time" value="${escapeHtml(String(c.closeLocal ?? ''))}" /></td>
                <td><input class="city-input" data-city="${slug}" data-f="radiusKm" type="number" min="0" step="0.5" value="${c.radiusKm ?? 0}" /></td>
                <td><button type="button" class="ghost" data-city-save="${slug}">Apply</button></td>
              </tr>`;
                    })
                    .join('')
                : '<tr><td colspan="7" class="muted">No cities</td></tr>'
            }
          </tbody>
        </table>
      </section>

      <section class="card">
        <h2 style="margin:0 0 .6rem;font-size:1rem">DR controller</h2>
        <p class="muted" style="margin:0 0 .5rem">
          Active-passive failover · quorum of 3 probes · fencing before promotion
        </p>
        <p class="muted">State <span class="badge">${escapeHtml(drState ?? '—')}</span> · streak ${escapeHtml(String(drStreak ?? '—'))}</p>
        <p class="muted">${escapeHtml(drReason ?? '')}</p>
        <div class="row">
          <button type="button" id="drStatus" class="ghost">Status</button>
          <button type="button" id="drTick" class="ghost">Tick</button>
        </div>
      </section>

      <section class="card">
        <h2 style="margin:0 0 .6rem;font-size:1rem">Platform (subs · gourmet · experiments)</h2>
        <div class="row" style="gap:.35rem;flex-wrap:wrap">
          <input id="inviteCode" placeholder="INVITE-CODE" style="max-width:9rem" />
          <input id="inviteUses" type="number" value="10" style="max-width:4rem" aria-label="max uses" />
          <button type="button" id="issueInvite" class="ghost">Issue invite</button>
        </div>
        <div class="row" style="gap:.35rem;flex-wrap:wrap;margin-top:.4rem">
          <input id="curatePid" placeholder="productId" style="flex:1" />
          <input id="curateRank" type="number" value="1" style="max-width:4rem" aria-label="rank" />
          <button type="button" id="curate" class="ghost">Curate gourmet</button>
        </div>
        <div class="row" style="gap:.35rem;flex-wrap:wrap;margin-top:.4rem">
          <input id="expMetric" value="aov" style="max-width:7rem" aria-label="metric" />
          <input id="expBaseline" type="number" value="550" style="max-width:5rem" aria-label="baseline" />
          <input id="expVariant" value="gourmet-banner" style="flex:1" aria-label="variant" />
          <button type="button" id="runExp" class="ghost">Run experiment</button>
        </div>
        <p class="muted">${platformMsg}</p>
        <div class="row" style="gap:.35rem;flex-wrap:wrap;margin-top:.4rem">
          <button type="button" id="loadRx" class="ghost">Load prescriptions</button>
        </div>
        <ul class="plain">
          ${prescriptions
            .map(
              (rx) =>
                `<li>${rx.status} · ${escapeHtml(rx.issuedBy)} · <code>${short(rx.id)}</code>
                  ${
                    rx.status === 'PENDING'
                      ? `<button type="button" class="ghost" data-rx="${rx.id}" data-rx-s="APPROVED">Approve</button>
                         <button type="button" class="ghost" data-rx="${rx.id}" data-rx-s="REJECTED">Reject</button>`
                      : ''
                  }</li>`,
            )
            .join('') || '<li class="muted">No prescriptions loaded</li>'}
        </ul>
      </section>

      <section class="card">
        <h2 style="margin:0 0 .6rem;font-size:1rem">Feature flags (${featureFlags.length})</h2>
        <p class="muted" style="margin:0 0 .5rem">
          <code>GET/PATCH /config/flags</code> · Redis <code>faltu:flags</code> · admin write
        </p>
        <table>
          <thead>
            <tr><th>Key</th><th>On</th><th>Kill</th><th></th></tr>
          </thead>
          <tbody>
            ${
              featureFlags.length
                ? featureFlags
                    .map(
                      (f) => `
              <tr>
                <td>
                  <code>${escapeHtml(f.key)}</code>
                  <div class="muted" style="font-size:.8rem">${escapeHtml(f.description ?? '')}</div>
                </td>
                <td><span class="badge">${f.enabled ? 'on' : 'off'}</span></td>
                <td><span class="badge">${f.killSwitch ? 'kill' : '—'}</span></td>
                <td class="row">
                  <button type="button" class="ghost" data-flag-on="${escapeHtml(f.key)}">On</button>
                  <button type="button" class="ghost" data-flag-off="${escapeHtml(f.key)}">Off</button>
                  <button type="button" class="danger" data-flag-kill="${escapeHtml(f.key)}">Kill</button>
                  <button type="button" class="ghost" data-flag-unkill="${escapeHtml(f.key)}">Unkill</button>
                </td>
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
          <button type="button" id="auto-assign" class="ghost" title="FIFO all PACKED">Auto-assign</button>
        </div>
        <p class="muted" style="margin:0 0 .5rem">All stores · <code>GET /dispatch/queue</code></p>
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
        <h2 style="margin:0 0 .6rem;font-size:1rem">Payments (${payments.length})</h2>
        <table>
          <thead>
            <tr><th>Id</th><th>Order</th><th>Status</th><th>Amount</th><th></th></tr>
          </thead>
          <tbody>
            ${
              payments.length
                ? payments
                    .map(
                      (p) => `
              <tr>
                <td><code>${short(String(p.id))}</code></td>
                <td><code>${short(String(p.orderId))}</code></td>
                <td><span class="badge">${escapeHtml(String(p.status))}</span></td>
                <td>${p.amountPaisa}</td>
                <td>
                  ${
                    p.status === 'CONFIRMED'
                      ? `<button type="button" class="danger" data-refund="${p.id}">Refund</button>`
                      : ''
                  }
                </td>
              </tr>`,
                    )
                    .join('')
                : '<tr><td colspan="5" class="muted">No payments</td></tr>'
            }
          </tbody>
        </table>
      </section>

      <section class="card">
        <h2 style="margin:0 0 .6rem;font-size:1rem">Notifications (global · ${notifications.length})</h2>
        <p class="muted" style="margin:0 0 .5rem">Admin/support see newest system-wide (in-process buffer).</p>
        <table>
          <thead>
            <tr><th>When</th><th>User</th><th>Title</th><th>Body</th><th></th></tr>
          </thead>
          <tbody>
            ${
              notifications.length
                ? notifications
                    .map((n) => {
                      const when = String(n.createdAt ?? '').slice(11, 19) || '—';
                      return `
              <tr>
                <td class="muted">${escapeHtml(when)}</td>
                <td><code>${short(String(n.userId))}</code></td>
                <td>${escapeHtml(n.title)}${n.read ? '' : ' <span class="badge">new</span>'}</td>
                <td class="muted">${escapeHtml(n.body)}</td>
                <td><code class="muted">${short(String(n.id))}</code></td>
              </tr>`;
                    })
                    .join('')
                : '<tr><td colspan="5" class="muted">No notifications yet (drive order status changes)</td></tr>'
            }
          </tbody>
        </table>
      </section>

      <section class="card">
        <div class="row" style="justify-content:space-between;align-items:center;margin:0 0 .6rem">
          <h2 style="margin:0;font-size:1rem">Welfare compliance (${welfare?.quarter ?? '—'})</h2>
          <div class="row" style="gap:.35rem">
            <select id="welfareQuarter" style="padding:.25rem">
              ${recentQuarters().map((q) => `<option value="${q}" ${q === welfareQuarter ? 'selected' : ''}>${q}</option>`).join('')}
            </select>
            <button type="button" id="applyWelfareQuarter" class="ghost">View</button>
            <button type="button" id="markFiled" class="ghost" ${welfare?.filing?.deposited ? 'disabled' : ''}>
              ${welfare?.filing?.deposited ? 'Filed ✓' : 'Mark filed'}
            </button>
          </div>
        </div>
        <p class="muted" style="margin:0 0 .5rem">
          <code>GET /compliance/welfare/KARNATAKA/:quarter</code> · Karnataka act: ₹0.50/2W · ₹0.75/3W · ₹1.00/4W per ride
        </p>
        ${
          welfare
            ? `
        <table>
          <thead><tr><th>2W rides</th><th>3W rides</th><th>4W rides</th><th>Fee (paisa)</th><th>Deposited</th></tr></thead>
          <tbody>
            <tr>
              <td>${welfare.rides2W}</td>
              <td>${welfare.rides3W}</td>
              <td>${welfare.rides4W}</td>
              <td>${welfare.feePaisa}</td>
              <td class="muted">${welfare.filing?.deposited ? new Date(welfare.filing.depositDate ?? '').toISOString().slice(0, 10) : '—'}</td>
            </tr>
          </tbody>
        </table>`
            : '<p class="muted">Load an admin token to see accruals.</p>'
        }
      </section>

      <p class="status" role="status">${escapeHtml(statusMsg)}</p>
    </main>
  `;

on(document.querySelector('#save'), 'click', () => {
    token = (document.querySelector('#token') as HTMLTextAreaElement).value.trim();
    localStorage.setItem('faltu_admin_token', token);
    setStatus('Loading…');
    void refresh()
      .then(() => setStatus('Loaded'))
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#reload'), 'click', () => {
    void refresh()
      .then(() => setStatus('Reloaded'))
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#applyWelfareQuarter'), 'click', () => {
    welfareQuarter =
      (document.querySelector('#welfareQuarter') as HTMLSelectElement | null)?.value ??
      welfareQuarter;
    void refresh()
      .then(() => setStatus(`Welfare ${welfareQuarter}`))
      .catch((e) => setStatus(String(e)));
  });
  on(document.querySelector('#markFiled'), 'click', () => {
    void client()
      .markWelfareFilingDeposited('KARNATAKA', welfareQuarter, {})
      .then(() => refresh())
      .then(() => setStatus('Filing marked deposited'))
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#applyBuyer'), 'click', () => {
    buyerFilter = (document.querySelector('#buyerFilter') as HTMLInputElement | null)?.value.trim() ?? '';
    void refresh()
      .then(() => setStatus(buyerFilter ? `Orders for buyer ${short(buyerFilter)}` : 'All orders'))
      .catch((e: unknown) => setStatus(e instanceof Error ? e.message : String(e)));
  });
on(document.querySelector('#applyFilter'), 'click', () => {
    statusFilter = (document.querySelector('#statusFilter') as HTMLInputElement).value.trim();
    void refresh().catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#lookupBtn'), 'click', () => {
    const id = (document.querySelector('#lookupId') as HTMLInputElement).value.trim();
    if (!id) return;
    void client()
      .getOrder(id)
      .then((o) => {
        lookupOrder = o;
        render();
        setStatus(`Loaded ${short(o.id)} · ${o.status}`);
      })
      .catch((e: unknown) => setStatus(e instanceof Error ? e.message : String(e)));
  });

  const lookupClearBtn = document.querySelector('#lookupClear');
  if (lookupClearBtn) {
    on(lookupClearBtn, 'click', () => {
      lookupOrder = null;
      render();
    });
  }

  document.querySelectorAll('[data-cancel]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['cancel']!;
      const reason = window.prompt('Cancel reason (annotated on event)', 'ops-initiated')?.trim();
      void client()
        .cancelOrder(id, reason ? { reason } : undefined)
        .then((o) => refresh().then(() => o))
        .then((o) =>
          setStatus(
            o.refund?.paymentStatus === 'REFUNDED'
              ? `Cancelled ${short(id)} · refunded · ${o.status}`
              : `Cancelled ${short(id)} · ${o.status}`,
          ),
        )
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-complete-return]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['completeReturn']!;
      void client()
        .completeOrderReturn(id)
        .then((o) => refresh().then(() => o))
        .then((o) => setStatus(`Return complete ${short(id)} · ${o.status}`))
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-settle]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['settle']!;
      void client()
        .settleOrder(id)
        .then((o) => refresh().then(() => o))
        .then((o) => setStatus(`Settled ${short(id)} · ${o.status}`))
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-events]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['events']!;
      void client()
        .getOrderTimeline(id)
        .then((tl) =>
          setStatus(
            `${tl.status} · ${tl.events.map((e) => `${e.fromStatus}→${e.toStatus}`).join(' · ')} · actions ${JSON.stringify(tl.actions)}`,
          ),
        )
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-advance]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['advance']!;
      void advanceToDelivered(id)
        .then(() => refresh())
        .then(() => setStatus(`Advanced ${short(id)} toward DELIVERED`))
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-refund]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['refund']!;
      void client()
        .refundPayment(id)
        .then(() => refresh())
        .then(() => setStatus(`Refunded ${short(id)}`))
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

  document.querySelectorAll('[data-rx]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['rx']!;
      const status = (btn as HTMLElement).dataset['rxS'] as 'APPROVED' | 'REJECTED';
      void client()
        .reviewPrescription(id, status)
        .then(() => client().listAllPrescriptions())
        .then((rxs) => {
          prescriptions = rxs;
          setStatus(`Rx ${status}`);
        })
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-city-save]').forEach((btn) => {
    on(btn, 'click', () => {
      const slug = (btn as HTMLElement).dataset['citySave']!;
      const patch: Record<string, number | string> = {};
      document
        .querySelectorAll(`[data-city="${slug}"]`)
        .forEach((el) => {
          const f = (el as HTMLElement).dataset['f']!;
          const v = (el as HTMLInputElement).value.trim();
          patch[f] = f === 'openLocal' || f === 'closeLocal' ? v : Number(v);
        });
      void client()
        .updateCity(slug, patch)
        .then((c) =>
          refresh().then(() =>
            setStatus(`City ${slug} updated (fee ${c.deliveryFeePaisa}p, SLA ${c.slaMinutes}m)`),
          ),
        )
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-flag-on]').forEach((btn) => {
    on(btn, 'click', () => {
      const key = (btn as HTMLElement).dataset['flagOn']!;
      void client()
        .updateFlag(key, { enabled: true, killSwitch: false })
        .then(() => refresh())
        .then(() => setStatus(`Flag ${key} → on`))
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-flag-off]').forEach((btn) => {
    on(btn, 'click', () => {
      const key = (btn as HTMLElement).dataset['flagOff']!;
      void client()
        .updateFlag(key, { enabled: false })
        .then(() => refresh())
        .then(() => setStatus(`Flag ${key} → off`))
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-flag-kill]').forEach((btn) => {
    on(btn, 'click', () => {
      const key = (btn as HTMLElement).dataset['flagKill']!;
      void client()
        .updateFlag(key, { killSwitch: true })
        .then(() => refresh())
        .then(() => setStatus(`Flag ${key} kill switch on`))
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-flag-unkill]').forEach((btn) => {
    on(btn, 'click', () => {
      const key = (btn as HTMLElement).dataset['flagUnkill']!;
      void client()
        .updateFlag(key, { killSwitch: false, enabled: true })
        .then(() => refresh())
        .then(() => setStatus(`Flag ${key} kill switch off`))
        .catch((e) => setStatus(String(e)));
    });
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
  let order = await api.getOrder(orderId);
  let guard = 0;
  while (order.status !== 'DELIVERED' && guard++ < 12) {
    const next = NEXT[String(order.status)];
    if (!next) throw new Error(`Cannot advance from ${String(order.status)}`);
    order = await api.transitionOrderStatus(orderId, next);
  }
  return order;
}

// S2.23 — dark mode default (ops app); stored 'light' override wins.
document.documentElement.classList.toggle(
  'dark',
  darkModeDefault({ load: () => localStorage.getItem('faltu_admin_theme') }) === 'dark',
);

render();
if (token) {
  void refresh().catch((e) => setStatus(String(e)));
}
// Live push via ws-gateway (order transitions mirror onto ops:orders);
// 120s poll stays as a reconciliation safety net.
const WS_URL = (import.meta.env.VITE_WS_URL as string | undefined) ?? 'ws://localhost:3001';
connectOpsSocket({
  url: WS_URL,
  getToken: () => token || null,
  onEvent: () => {
    if (token) void refresh().catch(() => undefined);
  },
});
// Fleet map feed (REALTIME_OPS_DASHBOARD.md Fleet map): ops:fleet carries
// location.ping / location.matched frames via the ws-gateway bridge.
connectOpsSocket({
  url: WS_URL,
  getToken: () => token || null,
  getChannel: () => 'ops:fleet',
  onEvent: (event, data) => {
    const d = data as {
      riderId?: string;
      lat?: number;
      lng?: number;
      speed?: number;
      batteryLevel?: number;
    };
    if (
      (event !== 'location.ping' && event !== 'location.matched') ||
      !d?.riderId ||
      typeof d.lat !== 'number' ||
      typeof d.lng !== 'number'
    ) {
      return;
    }
    fleetPoints.set(d.riderId, {
      riderId: d.riderId,
      lat: d.lat,
      lng: d.lng,
      speedKmh: d.speed,
      batteryLevel: d.batteryLevel,
      updatedAt: Date.now(),
    });
    scheduleRender();
  },
});
setInterval(() => {
  if (token) void refresh().catch(() => undefined);
}, 120_000);
// Service health cadence per REALTIME_OPS_DASHBOARD.md — every 10s.
setInterval(() => {
  if (token) void pollServiceHealth().catch(() => undefined);
}, 10_000);
