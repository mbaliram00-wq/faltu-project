/** Display formatting for the merchant console. Pure; no RN dependency. */

/** Paisa → ₹ with Indian grouping. Money is integer paisa everywhere (ADR-005). */
export function paisa(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(Math.round(n));
  const rupees = abs / 100;
  const formatted = rupees.toLocaleString('en-IN', {
    minimumFractionDigits: abs % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${sign}₹${formatted}`;
}

/** Compact id for dense rows; the full value stays available to the caller. */
export function shortId(id: string | null | undefined, len = 8): string {
  const s = String(id ?? '');
  return s.length > len ? `${s.slice(0, len)}…` : s;
}

/** Merchant-facing order reference — short, stable, and readable aloud. */
export function orderRef(id: string | null | undefined): string {
  return `#${String(id ?? '').slice(0, 6).toUpperCase()}`;
}

/** `12s` / `4m` / `2h 10m` / `3d`. */
export function relativeAge(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return '—';
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d`;
}

/** Minutes → `1h 12m` / `48m`. */
export function durationMinutes(minutes: number | null | undefined): string {
  if (minutes == null || !Number.isFinite(minutes)) return '—';
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

/** `1 order` / `3 orders`. */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * Store rating renders as `4.5` or `4.5 (12)`. The API has returned both a bare
 * number and an `{ average, count }` object, so accept either and never invent
 * a value when the store has no rating yet.
 */
export function storeRatingText(rating: unknown): string {
  if (typeof rating === 'number' && Number.isFinite(rating)) return rating.toFixed(1);
  if (rating && typeof rating === 'object') {
    const r = rating as { average?: unknown; count?: unknown };
    if (typeof r.average === 'number' && Number.isFinite(r.average)) {
      const avg = r.average.toFixed(1);
      return typeof r.count === 'number' && r.count > 0 ? `${avg} (${r.count})` : avg;
    }
  }
  return '—';
}
