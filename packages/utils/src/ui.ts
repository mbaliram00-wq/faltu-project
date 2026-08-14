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

/** S2.13 — Crash detection for the shared safety overlay: a fall is a hard
 * g-force spike while the device is (near-)stationary. The consumer feeds
 * accelerometer samples; `crashCountdown` drives the 15s auto-call timer. */
export interface AccelSample {
  gForce: number;
  moving: boolean;
}

export const FALL_G_THRESHOLD = 2.5;
export const CRASH_COUNTDOWN_SECONDS = 15;

export function isFall(sample: AccelSample): boolean {
  return sample.gForce >= FALL_G_THRESHOLD && !sample.moving;
}

export interface CrashCountdown {
  secondsRemaining: number;
  autoCall: boolean;
}

export function crashCountdown(now: Date | string, fallAt: Date | string): CrashCountdown {
  const elapsed = Math.max(
    0,
    Math.floor((new Date(now).getTime() - new Date(fallAt).getTime()) / 1000),
  );
  const secondsRemaining = Math.max(0, CRASH_COUNTDOWN_SECONDS - elapsed);
  return { secondsRemaining, autoCall: secondsRemaining <= 0 };
}

/** S2.20 — Settlement timeline steps shared by partner and supplier apps. */
export interface TimelineStep {
  label: string;
  done: boolean;
  current: boolean;
}

export const SETTLEMENT_STATUSES = ['pending', 'processing', 'settled'] as const;

export function settlementTimeline(status: string): TimelineStep[] {
  const idx = SETTLEMENT_STATUSES.indexOf(status as (typeof SETTLEMENT_STATUSES)[number]);
  if (idx < 0) return [{ label: status, done: false, current: true }];
  return SETTLEMENT_STATUSES.map((label, i) => ({
    label,
    done: i < idx || (idx === SETTLEMENT_STATUSES.length - 1 && i === idx),
    current: i === idx && idx !== SETTLEMENT_STATUSES.length - 1,
  }));
}
