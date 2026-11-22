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

export function trackingTimeline(
  currentStatus: string,
  etaLabel: string,
  translate?: (key: string) => string,
): TrackingTimeline {
  const localized = (key: string, fallback: string) => {
    if (!translate) return fallback;
    const value = translate(key);
    return value === key ? fallback : value;
  };
  const stepLabel = (id: TrackingStepId) =>
    id === 'OUT_FOR_DELIVERY'
      ? localized('tracking.outForDelivery', LABELS[id])
      : localized(`status.${id}`, LABELS[id]);
  const mapped = STATUS_MAP[currentStatus] ?? (currentStatus as TrackingStepId);
  const idx = ORDER.indexOf(mapped);
  if (idx === -1) {
    return {
      steps: ORDER.map((id) => ({ id, label: stepLabel(id), done: false, current: false })),
      currentIndex: -1,
      statusText: localized('tracking.awaitingConfirmation', 'Awaiting confirmation'),
    };
  }
  const steps = ORDER.map((id, i) => ({
    id,
    label: stepLabel(id),
    done: i < idx,
    current: i === idx,
  }));
  if (mapped === 'DELIVERED') return { steps, currentIndex: idx, statusText: localized('status.DELIVERED', 'Delivered') };
  return { steps, currentIndex: idx, statusText: `${steps[idx].label} — ${localized('tracking.eta', 'ETA')} ${etaLabel}` };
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
