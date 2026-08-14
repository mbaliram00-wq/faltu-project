/**
 * S1.9 — "Arriving Soon" static text: under 100 m the countdown is replaced
 * by a static label so GPS jitter cannot flicker the ETA.
 */
export const ARRIVING_SOON_METERS = 100;

export function arrivingSoonLabel(distanceMeters: number): string | null {
  return distanceMeters < ARRIVING_SOON_METERS ? 'Arriving Soon' : null;
}