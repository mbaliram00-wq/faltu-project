/**
 * Owner's Hub tab helpers — mirrors apps/restaurant-web/src/labels.ts so web and
 * mobile agree (same pattern as labels.ts port). Pure, no RN imports.
 */

export type HubTab = 'overview' | 'sales' | 'funnel' | 'dishes';

export const HUB_TABS: { id: HubTab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'sales', label: 'Sales' },
  { id: 'funnel', label: 'Funnel' },
  { id: 'dishes', label: 'Dishes' },
];

/** Returning-buyer share of unique buyers, 0–100. */
export function funnelPct(unique: number, returning: number): number {
  if (!Number.isFinite(unique) || unique <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((returning / unique) * 100)));
}

/** Scale factor so the largest bar maps to 1 (avoids div-by-zero). */
export function barScaleMax(values: readonly number[]): number {
  if (!values.length) return 1;
  return Math.max(...values, 1);
}
