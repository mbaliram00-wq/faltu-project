/**
 * S1.7 — dispatch offer micro-map urgency border (UX_ACTION_PLAN):
 * amber when the rider has 6+ min, red when < 3 min, neutral otherwise.
 */
export const URGENCY_WARNING = 'amber';
export const URGENCY_ERROR = 'red';
export const URGENCY_WARNING_MIN = 6;
export const URGENCY_ERROR_MIN = 3;

export type Urgency = 'amber' | 'red' | 'none';

export function urgencyBorder(minutesRemaining: number): Urgency {
  if (minutesRemaining < URGENCY_ERROR_MIN) return URGENCY_ERROR;
  if (minutesRemaining >= URGENCY_WARNING_MIN) return URGENCY_WARNING;
  return 'none';
}