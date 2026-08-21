/**
 * Surge peak windows shared by city config (authoring) and dispatch
 * (consumption) so the contract can't drift between sibling modules
 * (ADR-013: modules never import each other directly).
 */

/** One surge peak window; `endHour` exclusive, `endHour <= startHour` wraps midnight. */
export interface PeakBand {
  startHour: number;
  endHour: number;
  /** Surge multiplier during the window (1.0–3.0; dispatch caps at 3.0). */
  multiplier: number;
}
