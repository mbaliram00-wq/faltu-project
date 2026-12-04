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

export interface StaffCreateDraft {
  name: string;
  phone?: string;
  role?: string;
}

/** Partner/manager roster creation stays at the backend's default kitchen role. */
export function staffCreateInput(
  actorRole: string,
  draft: StaffCreateDraft,
): { name: string; phone?: string; role?: string } {
  const name = draft.name.trim();
  const phone = draft.phone?.trim();
  const role = draft.role?.trim();
  return {
    name,
    ...(phone ? { phone } : {}),
    ...(actorRole === 'admin' && role ? { role } : {}),
  };
}

/** Only administrators can reactivate paused store staff. */
export function canReactivateStaff(actorRole: string): boolean {
  return actorRole === 'admin';
}

/** Keep non-critical report reads sequential and stop dispatch after scope retirement. */
export async function runScopedReportReads(
  isCurrent: () => boolean,
  reads: readonly (() => Promise<void>)[],
): Promise<void> {
  for (const read of reads) {
    if (!isCurrent()) return;
    await read();
  }
}
