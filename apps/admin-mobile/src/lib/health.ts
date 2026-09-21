/**
 * System health + incident derivation for the admin command center.
 *
 * Pure and testable so the control plane's *judgement* lives in one place
 * rather than in render code.
 *
 * TRUTHFULNESS: every state here is derived from data the backend actually
 * returns (`/ops/metrics`, `/ops/alerts`, `/readyz`, ws-gateway `/health`).
 * Nothing is invented. There is no backend "incident" entity and no fraud or
 * DLQ surface, so this module does not pretend one exists — it raises
 * incidents from the operational signals that are real, and the thresholds
 * below are explicitly *display* heuristics.
 */

import type { OpsMetrics, SlaBreach } from '@faltu/api-client';

export type HealthState = 'HEALTHY' | 'DEGRADED' | 'CRITICAL' | 'UNAVAILABLE' | 'UNKNOWN' | 'STALE';

export type IncidentSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM';

export interface SystemProbe {
  key: string;
  label: string;
  state: HealthState;
  /** Short supporting fact, e.g. "0 riders online". */
  detail: string;
  checkedAt: number | null;
}

/** One affected entity inside an incident. */
export interface IncidentMember {
  ref: string;
  /** Short supporting fact, e.g. "1269 min in this state". */
  detail: string;
  /** The same fact as a number, so ordering never parses display text. */
  minutes: number;
}

export interface Incident {
  id: string;
  severity: IncidentSeverity;
  /** Which subsystem is affected — keeps the blast radius obvious. */
  system: string;
  title: string;
  impact: string;
  /**
   * The entity to look at FIRST — the worst member. Null only when the
   * incident has no addressable entity (a service outage).
   */
  ref: string | null;
  refKind: 'order' | 'service' | null;
  /** ISO timestamp the condition was first observed, when known. */
  since: string | null;
  nextAction: string;
  /**
   * Every entity behind this incident, worst first. One systemic condition
   * produces ONE incident with N members, never N near-identical incidents —
   * ten copies of "order stuck" is alert fatigue, not information.
   */
  members: IncidentMember[];
}

/** Display heuristics — not backend SLAs. Documented so nobody reads them as truth. */
export const THRESHOLDS = {
  /** Minutes stuck before an order is raised as an incident at all. */
  breachHighMinutes: 45,
  /** Minutes stuck before the breach escalates to CRITICAL. */
  breachCriticalMinutes: 120,
  /** Surge multiplier worth surfacing as a capacity signal. */
  surgeWarn: 2,
} as const;

export interface HealthInput {
  /** `/readyz` reachable. */
  monolithOk: boolean | null;
  /** ws-gateway `/health` reachable; null = cross-origin unknown, not a failure. */
  gatewayOk: boolean | null;
  metrics: OpsMetrics | null;
  breaches: SlaBreach[];
}

const SEVERITY_RANK: Record<IncidentSeverity, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2 };

/** Raise incidents from real signals only. Order: most severe first. */
export function deriveIncidents(input: HealthInput): Incident[] {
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

  // One incident per STUCK STATE, not per order. The condition is shared; the
  // orders are members. This is what keeps the dashboard readable at 3am.
  const byStatus = new Map<string, SlaBreach[]>();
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

  const fleet = input.metrics?.fleet;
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

  // Severity first, then the worst incident within that severity — so the
  // largest blast radius is always the top card.
  return out.sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || worstMinutes(b) - worstMinutes(a),
  );
}

/** Longest stuck time inside an incident; 0 when it has no members. */
function worstMinutes(i: Incident): number {
  return i.members.reduce((n, m) => Math.max(n, m.minutes), 0);
}

/**
 * Roll incidents + service reachability into one headline state.
 *
 * HEALTHY is only claimed when *every* probe is healthy — a subsystem we
 * cannot observe must never read as healthy.
 */
export function overallHealth(incidents: Incident[], probes: SystemProbe[]): HealthState {
  if (probes.some((p) => p.state === 'UNAVAILABLE')) return 'UNAVAILABLE';
  if (incidents.some((i) => i.severity === 'CRITICAL')) return 'CRITICAL';
  if (incidents.length > 0) return 'DEGRADED';
  if (probes.some((p) => p.state !== 'HEALTHY')) return 'UNKNOWN';
  return 'HEALTHY';
}

export interface HealthSnapshot {
  state: HealthState;
  incidents: Incident[];
  probes: SystemProbe[];
  /** Counts by severity — drives the headline, never a wall of KPIs. */
  counts: Record<IncidentSeverity, number>;
}

export function buildHealth(input: HealthInput, now: number): HealthSnapshot {
  const probes = buildProbes(input, now);
  const incidents = deriveIncidents(input);
  return {
    state: overallHealth(incidents, probes),
    incidents,
    probes,
    counts: {
      CRITICAL: incidents.filter((i) => i.severity === 'CRITICAL').length,
      HIGH: incidents.filter((i) => i.severity === 'HIGH').length,
      MEDIUM: incidents.filter((i) => i.severity === 'MEDIUM').length,
    },
  };
}

function buildProbes(input: HealthInput, now: number): SystemProbe[] {
  const m = input.metrics;
  return [
    {
      key: 'api',
      label: 'API',
      state: input.monolithOk === null ? 'UNKNOWN' : input.monolithOk ? 'HEALTHY' : 'UNAVAILABLE',
      detail: input.monolithOk === null ? 'not probed' : input.monolithOk ? '/readyz ok' : '/readyz failed',
      checkedAt: now,
    },
    {
      key: 'realtime',
      label: 'Realtime',
      state: input.gatewayOk === null ? 'UNKNOWN' : input.gatewayOk ? 'HEALTHY' : 'UNAVAILABLE',
      detail: input.gatewayOk === null ? 'not reachable from this client' : input.gatewayOk ? 'gateway ok' : 'gateway down',
      checkedAt: now,
    },
    {
      key: 'orders',
      label: 'Orders',
      state: m === null ? 'UNKNOWN' : input.breaches.length > 0 ? 'DEGRADED' : 'HEALTHY',
      detail: m === null ? 'metrics unavailable' : `${input.breaches.length} stuck > ${THRESHOLDS.breachHighMinutes} min`,
      checkedAt: now,
    },
    {
      key: 'dispatch',
      label: 'Dispatch',
      state:
        m?.fleet == null
          ? 'UNKNOWN'
          : m.fleet.availableRiders === 0 && m.fleet.poolSize > 0
            ? 'DEGRADED'
            : 'HEALTHY',
      detail: m?.fleet ? `${m.fleet.availableRiders}/${m.fleet.poolSize} idle` : 'fleet unavailable',
      checkedAt: now,
    },
  ];
}
