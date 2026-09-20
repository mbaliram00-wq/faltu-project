/** Display formatting for the picker console. Pure; no RN dependency. */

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

/** Signed paisa, for substitution price deltas. */
export function signedPaisa(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  if (n === 0) return 'no change';
  return `${n > 0 ? '+' : '-'}${paisa(Math.abs(n))}`;
}

export function shortId(id: string | null | undefined, len = 8): string {
  const s = String(id ?? '');
  return s.length > len ? `${s.slice(0, len)}…` : s;
}

/** Short order reference the picker can read aloud. */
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

export function durationMinutes(minutes: number | null | undefined): string {
  if (minutes == null || !Number.isFinite(minutes)) return '—';
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
