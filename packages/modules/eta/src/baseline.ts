/**
 * ETA / fulfilment measurement primitives (issue #173).
 *
 * Pure derivation only: callers supply OrderEvent history and ETA snapshots.
 * This module never reads production data, never mutates orders, and does not
 * turn a deterministic SLA into a learned promise. Percentiles use the
 * nearest-rank definition and always carry their sample count.
 */

export type FulfilmentMode = 'grocery' | 'food';

/** How a customer ETA was produced. Never mix these cohorts. */
export type EtaBasis = 'road' | 'straight-line' | 'sla';

export interface LifecycleEvent {
  orderId: string;
  fromStatus: string;
  toStatus: string;
  createdAt: Date;
}

export type StageName =
  | 'PAYMENT_CONFIRMED->STORE_ACCEPTED'
  | 'STORE_ACCEPTED->PACKED'
  | 'PACKED->ASSIGNED'
  | 'ASSIGNED->PICKED_UP'
  | 'PICKED_UP->DELIVERED'
  | 'PAYMENT_CONFIRMED->DELIVERED';

const STAGES: readonly { name: StageName; from: string; to: string }[] = [
  { name: 'PAYMENT_CONFIRMED->STORE_ACCEPTED', from: 'PAYMENT_CONFIRMED', to: 'STORE_ACCEPTED' },
  { name: 'STORE_ACCEPTED->PACKED', from: 'STORE_ACCEPTED', to: 'PACKED' },
  { name: 'PACKED->ASSIGNED', from: 'PACKED', to: 'ASSIGNED' },
  { name: 'ASSIGNED->PICKED_UP', from: 'ASSIGNED', to: 'PICKED_UP' },
  { name: 'PICKED_UP->DELIVERED', from: 'PICKED_UP', to: 'DELIVERED' },
  { name: 'PAYMENT_CONFIRMED->DELIVERED', from: 'PAYMENT_CONFIRMED', to: 'DELIVERED' },
];

export interface StageSample {
  orderId: string;
  mode: FulfilmentMode;
  stage: StageName;
  minutes: number;
}

export interface DurationSummary {
  count: number;
  /** Nearest-rank percentiles, minutes. */
  p50: number;
  p90: number;
  p95: number;
  mean: number;
}

/**
 * Orders that did not complete their first delivery attempt. Return-request
 * events after DELIVERED do not disqualify an order; a re-attempt does, so
 * retried attempts cannot inflate first-attempt metrics.
 */
const DEFAULT_EXCLUDED_STATUSES = ['CANCELLED', 'FAILED_DELIVERY', 'RE_ATTEMPT', 'RETURNED'] as const;

export interface DeriveStageOptions {
  excludedStatuses?: readonly string[];
}

/**
 * Derive per-stage durations from append-only OrderEvent rows.
 *
 * Duplicate transitions use the FIRST occurrence, so retries or replay do not
 * move a recorded timestamp later. An order with no mode mapping is skipped;
 * never guess grocery versus restaurant from status names.
 */
export function deriveStageSamples(
  events: readonly LifecycleEvent[],
  modeOf: (orderId: string) => FulfilmentMode | null,
  opts: DeriveStageOptions = {},
): StageSample[] {
  const excluded = new Set(opts.excludedStatuses ?? DEFAULT_EXCLUDED_STATUSES);
  const byOrder = new Map<string, LifecycleEvent[]>();
  for (const event of events) {
    const list = byOrder.get(event.orderId);
    if (list) list.push(event);
    else byOrder.set(event.orderId, [event]);
  }

  const samples: StageSample[] = [];
  for (const [orderId, rows] of byOrder) {
    const mode = modeOf(orderId);
    if (!mode) continue;
    if (rows.some((row) => excluded.has(row.toStatus))) continue;

    const ordered = rows
      .map((row, index) => ({ row, index }))
      .sort((a, b) =>
        a.row.createdAt.getTime() - b.row.createdAt.getTime() || a.index - b.index,
      )
      .map((entry) => entry.row);

    const firstSeen = new Map<string, number>();
    for (const row of ordered) {
      const at = row.createdAt.getTime();
      if (!firstSeen.has(row.fromStatus)) firstSeen.set(row.fromStatus, at);
      if (!firstSeen.has(row.toStatus)) firstSeen.set(row.toStatus, at);
    }
    for (const stage of STAGES) {
      const start = firstSeen.get(stage.from);
      const end = firstSeen.get(stage.to);
      // A non-positive stage is event drift, not a zero-minute operation.
      if (start === undefined || end === undefined || end <= start) continue;
      samples.push({ orderId, mode, stage: stage.name, minutes: (end - start) / 60_000 });
    }
  }
  return samples;
}

