import { describe, expect, it } from 'vitest';
import type { OpsMetrics, SlaBreach } from '@faltu/api-client';
import { buildHealth, deriveIncidents, overallHealth, THRESHOLDS } from './health';

const NOW = 1_000_000;

function metrics(over: Partial<OpsMetrics> = {}): OpsMetrics {
  return {
    activeByStatus: { PICKING: 3 },
    velocity: { perMinute: 4, windowMinutes: 15, sampledAt: '2026-09-20T09:00:00Z' },
    fleet: { availableRiders: 5, poolSize: 8, surgeMultiplier: 1 },
    topSurgeZones: [],
    ...over,
  };
}

function breach(minutes: number): SlaBreach {
  return { orderId: 'o1', status: 'PICKING', storeId: 's1', minutesStuck: minutes };
}

const calm = { monolithOk: true, gatewayOk: true, metrics: metrics(), breaches: [] as SlaBreach[] };

describe('deriveIncidents', () => {
  it('raises nothing when everything is healthy', () => {
    expect(deriveIncidents(calm)).toEqual([]);
  });

  it('raises a CRITICAL when the API is unreachable', () => {
    const out = deriveIncidents({ ...calm, monolithOk: false });
    expect(out[0]?.severity).toBe('CRITICAL');
    expect(out[0]?.system).toBe('API');
  });

  it('treats an unreachable gateway as HIGH, not CRITICAL', () => {
    const out = deriveIncidents({ ...calm, gatewayOk: false });
    expect(out).toHaveLength(1);
    expect(out[0]?.severity).toBe('HIGH');
  });

  it('treats an unknown gateway (cross-origin) as no incident', () => {
    expect(deriveIncidents({ ...calm, gatewayOk: null })).toEqual([]);
  });

  it('raises HIGH for a stuck order and escalates to CRITICAL past the threshold', () => {
    const high = deriveIncidents({ ...calm, breaches: [breach(THRESHOLDS.breachHighMinutes)] });
    expect(high[0]?.severity).toBe('HIGH');
    const crit = deriveIncidents({ ...calm, breaches: [breach(THRESHOLDS.breachCriticalMinutes)] });
    expect(crit[0]?.severity).toBe('CRITICAL');
  });

  it('links a breach incident back to the order so the admin can act', () => {
    const out = deriveIncidents({ ...calm, breaches: [breach(60)] });
    expect(out[0]?.ref).toBe('o1');
    expect(out[0]?.refKind).toBe('order');
  });

  it('raises HIGH when the rider pool is non-empty but nothing is idle', () => {
    const out = deriveIncidents({
      ...calm,
      metrics: metrics({ fleet: { availableRiders: 0, poolSize: 8, surgeMultiplier: 1 } }),
    });
    expect(out.some((i) => i.id === 'fleet:empty' && i.severity === 'HIGH')).toBe(true);
  });

  it('does not raise a fleet incident when the pool itself is empty', () => {
    const out = deriveIncidents({
      ...calm,
      metrics: metrics({ fleet: { availableRiders: 0, poolSize: 0, surgeMultiplier: 1 } }),
    });
    expect(out.some((i) => i.id === 'fleet:empty')).toBe(false);
  });

  it('raises MEDIUM for surge at or above the warn threshold', () => {
    const out = deriveIncidents({
      ...calm,
      metrics: metrics({ fleet: { availableRiders: 2, poolSize: 8, surgeMultiplier: 2 } }),
    });
    expect(out.some((i) => i.id === 'surge:high' && i.severity === 'MEDIUM')).toBe(true);
  });

  it('sorts most severe first', () => {
    const out = deriveIncidents({
      monolithOk: true,
      gatewayOk: false,
      metrics: metrics({ fleet: { availableRiders: 2, poolSize: 8, surgeMultiplier: 3 } }),
      breaches: [breach(200)],
    });
    expect(out.map((i) => i.severity)).toEqual(['CRITICAL', 'HIGH', 'MEDIUM']);
  });
});

describe('overallHealth', () => {
  const probes = (state: 'HEALTHY' | 'UNAVAILABLE' | 'UNKNOWN') =>
    [{ key: 'api', label: 'API', state, detail: '', checkedAt: NOW }];

  it('is HEALTHY with no incidents and no unavailable probes', () => {
    expect(overallHealth([], probes('HEALTHY'))).toBe('HEALTHY');
  });

  it('is DEGRADED when only lower-severity incidents exist', () => {
    const inc = deriveIncidents({ ...calm, gatewayOk: false });
    expect(overallHealth(inc, probes('HEALTHY'))).toBe('DEGRADED');
  });

  it('is CRITICAL when a critical incident exists', () => {
    const inc = deriveIncidents({ ...calm, monolithOk: false });
    expect(overallHealth(inc, probes('HEALTHY'))).toBe('CRITICAL');
  });

  it('is UNAVAILABLE when a probe is unavailable', () => {
    expect(overallHealth([], probes('UNAVAILABLE'))).toBe('UNAVAILABLE');
  });

  it('is UNKNOWN when every probe is unknown', () => {
    expect(overallHealth([], probes('UNKNOWN'))).toBe('UNKNOWN');
  });
});

describe('buildHealth', () => {
  it('summarises counts and states for a calm system', () => {
    const snap = buildHealth(calm, NOW);
    expect(snap.state).toBe('HEALTHY');
    expect(snap.counts).toEqual({ CRITICAL: 0, HIGH: 0, MEDIUM: 0 });
    expect(snap.probes.map((p) => p.key)).toEqual(['api', 'realtime', 'orders', 'dispatch']);
  });

  it('never claims HEALTHY while metrics are unavailable', () => {
    const snap = buildHealth({ monolithOk: true, gatewayOk: true, metrics: null, breaches: [] }, NOW);
    expect(snap.state).not.toBe('HEALTHY');
  });
});
