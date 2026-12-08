import { describe, expect, it } from 'vitest';
import {
  deriveStageSamples,
  summariseEtaSnapshots,
  summariseMinutes,
  type EtaSnapshot,
  type LifecycleEvent,
} from './baseline.js';

const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 10, minute));

function event(
  orderId: string,
  fromStatus: string,
  toStatus: string,
  minute: number,
): LifecycleEvent {
  return { orderId, fromStatus, toStatus, createdAt: at(minute) };
}

describe('deriveStageSamples', () => {
  it('derives every ordered stage and the end-to-end duration per mode', () => {
    const events = [
      event('g1', 'CREATED', 'PENDING_PAYMENT', 0),
      event('g1', 'PENDING_PAYMENT', 'PAYMENT_CONFIRMED', 1),
      event('g1', 'PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 3),
      event('g1', 'STORE_ACCEPTED', 'PICKING', 5),
      event('g1', 'PICKING', 'PACKED', 9),
      event('g1', 'PACKED', 'ASSIGNED', 12),
      event('g1', 'ASSIGNED', 'PICKED_UP', 14),
      event('g1', 'PICKED_UP', 'DELIVERED', 24),
    ];
    const samples = deriveStageSamples(events, (id) => (id === 'g1' ? 'grocery' : null));
    const minutes = Object.fromEntries(samples.map((sample) => [sample.stage, sample.minutes]));
    expect(minutes).toEqual({
      'PAYMENT_CONFIRMED->STORE_ACCEPTED': 2,
      'STORE_ACCEPTED->PACKED': 6,
      'PACKED->ASSIGNED': 3,
      'ASSIGNED->PICKED_UP': 2,
      'PICKED_UP->DELIVERED': 10,
      'PAYMENT_CONFIRMED->DELIVERED': 23,
    });
    expect(samples.every((sample) => sample.mode === 'grocery')).toBe(true);
  });

  it('uses the first occurrence so a duplicate transition cannot stretch a stage', () => {
    const events = [
      event('o1', 'PENDING_PAYMENT', 'PAYMENT_CONFIRMED', 1),
      event('o1', 'PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 3),
      event('o1', 'PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 20),
      event('o1', 'STORE_ACCEPTED', 'PACKED', 9),
    ];
    const samples = deriveStageSamples(events, () => 'food');
    expect(samples.find((sample) => sample.stage === 'PAYMENT_CONFIRMED->STORE_ACCEPTED')?.minutes).toBe(2);
    expect(samples.find((sample) => sample.stage === 'STORE_ACCEPTED->PACKED')?.minutes).toBe(6);
  });

  it('excludes cancelled, failed and re-attempted orders from first-attempt metrics', () => {
    const events = [
      event('cancelled', 'PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 1),
      event('cancelled', 'STORE_ACCEPTED', 'CANCELLED', 2),
      event('retried', 'PICKED_UP', 'FAILED_DELIVERY', 1),
      event('retried', 'FAILED_DELIVERY', 'RE_ATTEMPT', 2),
      event('returned', 'PICKED_UP', 'DELIVERED', 1),
      event('returned', 'DELIVERED', 'RETURN_REQUESTED', 2),
      event('returned', 'RETURN_REQUESTED', 'RETURNED', 3),
      event('delivered', 'ASSIGNED', 'PICKED_UP', 1),
      event('delivered', 'PICKED_UP', 'DELIVERED', 2),
    ];
    const ids = deriveStageSamples(events, () => 'grocery').map((sample) => sample.orderId);
    // Cancelled, failed, re-attempted and returned orders are excluded from
    // the first-attempt baseline; a clean delivery remains.
    expect(new Set(ids)).toEqual(new Set(['delivered']));
  });

  it('skips an order with no explicit fulfilment mode instead of guessing', () => {
    const events = [event('x', 'PICKED_UP', 'DELIVERED', 1)];
    expect(deriveStageSamples(events, () => null)).toEqual([]);
  });

  it('does not emit a negative duration for out-of-order timestamps', () => {
    const events = [
      event('bad', 'PICKED_UP', 'DELIVERED', 5),
      event('bad', 'ASSIGNED', 'PICKED_UP', 9),
    ];
    expect(deriveStageSamples(events, () => 'grocery')).toEqual([]);
  });
});

describe('summariseMinutes', () => {
  it('uses nearest-rank percentiles and returns null for no samples', () => {
    expect(summariseMinutes([])).toBeNull();
    expect(summariseMinutes([10])).toEqual({ count: 1, p50: 10, p90: 10, p95: 10, mean: 10 });
    const summary = summariseMinutes([40, 10, 30, 20])!;
    expect(summary).toMatchObject({ count: 4, p50: 20, p90: 40, p95: 40, mean: 25 });
  });
});

describe('summariseEtaSnapshots', () => {
  const snapshots: EtaSnapshot[] = [
    {
      orderId: 'g1', mode: 'grocery', basis: 'road',
      predictedAt: at(1), predictedArrival: at(10), actualArrival: at(0),
      windowMinutes: 5, gpsAgeSec: 60,
    },
    {
      orderId: 'g2', mode: 'grocery', basis: 'road',
      predictedAt: at(1), predictedArrival: at(5), actualArrival: at(0),
      windowMinutes: 5, gpsAgeSec: 900,
    },
    {
      orderId: 'g3', mode: 'grocery', basis: 'straight-line',
      predictedAt: at(1), predictedArrival: at(-10), actualArrival: at(0),
    },
    {
      orderId: 'f1', mode: 'food', basis: 'sla',
      predictedAt: at(1), predictedArrival: at(10), actualArrival: at(0),
      windowMinutes: 10, gpsAgeSec: 700,
    },
    {
      orderId: 'open', mode: 'food', basis: 'sla',
      predictedAt: at(1), predictedArrival: at(5), actualArrival: null,
    },
  ];

  it('summarises each mode and ETA basis separately', () => {
    const report = summariseEtaSnapshots(snapshots);
    expect(report.cohorts).toHaveLength(3);
    const road = report.cohorts.find((c) => c.mode === 'grocery' && c.basis === 'road')!;
    expect(road.accuracy).toEqual({
      count: 2,
      signedMeanMinutes: 7.5,
      maeMinutes: 7.5,
      p90AbsMinutes: 10,
      windowCoverage: 0.5,
      staleFixShare: 0.5,
    });
    const straight = report.cohorts.find((c) => c.basis === 'straight-line')!;
    expect(straight.accuracy.signedMeanMinutes).toBe(-10);
    expect(straight.accuracy.windowCoverage).toBeNull();
    expect(report.cohorts.find((c) => c.basis === 'sla')!.accuracy.count).toBe(1);
  });

  it('keeps open orders out of accuracy and exposes the basis mix', () => {
    const report = summariseEtaSnapshots(snapshots);
    expect(report.cohorts.find((c) => c.basis === 'sla')!.accuracy.count).toBe(1);
    expect(report.basisShare.grocery).toEqual({ road: 2 / 3, 'straight-line': 1 / 3 });
    expect(report.basisShare.food).toEqual({ sla: 1 });
  });
});
