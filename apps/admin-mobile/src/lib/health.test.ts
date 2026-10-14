import { describe, expect, it } from 'vitest';
import type { OpsMetrics, SlaBreach } from '@faltu/api-client';
import { buildHealth, deriveIncidents, overallHealth, THRESHOLDS } from './health';
import type { OpsErrorSnapshot } from '@faltu/utils/ops-incidents';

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

/** Structural input for the shared deriveIncidents (fleet/errors, not metrics). */
const calmInc: Parameters<typeof deriveIncidents>[0] = {
  monolithOk: true,
  gatewayOk: true,
  fleet: metrics().fleet,
  errors: null,
  breaches: [],
};

describe('deriveIncidents', () => {
  it('raises nothing when everything is healthy', () => {
    expect(deriveIncidents(calmInc)).toEqual([]);
  });

  it('raises a CRITICAL when the API is unreachable', () => {
    const out = deriveIncidents({ ...calmInc, monolithOk: false });
    expect(out[0]?.severity).toBe('CRITICAL');
    expect(out[0]?.system).toBe('API');
  });

  it('treats an unreachable gateway as HIGH, not CRITICAL', () => {
    const out = deriveIncidents({ ...calmInc, gatewayOk: false });
    expect(out).toHaveLength(1);
    expect(out[0]?.severity).toBe('HIGH');
  });

  it('treats an unknown gateway (cross-origin) as no incident', () => {
    expect(deriveIncidents({ ...calmInc, gatewayOk: null })).toEqual([]);
  });

  it('raises HIGH for a stuck order and escalates to CRITICAL past the threshold', () => {
    const high = deriveIncidents({ ...calmInc, breaches: [breach(THRESHOLDS.breachHighMinutes)] });
    expect(high[0]?.severity).toBe('HIGH');
    const crit = deriveIncidents({ ...calmInc, breaches: [breach(THRESHOLDS.breachCriticalMinutes)] });
    expect(crit[0]?.severity).toBe('CRITICAL');
  });

  it('links a breach incident back to the order so the admin can act', () => {
    const out = deriveIncidents({ ...calmInc, breaches: [breach(60)] });
    expect(out[0]?.ref).toBe('o1');
    expect(out[0]?.refKind).toBe('order');
  });

  it('raises HIGH when the rider pool is non-empty but nothing is idle', () => {
    const out = deriveIncidents({
      ...calmInc,
      fleet: { availableRiders: 0, poolSize: 8, surgeMultiplier: 1 },
    });
    expect(out.some((i) => i.id === 'fleet:empty' && i.severity === 'HIGH')).toBe(true);
  });

  it('does not raise a fleet incident when the pool itself is empty', () => {
    const out = deriveIncidents({
      ...calmInc,
      fleet: { availableRiders: 0, poolSize: 0, surgeMultiplier: 1 },
    });
    expect(out.some((i) => i.id === 'fleet:empty')).toBe(false);
  });

  it('raises MEDIUM for surge at or above the warn threshold', () => {
    const out = deriveIncidents({
      ...calmInc,
      fleet: { availableRiders: 2, poolSize: 8, surgeMultiplier: 2 },
    });
    expect(out.some((i) => i.id === 'surge:high' && i.severity === 'MEDIUM')).toBe(true);
  });

  it('folds orders stuck in the SAME state into one incident with members', () => {
    const out = deriveIncidents({
      ...calmInc,
      breaches: [breach(60), breach(200), breach(90)].map((b, i) => ({ ...b, orderId: `o${i}` })),
    });
    expect(out).toHaveLength(1);
    expect(out[0]?.id).toBe('breach:PICKING');
    expect(out[0]?.title).toBe('3 orders stuck in PICKING');
    expect(out[0]?.members).toHaveLength(3);
  });

  it('keeps different stuck states as separate incidents', () => {
    const out = deriveIncidents({
      ...calmInc,
      breaches: [
        { orderId: 'a', status: 'PICKING', storeId: 's1', minutesStuck: 60 },
        { orderId: 'b', status: 'PACKED', storeId: 's1', minutesStuck: 60 },
      ],
    });
    expect(out.map((i) => i.id).sort()).toEqual(['breach:PACKED', 'breach:PICKING']);
  });

  it('takes the severity of the worst member, not the first seen', () => {
    const out = deriveIncidents({
      ...calmInc,
      breaches: [breach(THRESHOLDS.breachHighMinutes), breach(THRESHOLDS.breachCriticalMinutes)],
    });
    expect(out[0]?.severity).toBe('CRITICAL');
  });

  it('orders members worst-first and points ref at the worst one', () => {
    const out = deriveIncidents({
      ...calmInc,
      breaches: [
        { orderId: 'mild', status: 'PICKING', storeId: 's1', minutesStuck: 50 },
        { orderId: 'awful', status: 'PICKING', storeId: 's1', minutesStuck: 900 },
      ],
    });
    expect(out[0]?.members.map((m) => m.ref)).toEqual(['awful', 'mild']);
    expect(out[0]?.ref).toBe('awful');
  });

  it('reports the worst wait in the impact line for a group', () => {
    const out = deriveIncidents({
      ...calmInc,
      breaches: [
        { orderId: 'a', status: 'PICKING', storeId: 's1', minutesStuck: 70 },
        { orderId: 'b', status: 'PICKING', storeId: 's1', minutesStuck: 310 },
      ],
    });
    expect(out[0]?.impact).toContain('310');
    expect(out[0]?.impact).toContain('2 buyers');
  });

  it('leads with the largest blast radius inside a severity band', () => {
    const out = deriveIncidents({
      ...calmInc,
      breaches: [
        { orderId: 'a', status: 'PICKING', storeId: 's1', minutesStuck: 130 },
        { orderId: 'b', status: 'PACKED', storeId: 's1', minutesStuck: 800 },
      ],
    });
    expect(out[0]?.id).toBe('breach:PACKED');
  });

  it('gives service incidents no members', () => {
    const out = deriveIncidents({ ...calmInc, monolithOk: false });
    expect(out[0]?.members).toEqual([]);
  });

  it('sorts most severe first', () => {
    const out = deriveIncidents({
      monolithOk: true,
      gatewayOk: false,
      fleet: { availableRiders: 2, poolSize: 8, surgeMultiplier: 3 },
      breaches: [breach(200)],
    });
    expect(out.map((i) => i.severity)).toEqual(['CRITICAL', 'HIGH', 'MEDIUM']);
  });

  it('raises HIGH when the 5xx ratio exceeds the warn threshold', () => {
    const errors: OpsErrorSnapshot = {
      windowMinutes: 5,
      total: 100,
      serverErrors: 10,
      ratio: 0.1,
      top: [{ route: '/orders', count: 8 }],
      sampledAt: '2026-01-01T00:00:00Z',
    };
    const out = deriveIncidents({ ...calmInc, errors });
    const inc = out.find((i) => i.id === 'http:5xx');
    expect(inc?.severity).toBe('HIGH');
    expect(inc?.title).toContain('10.0%');
    expect(inc?.impact).toContain('/orders');
  });

  it('does not raise a 5xx incident below the warn threshold', () => {
    const errors: OpsErrorSnapshot = {
      windowMinutes: 5,
      total: 1000,
      serverErrors: 10,
      ratio: 0.01,
      top: [],
      sampledAt: '2026-01-01T00:00:00Z',
    };
    expect(deriveIncidents({ ...calmInc, errors }).some((i) => i.id === 'http:5xx')).toBe(false);
  });

  it('does not raise a 5xx incident when ratio is null (below sample floor)', () => {
    const errors: OpsErrorSnapshot = {
      windowMinutes: 5,
      total: 1,
      serverErrors: 1,
      ratio: null,
      top: [],
      sampledAt: '2026-01-01T00:00:00Z',
    };
    expect(deriveIncidents({ ...calmInc, errors }).some((i) => i.id === 'http:5xx')).toBe(false);
  });
});

describe('overallHealth', () => {
  const probes = (state: 'HEALTHY' | 'UNAVAILABLE' | 'UNKNOWN') =>
    [{ key: 'api', label: 'API', state, detail: '', checkedAt: NOW }];

  it('is HEALTHY with no incidents and no unavailable probes', () => {
    expect(overallHealth([], probes('HEALTHY'))).toBe('HEALTHY');
  });

  it('is DEGRADED when only lower-severity incidents exist', () => {
    const inc = deriveIncidents({ ...calmInc, gatewayOk: false });
    expect(overallHealth(inc, probes('HEALTHY'))).toBe('DEGRADED');
  });

  it('is CRITICAL when a critical incident exists', () => {
    const inc = deriveIncidents({ ...calmInc, monolithOk: false });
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
