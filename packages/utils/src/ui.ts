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

export interface ButtonLoadingOptions {
  /** Accessible label kept while loading (default: the button's own text). */
  label?: string;
}

/**
 * S1.14 — WButton loading variant: disables the button, keeps the label,
 * prepends a spinner. Idempotent. Restoring re-enables and removes the spinner.
 */
export function setButtonLoading(
  btn: HTMLButtonElement,
  loading: boolean,
  opts: ButtonLoadingOptions = {},
): void {
  if (loading) {
    if (btn.querySelector('.w-spinner')) return; // already loading
    btn.setAttribute('data-w-label', opts.label ?? btn.textContent ?? '');
    btn.setAttribute('aria-busy', 'true');
    btn.disabled = true;
    btn.insertAdjacentHTML('afterbegin', '<span class="w-spinner" aria-hidden="true"></span>');
  } else {
    const spinner = btn.querySelector('.w-spinner');
    if (spinner) spinner.remove();
    btn.setAttribute('aria-busy', 'false');
    btn.disabled = false;
  }
}

/**
 * S1.15 — WSkeleton pill: pill-shaped shimmer placeholder for status badges
 * (order status, rider rating). Returns HTML; caller injects where a badge
 * will render once data arrives.
 */
export function skeletonPill(label: string, widthPx = 72): string {
  return `<span class="w-skeleton w-skeleton-pill" role="status" style="width:${widthPx}px" aria-label="${label}">&nbsp;</span>`;
}

/** S1.5 — proximity hover preview: native browser tooltip, zero JS animation. */
export function withTooltip(el: HTMLElement, text: string): HTMLElement {
  el.title = text;
  return el;
}

/** S1.10 — dark mode default for ops apps: dark on first launch, then the
 * user's stored override wins. `load`/`save` abstract the storage seam. */
export type Theme = 'dark' | 'light';

export const DEFAULT_THEME: Theme = 'dark';

export function darkModeDefault(storage: { load: () => string | null }): Theme {
  return storage.load() === 'light' ? 'light' : DEFAULT_THEME;
}

export function resolveTheme(
  chosen: string,
  storage: { save?: (t: Theme) => void } = {},
): Theme {
  const theme: Theme = chosen === 'light' ? 'light' : DEFAULT_THEME;
  storage.save?.(theme);
  return theme;
}
