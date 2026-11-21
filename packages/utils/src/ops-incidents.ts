/**
 * Shared incident derivation for the admin command centre.
 *
 * Originally extracted from the historical admin-mobile health helpers.
 * The retained admin-web consumes the shared thresholds and judgement logic.
 * Structural types keep this module free of an @faltu/api-client dependency.
 *
 * TRUTHFULNESS: every incident is derived from data the backend actually
 * returns (`/ops/metrics`, `/ops/alerts`, `/readyz`, ws-gateway `/health`).
 * Thresholds are explicitly *display* heuristics, not backend SLAs.
 */

/* ── Structural input types (subset of @faltu/api-client shapes) ─────────── */

export interface OpsIncidentBreach {
  orderId: string;
  status: string;
  storeId: string;
  minutesStuck: number;
}

export interface OpsFleetSnapshot {
  availableRiders: number;
  poolSize: number;
  surgeMultiplier: number;
}

/** 5-minute error snapshot from the monolith's ring buffer. */
export interface OpsErrorSnapshot {
  windowMinutes: number;
  total: number;
  serverErrors: number;
  /** 5xx / total over the window; null when the sample floor is not met. */
  ratio: number | null;
  top: { route: string; count: number }[];
  sampledAt: string;
}

export interface OpsIncidentInput {
  /** `/readyz` reachable. */
  monolithOk: boolean | null;
  /** ws-gateway `/health` reachable; null = cross-origin unknown, not a failure. */
  gatewayOk: boolean | null;
  fleet: OpsFleetSnapshot | null;
  /** 5-minute error snapshot; omitted when unavailable. */
  errors?: OpsErrorSnapshot | null;
  breaches: OpsIncidentBreach[];
}

/* ── Types ───────────────────────────────────────────────────────────────── */

export type IncidentSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM';

/** One affected entity inside an incident. */
export interface IncidentMember {
  ref: string;
  detail: string;
  minutes: number;
}

export interface Incident {
  id: string;
  severity: IncidentSeverity;
  system: string;
  title: string;
  impact: string;
  ref: string | null;
  refKind: 'order' | 'service' | null;
  since: string | null;
  nextAction: string;
  members: IncidentMember[];
}

/** Display heuristics — not backend SLAs. */
export const THRESHOLDS = {
  breachHighMinutes: 45,
  breachCriticalMinutes: 120,
  surgeWarn: 2,
  /** 5xx / total ratio above this raises a HIGH incident. Matches Prometheus High5xxRate. */
  errorRatioWarn: 0.05,
} as const;

const SEVERITY_RANK: Record<IncidentSeverity, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2 };

/** Raise incidents from real signals only. Order: most severe first. */
export function deriveIncidents(input: OpsIncidentInput): Incident[] {
  const out: Incident[] = [];

  if (input.monolithOk === false) {
    out.push({
      id: 'svc:monolith',
      severity: 'CRITICAL',
      system: 'API',
      title: 'Monolith API unreachable',
      impact: 'Every console read and mutation fails while this is down.',
      ref: null,
      refKind: null,
      since: null,
      nextAction: 'Check the monolith container and /readyz before taking any action.',
      members: [],
    });
  }

  if (input.gatewayOk === false) {
    out.push({
      id: 'svc:gateway',
      severity: 'HIGH',
      system: 'Realtime',
      title: 'Realtime gateway unreachable',
      impact: 'Live updates stop; screens fall back to periodic polling and can go stale.',
      ref: null,
      refKind: null,
      since: null,
      nextAction: 'Check the ws-gateway container. Data stays readable but not live.',
      members: [],
    });
  }

  // One incident per STUCK STATE, not per order.
  const byStatus = new Map<string, OpsIncidentBreach[]>();
  for (const b of input.breaches) {
    const status = String(b.status);
    const bucket = byStatus.get(status);
    if (bucket) bucket.push(b);
    else byStatus.set(status, [b]);
  }

  for (const [status, group] of byStatus) {
    const members = [...group]
      .sort((a, b) => b.minutesStuck - a.minutesStuck)
      .map((b) => ({ ref: b.orderId, detail: `${b.minutesStuck} min`, minutes: b.minutesStuck }));
    const worst = members[0];
    const worstMinutes = group.reduce((n, b) => Math.max(n, b.minutesStuck), 0);
    const critical = worstMinutes >= THRESHOLDS.breachCriticalMinutes;
    const count = members.length;

    out.push({
      id: `breach:${status}`,
      severity: critical ? 'CRITICAL' : 'HIGH',
      system: 'Fulfilment',
      title: count === 1 ? `Order stuck in ${status}` : `${count} orders stuck in ${status}`,
      impact:
        count === 1
          ? `${worstMinutes} min in the same state — the buyer is still waiting.`
          : `Worst ${worstMinutes} min in the same state — ${count} buyers are still waiting.`,
      ref: worst?.ref ?? null,
      refKind: 'order',
      since: null,
      nextAction: 'Open the order timeline to see which transition stalled.',
      members,
    });
  }

  const fleet = input.fleet;
  if (fleet && fleet.poolSize > 0 && fleet.availableRiders === 0) {
    out.push({
      id: 'fleet:empty',
      severity: 'HIGH',
      system: 'Dispatch',
      title: 'No riders available',
      impact: `${fleet.poolSize} in the pool, 0 idle — new orders cannot be assigned.`,
      ref: null,
      refKind: null,
      since: null,
      nextAction: 'Check rider supply for the affected zone before raising surge.',
      members: [],
    });
  }

  if (fleet && fleet.surgeMultiplier >= THRESHOLDS.surgeWarn) {
    out.push({
      id: 'surge:high',
      severity: 'MEDIUM',
      system: 'Dispatch',
      title: `Surge ×${fleet.surgeMultiplier}`,
      impact: 'Demand is outstripping supply in at least one zone; delivery fees are uplifted.',
      ref: null,
      refKind: null,
      since: null,
      nextAction: 'Review top surge zones and confirm the multiplier is intended.',
      members: [],
    });
  }

  // 5xx ratio incident — only when the ring buffer has enough samples.
  const err = input.errors;
  if (err && err.ratio !== null && err.ratio > THRESHOLDS.errorRatioWarn) {
    const pct = (err.ratio * 100).toFixed(1);
    const worstRoute = err.top[0]?.route ?? null;
    out.push({
      id: 'http:5xx',
      severity: 'HIGH',
      system: 'API',
      title: `5xx rate ${pct}% (5 min)`,
      impact: `${err.serverErrors} of ${err.total} requests failed. ${worstRoute ? `Worst route: ${worstRoute}.` : ''}`,
      ref: null,
      refKind: null,
      since: null,
      nextAction: 'Check monolith logs for the failing route; Prometheus High5xxRate may have fired.',
      members: [],
    });
  }

  return out.sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || worstMinutes(b) - worstMinutes(a),
  );
}

/** Longest stuck time inside an incident; 0 when it has no members. */
function worstMinutes(i: Incident): number {
  return i.members.reduce((n, m) => Math.max(n, m.minutes), 0);
}
