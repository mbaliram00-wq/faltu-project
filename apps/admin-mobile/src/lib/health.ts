/**
 * System health + incident derivation for the admin command centre.
 *
 * Incident derivation lives in @faltu/utils/ops-incidents so admin-web and
 * admin-mobile share one set of thresholds.  This module adds the probe
 * layer (reachability) and the HealthSnapshot that the mobile UI consumes.
 */

import type { OpsMetrics, SlaBreach } from '@faltu/api-client';
import {
  deriveIncidents,
  THRESHOLDS,
  type Incident,
  type IncidentSeverity,
  type OpsErrorSnapshot,
} from '@faltu/utils/ops-incidents';

export { deriveIncidents, THRESHOLDS } from '@faltu/utils/ops-incidents';
export type { Incident, IncidentSeverity, IncidentMember } from '@faltu/utils/ops-incidents';

export type HealthState = 'HEALTHY' | 'DEGRADED' | 'CRITICAL' | 'UNAVAILABLE' | 'UNKNOWN' | 'STALE';

export interface SystemProbe {
  key: string;
  label: string;
  state: HealthState;
  /** Short supporting fact, e.g. "0 riders online". */
  detail: string;
  checkedAt: number | null;
}

export interface HealthInput {
  /** `/readyz` reachable. */
  monolithOk: boolean | null;
  /** ws-gateway `/health` reachable; null = cross-origin unknown, not a failure. */
  gatewayOk: boolean | null;
  metrics: OpsMetrics | null;
  breaches: SlaBreach[];
}

/** Adapt the api-client shapes to the structural types in @faltu/utils/ops-incidents. */
function toIncidentInput(input: HealthInput) {
  return {
    monolithOk: input.monolithOk,
    gatewayOk: input.gatewayOk,
    fleet: input.metrics?.fleet ?? null,
    errors: (input.metrics as { errors?: OpsErrorSnapshot } | null)?.errors ?? null,
    breaches: input.breaches,
  };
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
  const incidents = deriveIncidents(toIncidentInput(input));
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
