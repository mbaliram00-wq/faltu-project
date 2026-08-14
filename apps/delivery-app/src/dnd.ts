/**
 * S1.8 — DND while delivering: when the rider is moving fast on route,
 * auto-reply to incoming dispatch offers so the rider is not disturbed.
 */
export const DND_SPEED_KMH = 5;

export function dndReply(input: { speedKmh: number; etaMin: number | null }): string | null {
  if (input.speedKmh <= DND_SPEED_KMH) return null;
  return input.etaMin != null ? `Rider delivering — ETA ${input.etaMin} min.` : 'Rider delivering — ETA on route.';
}