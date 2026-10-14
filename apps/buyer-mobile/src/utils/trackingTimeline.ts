export type TrackingStepId =
  | 'STORE_ACCEPTED' | 'PICKING' | 'PACKED' | 'OUT_FOR_DELIVERY' | 'DELIVERED';

export interface TrackingStep {
  id: TrackingStepId;
  label: string;
  done: boolean;
  current: boolean;
}

const ORDER: TrackingStepId[] = [
  'STORE_ACCEPTED', 'PICKING', 'PACKED', 'OUT_FOR_DELIVERY', 'DELIVERED',
];
const LABELS: Record<TrackingStepId, string> = {
  STORE_ACCEPTED: 'Store accepted',
  PICKING: 'Picker shopping',
  PACKED: 'Packed',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
};
const STATUS_MAP: Record<string, TrackingStepId> = {
  IN_TRANSIT: 'OUT_FOR_DELIVERY',
  ASSIGNED: 'OUT_FOR_DELIVERY',
  PICKED_UP: 'OUT_FOR_DELIVERY',
};

export interface TrackingTimeline {
  steps: TrackingStep[];
  currentIndex: number;
  statusText: string;
}

export function trackingTimeline(currentStatus: string, etaLabel: string): TrackingTimeline {
  const mapped = STATUS_MAP[currentStatus] ?? (currentStatus as TrackingStepId);
  const idx = ORDER.indexOf(mapped);
  if (idx === -1) {
    return {
      steps: ORDER.map((id) => ({ id, label: LABELS[id], done: false, current: false })),
      currentIndex: -1,
      statusText: 'Awaiting confirmation',
    };
  }
  const steps = ORDER.map((id, i) => ({
    id,
    label: LABELS[id],
    done: i < idx,
    current: i === idx,
  }));
  if (mapped === 'DELIVERED') return { steps, currentIndex: idx, statusText: 'Delivered' };
  return { steps, currentIndex: idx, statusText: `${LABELS[mapped]} — ETA ${etaLabel}` };
}

/** First event timestamp per timeline step (normalizes ASSIGNED/IN_TRANSIT/... → step ids). */
export function stepTimesFromEvents(
  events: { toStatus: string; createdAt: string }[] | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of events ?? []) {
    const mapped = STATUS_MAP[e.toStatus] ?? e.toStatus;
    if ((ORDER as readonly string[]).includes(mapped) && !out[mapped]) out[mapped] = e.createdAt;
  }
  return out;
}
