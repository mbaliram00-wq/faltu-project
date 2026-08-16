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