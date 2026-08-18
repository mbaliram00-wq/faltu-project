/**
 * Small DOM-facing UI helpers shared by the vanilla web apps.
 * UX_ACTION_PLAN S1.13–S1.15 (packages/ui does not exist in this repo — the
 * `*-web` apps are vanilla TS, so these live here as framework-free helpers).
 */

/** S1.13 — reduced-motion preference (UI_UX_SYSTEM §Accessibility). */
export function reducedMotionQuery(): string {
  return '(prefers-reduced-motion: reduce)';
}

/** True when the user asked for reduced motion; false when unknown. */
export function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia(reducedMotionQuery()).matches;
  } catch {
    return false;
  }
}

/** S1.10 — dark mode default for ops apps: dark on first launch, then the
 * user's stored override wins. `load`/`save` abstract the storage seam. */
export type Theme = 'dark' | 'light';

export const DEFAULT_THEME: Theme = 'dark';

export function darkModeDefault(storage: { load: () => string | null }): Theme {
  return storage.load() === 'light' ? 'light' : DEFAULT_THEME;
}
/** S2.20 — Settlement timeline bar: pending → processing → settled. Mirrors
 * `@faltu/modules/payout-settlement` PayoutStatus (SUCCESS = settled). */
export type SettlementStepKey = 'pending' | 'processing' | 'settled';

export interface SettlementStep {
  key: SettlementStepKey;
  done: boolean;
  current: boolean;
}

const STATUS_TO_STEP: Record<string, SettlementStepKey> = {
  PENDING: 'pending',
  PROCESSING: 'processing',
  SUCCESS: 'settled',
};

const STEP_ORDER: SettlementStepKey[] = ['pending', 'processing', 'settled'];

/** Timeline state for a payout status; unknown statuses render all-empty. */
export function settlementTimeline(status: string): SettlementStep[] {
  const current = STATUS_TO_STEP[status.toUpperCase()];
  const currentIdx = current === undefined ? -1 : STEP_ORDER.indexOf(current);
  return STEP_ORDER.map((key, i) => ({
    key,
    done: currentIdx >= 0 && i < currentIdx,
    current: i === currentIdx,
  }));
}
