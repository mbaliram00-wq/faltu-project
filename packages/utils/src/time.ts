/**
 * City-timezone wall-clock helpers (MULTI_CITY_CONFIG.md). Promoted from
 * packages/modules/config so any module can resolve local time without
 * importing a sibling domain package (ADR-013).
 */

/** Local HH:MM in city timezone (24h). */
export function localTimeHm(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const hour = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  // en-GB midnight can be "24" in some environments — normalize
  const h = hour === '24' ? '00' : hour.padStart(2, '0');
  return `${h}:${minute.padStart(2, '0')}`;
}

/** "HH:MM" → minutes since midnight; null when malformed. */
export function hmToMinutes(hm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

/** Minutes since midnight in city timezone. */
export function localMinutes(now: Date, timeZone: string): number {
  return hmToMinutes(localTimeHm(now, timeZone)) ?? 0;
}

/** Hour 0–23 in city timezone. */
export function localHours(now: Date, timeZone: string): number {
  return Math.floor(localMinutes(now, timeZone) / 60);
}
