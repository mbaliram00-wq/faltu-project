/**
 * S2.11 — Surge heatmap cells for the earnings view. Levels are purely
 * visual (0–3); the consumer tints map cells.
 */

export interface SurgeZone {
  zoneId: string;
  multiplier: number;
}

export interface HeatCell {
  zoneId: string;
  multiplier: number;
  level: 0 | 1 | 2 | 3;
}

export function surgeLevel(multiplier: number): 0 | 1 | 2 | 3 {
  if (multiplier >= 2) return 3;
  if (multiplier >= 1.6) return 2;
  if (multiplier >= 1.2) return 1;
  return 0;
}

export function surgeHeatCells(zones: SurgeZone[]): HeatCell[] {
  return zones.map((z) => ({ zoneId: z.zoneId, multiplier: z.multiplier, level: surgeLevel(z.multiplier) }));
}
