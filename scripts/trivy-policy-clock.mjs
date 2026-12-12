/**
 * Clock seam for the Trivy policy check.
 *
 * Production policy runs always use the real date; only these pure functions
 * take an injected date, so an inherited environment variable can never
 * extend an expired exception.
 */
export function todayISO(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

/** True when `expires` (YYYY-MM-DD) is before `today` (YYYY-MM-DD). */
export function isExpired(expires, today) {
  return today > expires;
}
