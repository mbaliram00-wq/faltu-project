/**
 * City-timezone wall-clock helpers (MULTI_CITY_CONFIG.md). Promoted from
 * packages/modules/config so any module can resolve local time without
 * importing a sibling domain package (ADR-013).
 */
/** Local HH:MM in city timezone (24h). */
export function localTimeHm(now, timeZone) {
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
export function hmToMinutes(hm) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(hm.trim());
    if (!m)
        return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h < 0 || h > 23 || min < 0 || min > 59)
        return null;
    return h * 60 + min;
}
/** Minutes since midnight in city timezone. */
export function localMinutes(now, timeZone) {
    return hmToMinutes(localTimeHm(now, timeZone)) ?? 0;
}
/** Hour 0–23 in city timezone. */
export function localHours(now, timeZone) {
    return Math.floor(localMinutes(now, timeZone) / 60);
}
/**
 * Compact relative timestamp for ops surfaces: `just now`, `3m ago`,
 * `2h ago`, `4d ago`. Takes server ISO strings; invalid → ''. Display only.
 */
export function relativeTime(iso, now = Date.now()) {
    if (!iso)
        return '';
    const t = new Date(iso).getTime();
    if (!Number.isFinite(t))
        return '';
    const sec = Math.max(0, Math.floor((now - t) / 1000));
    if (sec < 45)
        return 'just now';
    const min = Math.floor(sec / 60);
    if (min < 60)
        return `${Math.max(1, min)}m ago`;
    const hr = Math.floor(min / 60);
    if (hr < 24)
        return `${hr}h ago`;
    const day = Math.floor(hr / 24);
    return `${day}d ago`;
}
//# sourceMappingURL=time.js.map