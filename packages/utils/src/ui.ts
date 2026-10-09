/**
 * Small DOM-facing UI helpers shared by the vanilla web apps.
 */

export function reducedMotionQuery(): string {
  return '(prefers-reduced-motion: reduce)';
}

export function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia(reducedMotionQuery()).matches;
  } catch {
    return false;
  }
}

export type Theme = 'dark' | 'light';

export const DEFAULT_THEME: Theme = 'dark';

export function darkModeDefault(storage: { load: () => string | null }): Theme {
  return storage.load() === 'light' ? 'light' : DEFAULT_THEME;
}

/** Indian digit grouping: 1505500 → "15,05,500" (last 3, then pairs). */
function groupIN(n: number): string {
  const s = String(Math.abs(n));
  if (s.length <= 3) return s;
  return `${s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${s.slice(-3)}`;
}

/**
 * Format integer paisa as ₹1,234.56 (omits .00 for whole rupees, Indian grouping).
 * ADR-005: money is always integer paisa internally.
 */
export function paisa(p: number): string {
  const neg = p < 0 ? '-' : '';
  const abs = Math.abs(p);
  const rupee = Math.floor(abs / 100);
  const paise = abs % 100;
  return `${neg}₹${groupIN(rupee)}${paise ? `.${String(paise).padStart(2, '0')}` : ''}`;
}

/**
 * Format integer paisa as ₹1,234 (no decimals, for compact display).
 */
export function paisaShort(p: number): string {
  return `₹${groupIN(Math.round(p / 100))}`;
}

/** Truncate a UUID/id to 8 chars for compact display. */
export function short(id: string): string {
  return id.slice(0, 8);
}

/** Format milliseconds remaining as human-readable duration. */
export function fmtWindow(ms: number): string {
  if (ms <= 0) return 'expired';
  const mins = Math.floor(ms / 60000);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
}

/** Escape HTML entities to prevent XSS when inserting text via innerHTML. */
export function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

// ponytail: single WeakMap for all web apps — replaces per-file __boundHandlers + on()
const _bound = new WeakMap<EventTarget, Map<string, () => void>>();
export function bindEvent(el: EventTarget | null, type: string, fn: () => void) {
  if (!el) return;
  const m = _bound.get(el) ?? new Map();
  const prev = m.get(type);
  if (prev) el.removeEventListener(type, prev);
  el.addEventListener(type, fn);
  m.set(type, fn);
  _bound.set(el, m);
}
