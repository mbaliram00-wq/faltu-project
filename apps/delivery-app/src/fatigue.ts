/**
 * S2.16 — Fatigue management: warn after long online hours, suggest a break.
 */

export const FATIGUE_WARN_HOURS = 10;

export interface FatigueWarning {
  warn: boolean;
  hoursOnline: number;
}

export function fatigueWarning(hoursOnline: number): FatigueWarning {
  return { warn: hoursOnline >= FATIGUE_WARN_HOURS, hoursOnline };
}
