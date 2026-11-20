/**
 * Ops dashboard section (REALTIME_OPS_DASHBOARD.md): /ops/metrics + /ops/alerts
 * + live fleet fixes off ops:fleet + service health pings. Extracted from
 * main.ts behind explicit deps — HTML output identical to the inline original.
 */
import type { OpsMetrics, SlaBreach, MoneyException } from '@faltu/api-client';
import { escapeHtml, short } from '@faltu/utils/ui';
import { deriveIncidents, type Incident } from '@faltu/utils/ops-incidents';
import { STALE_MS, fitFleetView, projectRider, pruneStale, type FleetPoint } from '../fleet-map.js';

export type { OpsMetrics, SlaBreach, MoneyException } from '@faltu/api-client';

export interface OpsSectionDeps {
  /** Caller binds api.getOpsMetrics. */
  fetchMetrics(): Promise<OpsMetrics>;
  /** Caller binds api.getOpsAlerts. */
  fetchAlerts(): Promise<{ slaBreaches: SlaBreach[]; moneyExceptions?: MoneyException[] }>;
}

/** Severity → CSS colour for the incident badge. */
const SEV_COLOR: Record<string, string> = { CRITICAL: '#f87171', HIGH: '#fbbf24', MEDIUM: '#60a5fa' };

