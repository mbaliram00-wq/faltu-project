/**
 * Compact delivery timeline. Visual state is derived from the real backend
 * status — the UI never fabricates a transition.
 */
import { deliveryPhase, type DeliveryPosition } from './delivery-phase.js';

export const DELIVERY_STEP_IDS = [
  'ASSIGNED',
  'GOING_TO_PICKUP',
  'ARRIVED_PICKUP',
  'PICKED_UP',
  'IN_TRANSIT',
  'ARRIVED_CUSTOMER',
  'DELIVERED',
] as const;

export type DeliveryStepId = (typeof DELIVERY_STEP_IDS)[number];
export type StepState = 'done' | 'current' | 'upcoming';

export interface TimelineStep {
  id: DeliveryStepId;
  label: string;
  state: StepState;
}

const LABELS: Record<DeliveryStepId, string> = {
  ASSIGNED: 'Assigned',
  GOING_TO_PICKUP: 'Going to pickup',
  ARRIVED_PICKUP: 'Arrived at pickup',
  PICKED_UP: 'Picked up',
  IN_TRANSIT: 'In transit',
  ARRIVED_CUSTOMER: 'Arrived at customer',
  DELIVERED: 'Delivered',
};

/** Index of the step the rider is currently on, or -1 when not en route. */
export function activeStepIndex(p: DeliveryPosition): number {
  if (p.status === 'ASSIGNED') return p.atPickup ? 2 : 1;
  if (p.status === 'PICKED_UP') return 3;
  if (p.status === 'IN_TRANSIT' || p.status === 'RE_ATTEMPT') {
    return p.atCustomer ? 5 : 4;
  }
  return -1;
}

export function timelineSteps(p: DeliveryPosition): TimelineStep[] {
  const phase = deliveryPhase(p);
  const active = phase !== 'COMPLETE' && phase !== 'EXCEPTION';
  const idx = active ? activeStepIndex(p) : -1;
  const delivered = p.status === 'DELIVERED';

  return DELIVERY_STEP_IDS.map((id, i) => {
    let state: StepState = 'upcoming';
    if (delivered) state = 'done';
    else if (idx >= 0 && i < idx) state = 'done';
    else if (idx >= 0 && i === idx) state = 'current';
    else if (idx < 0 && i === 0) state = 'done';
    return { id, label: LABELS[id], state };
  });
}
