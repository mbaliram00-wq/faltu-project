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

/** S1.14 — Button loading variant: spinner state disables touch and marks
 * the button busy (vanilla analog of `WButton loading`). `is-loading` is the
 * hook for the spinner CSS. */
export interface ButtonLoadingState {
  disabled: boolean;
  ariaBusy: boolean;
  className: string;
}

export function buttonLoadingState(loading: boolean, disabled: boolean): ButtonLoadingState {
  return { disabled: loading || disabled, ariaBusy: loading, className: loading ? 'is-loading' : '' };
}

/** S1.15 — Skeleton pill for status badges; static (no shimmer) when the
 * user prefers reduced motion. */
export function skeletonPill(animationsReduced: boolean): string {
  return animationsReduced ? 'skeleton-pill skeleton-pill--static' : 'skeleton-pill';
}

/** S1.5 — Proximity hover: tooltip preview position. Renders above the
 * anchor and centered; flips below when there is no room, clamps to the
 * viewport edges. Anchor rect from getBoundingClientRect. */
export interface TooltipPosition { top: number; left: number }

export function tooltipPosition(
  anchor: { left: number; top: number; width: number; height: number },
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  offset = 8,
): TooltipPosition {
  const left = Math.min(Math.max(anchor.left + anchor.width / 2 - size.width / 2, 0), Math.max(0, viewport.width - size.width));
  let top = anchor.top - size.height - offset;
  if (top < 0) top = anchor.top + anchor.height + offset;
  top = Math.min(Math.max(top, 0), Math.max(0, viewport.height - size.height));
  return { top, left };
}
