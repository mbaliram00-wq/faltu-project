/**
 * Live ETA countdown — display-only.
 *
 * The server's `etaMinutes` is a status+SLA heuristic that does not decay with
 * time: it is recomputed on every poll but stays constant while the status
 * holds. So the countdown anchors once per (status, eta) pair and ticks
 * locally; a status or estimate change re-anchors, but polls with the same
 * numbers must not snap the clock back up. It never invents state — it only
 * counts down the server's own number.
 */

export interface CountdownAnchor {
  /** `${status}:${etaMinutes}` — re-anchor when either changes. */
  key: string;
  targetMs: number;
}

/** Keep the anchor while the key holds; re-anchor on a status or estimate change. */
export function anchorCountdown(
  prev: CountdownAnchor | null,
  key: string,
  etaMinutes: number,
  nowMs: number,
): CountdownAnchor {
  if (prev && prev.key === key) return prev;
  return { key, targetMs: nowMs + etaMinutes * 60_000 };
}

/** Seconds left to the anchor. Ceil so the clock hits 0 only once truly passed. */
export function remainingSeconds(targetMs: number, nowMs: number): number {
  return Math.max(0, Math.ceil((targetMs - nowMs) / 1000));
}

/** `m:ss` for a countdown (9:47, 0:05). Hours roll into minutes. */
export function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
