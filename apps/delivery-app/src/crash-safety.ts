/**
 * S2.13 — Crash detection + auto-emergency: accelerometer fall detection
 * with an "Are you OK?" countdown before escalating to emergency services.
 * UX_ACTION_PLAN: fall detection → 15s countdown → auto-dial + share GPS.
 */

export const CRASH_COUNTDOWN_S = 15;

/** Fall threshold in g-force; falls typically spike 3–6g (1g = 9.80665 m/s²). */
export const FALL_G_FORCE = 3.5;

/** Fall threshold in m/s² (falls typically spike 3–6g; 1g = 9.80665 m/s²). */
const FALL_MAGNITUDE = FALL_G_FORCE * 9.80665;

/**
 * True when the accelerometer magnitude (m/s²) reaches the fall threshold.
 * Callers sample device motion; a sustained spike past the 15s window is
 * what escalates (see crashCountdown).
 */
export function isFall(x: number, y: number, z: number): boolean {
  const magnitude = Math.sqrt(x * x + y * y + z * z);
  return magnitude >= FALL_MAGNITUDE;
}

export interface CrashState {
  secondsLeft: number;
  acknowledged: boolean;
  escalated: boolean;
}

/**
 * Countdown state after a fall: an acknowledgement inside the 15s window
 * cancels the countdown; without one the window elapses into escalation.
 * A late acknowledgement (after escalation fired) does not undo it.
 */
export function crashCountdown(now: number, fallAt: number, acknowledgedAt?: number): CrashState {
  const ackOffset = acknowledgedAt === undefined ? undefined : acknowledgedAt - fallAt;
  const ackWithinWindow = ackOffset !== undefined && ackOffset >= 0 && ackOffset < CRASH_COUNTDOWN_S * 1000;
  if (ackWithinWindow) {
    return { secondsLeft: 0, acknowledged: true, escalated: false };
  }
  const elapsedS = Math.floor((now - fallAt) / 1000);
  const secondsLeft = Math.max(0, Math.min(CRASH_COUNTDOWN_S, CRASH_COUNTDOWN_S - elapsedS));
  return { secondsLeft, acknowledged: false, escalated: secondsLeft === 0 };
}