/**
 * S2.12 — Fuel / break suggestions during a shift.
 */

export interface ShiftContext {
  onlineHours: number;
  fuelLevelPct: number;
}

export interface Suggestion {
  type: 'fuel' | 'break';
  reason: string;
}

const FUEL_THRESHOLD_PCT = 20;
const BREAK_AFTER_HOURS = 6;

export function suggestionFor(ctx: ShiftContext): Suggestion | null {
  if (ctx.fuelLevelPct < FUEL_THRESHOLD_PCT) {
    return { type: 'fuel', reason: `${ctx.fuelLevelPct}% fuel left — refill soon` };
  }
  if (ctx.onlineHours >= BREAK_AFTER_HOURS) {
    return { type: 'break', reason: `Online ${ctx.onlineHours}h — take a break` };
  }
  return null;
}