export function createOpsSection(deps: OpsSectionDeps) {
  let metrics: OpsMetrics | null = null;
  let breaches: SlaBreach[] = [];
  /** Money exceptions (Stage 1 W7): the ledger and the order disagree. */
  let moneyExceptions: MoneyException[] = [];
  /** Live rider fixes off the ops:fleet channel (fleet-ops bridge). */
  const fleetPoints = new Map<string, FleetPoint>();
  const serviceHealth: { monolith: boolean; gateway: boolean | null } = { monolith: false, gateway: null };
  let metricsRequestGeneration = 0;
  let healthRequestGeneration = 0;

  /** Derive incidents from the signals we actually have. */
  function currentIncidents(): Incident[] {
    return deriveIncidents({
      monolithOk: serviceHealth.monolith,
      gatewayOk: serviceHealth.gateway,
      fleet: metrics?.fleet ?? null,
      errors: metrics?.errors ?? null,
      breaches,
    });
  }

  return {
    /** Fetches metrics + alerts; failures degrade to null / [] exactly like the original try/catch. */
    async load(): Promise<void> {
      const requestGeneration = ++metricsRequestGeneration;
      let nextMetrics: OpsMetrics | null;
      try {
        nextMetrics = await deps.fetchMetrics();
        // A malformed-but-200 payload must degrade to null, not crash render()
        // mid-template (that froze the whole console on its previous frame).
        if (nextMetrics && (!nextMetrics.velocity || !nextMetrics.activeByStatus || !nextMetrics.topSurgeZones)) nextMetrics = null;
      } catch {
        nextMetrics = null;
      }
      if (requestGeneration !== metricsRequestGeneration) return;
      metrics = nextMetrics;

      try {
        const alerts = await deps.fetchAlerts();
        if (requestGeneration !== metricsRequestGeneration) return;
        breaches = alerts.slaBreaches ?? [];
        moneyExceptions = alerts.moneyExceptions ?? [];
      } catch {
        if (requestGeneration !== metricsRequestGeneration) return;
        breaches = [];
        moneyExceptions = [];
      }
      if (requestGeneration !== metricsRequestGeneration) return;

      // Stale riders leave the map until their next ping.
      for (const [id, p] of fleetPoints) {
        if (Date.now() - p.updatedAt > STALE_MS) fleetPoints.delete(id);
      }
    },

    /** Service health row pings. Gateway read may be cross-origin-blocked → unknown rather than red. */
    async pollServiceHealth(urls: { apiBase: string; wsHttpBase: string }): Promise<void> {
      const requestGeneration = ++healthRequestGeneration;
      try {
        const ready = await fetch(`${urls.apiBase}/readyz`);
        if (requestGeneration !== healthRequestGeneration) return;
        serviceHealth.monolith = ready.ok;
      } catch {
        if (requestGeneration !== healthRequestGeneration) return;
        serviceHealth.monolith = false;
      }
      try {
        const response = await fetch(`${urls.wsHttpBase}/health`);
        if (requestGeneration !== healthRequestGeneration) return;
        const body = (await response.json().catch(() => null)) as { status?: string } | null;
        if (requestGeneration !== healthRequestGeneration) return;
        serviceHealth.gateway = response.ok && body?.status === 'ok';
      } catch {
        if (requestGeneration !== healthRequestGeneration) return;
        serviceHealth.gateway = null;
      }
    },

    /** Upsert a live fix from the ops:fleet socket; stamps updatedAt internally. */
    recordFix(fix: Omit<FleetPoint, 'updatedAt'> & { updatedAt?: number }): void {
      fleetPoints.set(fix.riderId, { ...fix, updatedAt: Date.now() });
    },

    /** Ops dashboard card — incident titles + metrics + SLA + fleet. */
    render(busyRiderIds: Set<string>): string {
      const pts = pruneStale([...fleetPoints.values()], Date.now());
      const fleetView = fitFleetView(pts);
      const fleetSvg =
        pts.length === 0
          ? '<p class="muted">no live fixes yet — waiting on ops:fleet</p>'
          : (() => {
              // idle vs busy (REALTIME_OPS_DASHBOARD.md): a rider with active load is busy
              const dots = pts
                .map((p) => {
                  const c = projectRider(p.lat, p.lng, fleetView);
                  if (!c) return '';
                  const fill = busyRiderIds.has(p.riderId) ? '#fbbf24' : '#4ade80';
                  return `<circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="2.2" fill="${fill}"><title>${escapeHtml(p.riderId)}${p.speedKmh !== undefined ? ` · ${Math.round(p.speedKmh)} km/h` : ''}</title></circle>`;
                })
                .join('');
              return `<svg viewBox="0 0 100 100" role="img" aria-label="Relative live rider positions fitted to the current fleet" style="width:100%;max-width:260px;height:auto;background:#10141f;border:.5px solid #2a3145;border-radius:.5rem">${dots}</svg><p class="muted"><span style="color:#4ade80">●</span> idle <span style="color:#fbbf24">●</span> busy · ${pts.length} fresh rider fixes</p>`;
            })();

      const incidents = currentIncidents();
      const incidentHtml =
        incidents.length === 0
          ? '<p class="muted">no active incidents</p>'
          : `<ul style="margin:.2rem 0 .5rem;padding-left:1.2rem">${incidents
              .map(
                (i) =>
                  `<li style="margin:.15rem 0"><strong style="color:${SEV_COLOR[i.severity] ?? '#e5e7eb'}">${escapeHtml(i.severity)}</strong> <span class="badge">${escapeHtml(i.system)}</span> ${escapeHtml(i.title)} — <span class="muted">${escapeHtml(i.nextAction)}</span></li>`,
              )
              .join('')}</ul>`;

      const err = metrics?.errors ?? null;
      const errHtml = err
        ? err.ratio !== null
          ? `5xx <strong>${(err.ratio * 100).toFixed(1)}%</strong> (${err.serverErrors}/${err.total})${err.top.length ? ` · worst: ${err.top.map((t) => `${escapeHtml(t.route)} (${t.count})`).join(', ')}` : ''}`
          : `5xx <strong>—</strong> (${err.total} req, below sample floor)`
        : null;

      return `<section class="card admin-ops" id="panel-overview">
        <div class="admin-section-heading">
          <div><span class="admin-eyebrow">LIVE OPERATIONS</span><h2>Operations overview</h2><p class="muted">Marketplace health across food delivery and grocery fulfilment</p></div>
          <span class="admin-live-indicator"><i aria-hidden="true"></i> Live signals</span>
        </div>
        <div class="admin-kpi-grid" aria-label="Operational metrics">
          <article class="admin-kpi"><span>Orders / min</span><strong>${metrics ? metrics.velocity.perMinute : '—'}</strong><small>Rolling order velocity</small></article>
          <article class="admin-kpi"><span>Available riders</span><strong>${metrics?.fleet ? metrics.fleet.availableRiders : '—'}</strong><small>${metrics?.fleet ? `of ${metrics.fleet.poolSize} in pool` : 'Fleet metrics unavailable'}</small></article>
          <article class="admin-kpi"><span>Open incidents</span><strong>${incidents.length}</strong><small>${incidents.some((i) => i.severity === 'CRITICAL') ? 'Requires immediate attention' : 'Current incident signals'}</small></article>
          <article class="admin-kpi"><span>Money exceptions</span><strong>${moneyExceptions.length}</strong><small>Refund / payment reconciliation</small></article>
        </div>
        <div class="admin-ops-grid">
          <div class="admin-ops-panel"><h3>Incidents</h3>
        ${incidentHtml}
        ${
          metrics
            ? `<p class="muted" style="margin:.2rem 0 .5rem">
                 velocity <strong>${metrics.velocity.perMinute}</strong>/min ·
                 fleet <strong>${metrics.fleet ? `${metrics.fleet.availableRiders}/${metrics.fleet.poolSize}` : '—'}</strong> idle ·
                 surge ×<strong>${metrics.fleet ? metrics.fleet.surgeMultiplier : '—'}</strong>${errHtml ? `<br>${errHtml}` : ''}
               </p>
          <table>
             <thead><tr><th>Open status</th><th>Orders</th></tr></thead>
            <tbody>
               ${Object.entries(metrics.activeByStatus)
                 .sort((a, b) => b[1] - a[1])
                 .map(
                   ([status, count]) =>
                     `<tr><td><span class="badge">${escapeHtml(status)}</span></td><td>${count}</td></tr>`,
                 )
                 .join('') || '<tr><td colspan="2" class="muted">no open orders</td></tr>'}
            </tbody>
           </table>
           ${
             metrics.topSurgeZones.length
               ? `<h3 style="font-size:.9rem;margin:.6rem 0 .3rem">Top surge zones</h3>
          <table>
             <thead><tr><th>Zone</th><th>Demand</th><th>Supply</th><th>×Mult</th></tr></thead>
            <tbody>${metrics.topSurgeZones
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
          breaches.length
            ? `<table>
          <thead><tr><th>Order</th><th>Status</th><th>Stuck</th></tr></thead>
          <tbody>${breaches
            .slice(0, 10)
            .map(
              (b) =>
                `<tr><td><code>${escapeHtml(short(b.orderId))}</code></td><td><span class="badge">${escapeHtml(b.status)}</span></td><td>${b.minutesStuck} min</td></tr>`,
            )
            .join('')}</tbody>
        </table>
        ${breaches.length > 10 ? `<p class="muted">+${breaches.length - 10} more</p>` : ''}`
            : '<p class="muted">none 🎉</p>'
        }
        <h3 style="font-size:.9rem;margin:.6rem 0 .3rem">Money exceptions</h3>
        ${
          moneyExceptions.length
            ? `<table>
          <thead><tr><th>Kind</th><th>Order</th><th>Amount</th><th>Detail</th></tr></thead>
          <tbody>${moneyExceptions
            .slice(0, 10)
            .map(
              (m) =>
                `<tr><td><span class="badge">${escapeHtml(m.kind)}</span></td><td><code>${escapeHtml(short(m.orderId))}</code></td><td>₹${(m.amountPaisa / 100).toFixed(2)}</td><td>${escapeHtml(
                  m.kind === 'REFUND_STUCK'
                    ? `refund unsettled after ${m.refundRetryCount} attempt(s)`
                    : `payment failed · order ${m.orderStatus ?? '—'}`,
                )}</td></tr>`,
            )
            .join('')}</tbody>
        </table>
        ${moneyExceptions.length > 10 ? `<p class="muted">+${moneyExceptions.length - 10} more</p>` : ''}`
            : '<p class="muted">none 🎉</p>'
        }
        <h3 style="font-size:.9rem;margin:.6rem 0 .3rem">Service health</h3>
        <p class="muted admin-services">API ${serviceHealth.monolith ? 'healthy' : 'unavailable'} · Gateway ${serviceHealth.gateway === null ? 'unknown' : serviceHealth.gateway ? 'healthy' : 'unavailable'}</p>
          </div>
          <aside class="admin-ops-side"><h3>Fleet position spread <span class="muted">(ops:fleet live)</span></h3>${fleetSvg}<p class="muted">Idle and busy riders from the live fleet channel. Relative positions fitted to current fresh GPS fixes. This is not a street map or route display.</p></aside>
        </div>
      </section>`;
    },
  };
}