/** Nearest-rank percentile; returns null for an empty sample. */
export function summariseMinutes(values: readonly number[]): DurationSummary | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const at = (p: number) => sorted[Math.ceil((p / 100) * sorted.length) - 1]!;
  return {
    count: sorted.length,
    p50: at(50),
    p90: at(90),
    p95: at(95),
    mean: sorted.reduce((sum, value) => sum + value, 0) / sorted.length,
  };
}

export interface EtaSnapshot {
  orderId: string;
  mode: FulfilmentMode;
  basis: EtaBasis;
  /** When the buyer was shown this prediction. */
  predictedAt: Date;
  /** The arrival instant the buyer was promised. */
  predictedArrival: Date;
  /** Null while the order is still open; excluded from accuracy summaries. */
  actualArrival: Date | null;
  /** Displayed window half-width in minutes, when one was shown. */
  windowMinutes?: number;
  /** Age of the rider fix used, seconds. Absent for SLA estimates. */
  gpsAgeSec?: number;
}

export interface EtaAccuracySummary {
  count: number;
  /** Positive = predicted later than actual; negative = promised early. */
  signedMeanMinutes: number;
  maeMinutes: number;
  p90AbsMinutes: number;
  /** Share arriving inside the displayed window; null if any sample lacks one. */
  windowCoverage: number | null;
  /** Share of samples using a rider fix older than 10 minutes; null if unknown. */
  staleFixShare: number | null;
}

export interface EtaCohort {
  mode: FulfilmentMode;
  basis: EtaBasis;
  accuracy: EtaAccuracySummary;
}

export interface EtaBaselineReport {
  cohorts: EtaCohort[];
  /** Basis mix per mode, so fallback reliance is visible beside accuracy. */
  basisShare: Record<FulfilmentMode, Partial<Record<EtaBasis, number>>>;
}

const STALE_FIX_SEC = 600;

/**
 * Summarise prediction accuracy per mode and basis. Road, straight-line and
 * SLA estimates are never combined: they answer different questions.
 */
export function summariseEtaSnapshots(snapshots: readonly EtaSnapshot[]): EtaBaselineReport {
  const modes: FulfilmentMode[] = ['grocery', 'food'];
  const bases: EtaBasis[] = ['road', 'straight-line', 'sla'];
  const cohorts: EtaCohort[] = [];

  for (const mode of modes) {
    const ofMode = snapshots.filter((sample) => sample.mode === mode);
    if (ofMode.length === 0) continue;
    const basisShare: Partial<Record<EtaBasis, number>> = {};
    for (const basis of bases) {
      const ofBasis = ofMode.filter((sample) => sample.basis === basis);
      if (ofBasis.length > 0) basisShare[basis] = ofBasis.length / ofMode.length;
    }

    for (const basis of bases) {
      const closed = ofMode.filter(
        (sample) => sample.basis === basis && sample.actualArrival !== null,
      );
      if (closed.length === 0) continue;
      const signed = closed.map(
        (sample) => (sample.predictedArrival.getTime() - sample.actualArrival!.getTime()) / 60_000,
      );
      const absolute = signed.map((minutes) => Math.abs(minutes));
      const withWindow = closed.every((sample) => sample.windowMinutes !== undefined);
      const coverage = withWindow
        ? closed.filter((sample, index) => absolute[index]! <= sample.windowMinutes!).length / closed.length
        : null;
      const withGps = closed.filter((sample) => sample.gpsAgeSec !== undefined);
      cohorts.push({
        mode,
        basis,
        accuracy: {
          count: closed.length,
          signedMeanMinutes: signed.reduce((sum, value) => sum + value, 0) / closed.length,
          maeMinutes: absolute.reduce((sum, value) => sum + value, 0) / closed.length,
          p90AbsMinutes: summariseMinutes(absolute)!.p90,
          windowCoverage: coverage,
          staleFixShare:
            withGps.length === 0
              ? null
              : withGps.filter((sample) => sample.gpsAgeSec! > STALE_FIX_SEC).length / withGps.length,
        },
      });
    }
  }

  const basisShare = Object.fromEntries(
    modes.map((mode) => {
      const ofMode = snapshots.filter((sample) => sample.mode === mode);
      const share: Partial<Record<EtaBasis, number>> = {};
      for (const basis of bases) {
        const count = ofMode.filter((sample) => sample.basis === basis).length;
        if (count > 0) share[basis] = count / ofMode.length;
      }
      return [mode, share];
    }),
  ) as Record<FulfilmentMode, Partial<Record<EtaBasis, number>>>;

  return { cohorts, basisShare };
}
