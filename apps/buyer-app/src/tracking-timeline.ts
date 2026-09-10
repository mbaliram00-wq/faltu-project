/**
 * Order tracking timeline — expand eta-range.ts with a per-step view-model.
 * Mirrors the SCREAMING_SNAKE order states from order/state-machine.ts; the
 * consumer renders steps in order, marks the current step, and surfaces
 * `etaRangeLabel(eta)` next to the active step.
 */

export type TrackingStepId =
  | 'STORE_ACCEPTED'
  | 'PICKING'
  | 'PACKED'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED';

export interface TrackingStep {
  id: TrackingStepId;
  label: string;
  done: boolean;
  current: boolean;
}

export interface TrackingTimeline {
  steps: TrackingStep[];
  /** Index of the current step; -1 if before STORE_ACCEPTED, 4 if delivered. */
  currentIndex: number;
  /** Status for the live region. */
  statusText: string;
}

const ORDER: TrackingStepId[] = [
  'STORE_ACCEPTED',
  'PICKING',
  'PACKED',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

const LABELS: Record<TrackingStepId, string> = {
  STORE_ACCEPTED: 'Store accepted',
  PICKING: 'Picker is shopping',
  PACKED: 'Packed',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
};

export function trackingTimeline(
  currentStatus: string,
  etaLabel: string,
): TrackingTimeline {
  const idx = ORDER.indexOf(currentStatus as TrackingStepId);
  if (idx === -1) {
    return {
      steps: ORDER.map((id) => ({ id, label: LABELS[id], done: false, current: false })),
      currentIndex: -1,
      statusText: 'Awaiting store confirmation',
    };
  }
  const steps = ORDER.map((id, i) => ({
    id,
    label: LABELS[id],
    done: i < idx,
    current: i === idx,
  }));
  if (currentStatus === 'DELIVERED') {
    return { steps, currentIndex: idx, statusText: 'Delivered' };
  }
  return { steps, currentIndex: idx, statusText: `${LABELS[currentStatus as TrackingStepId]} — ETA ${etaLabel}` };
}
