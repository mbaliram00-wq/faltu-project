/**
 * Kitchen Display System (KDS) rules shared by the restaurant partner console
 * (`apps/restaurant-web`) and the restaurant mobile shell.
 *
 * Pure logic — bucketing, elapsed timing, delay bands, operational sort, and
 * customer-modifier normalization. Kept out of screens so kitchen rules are
 * unit-testable and both surfaces present identical behaviour.
 *
 * Timing is anchored on server-set `Order.prepStartedAt` / `createdAt`; this
 * module never invents authoritative state. Delay bands are a *display*
 * heuristic (there is no backend target-ready field yet) and must not be read
 * as SLA truth.
 */
/** Display-only defaults pending a backend target-ready field. */
export const DEFAULT_DELAY_THRESHOLDS = { atRisk: 8, delayed: 15, critical: 25 };
/** Map an order status to its kitchen lane. */
export function bucketOf(status) {
    switch (String(status)) {
        case 'PAYMENT_CONFIRMED':
            return 'NEW';
        case 'STORE_ACCEPTED':
        case 'PICKING':
        case 'PACKING':
            return 'PREPARING';
        case 'PACKED':
            return 'READY';
        default:
            return 'OTHER';
    }
}
/** Seconds elapsed since a server ISO timestamp; null when absent/invalid. */
/**
 * Prep clock start: server `prepStartedAt`, else `updatedAt` (seed rows sit in
 * PICKING without a prepStartedAt — updatedAt is when they entered PICKING).
 */
export function prepStartFor(o) {
    return o.prepStartedAt ?? o.updatedAt ?? null;
}
export function elapsedSeconds(startIso, now) {
    if (!startIso)
        return null;
    const t = new Date(startIso).getTime();
    if (!Number.isFinite(t))
        return null;
    return Math.max(0, Math.floor((now - t) / 1000));
}
/** `m:ss` under an hour, `h:mm:ss` under a day, `Xd Yh` beyond (seed data ages). */
export function formatElapsed(seconds) {
    if (seconds == null)
        return '';
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    if (h >= 24) {
        const d = Math.floor(h / 24);
        const rem = h % 24;
        return `${d}d ${rem}h`;
    }
    if (h > 0)
        return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return `${m}:${String(s).padStart(2, '0')}`;
}
/** Display-only delay band for an elapsed duration. */
export function classifyDelay(elapsedMinutes, thresholds = DEFAULT_DELAY_THRESHOLDS) {
    if (elapsedMinutes >= thresholds.critical)
        return 'CRITICAL';
    if (elapsedMinutes >= thresholds.delayed)
        return 'DELAYED';
    if (elapsedMinutes >= thresholds.atRisk)
        return 'AT_RISK';
    return 'NORMAL';
}
/** Human label for a band — shown alongside the time so urgency never relies on colour. */
export function delayLabel(band) {
    switch (band) {
        case 'AT_RISK':
            return 'AT RISK';
        case 'DELAYED':
            return 'DELAYED';
        case 'CRITICAL':
            return 'CRITICAL';
        default:
            return '';
    }
}
const BUCKET_RANK = { NEW: 0, PREPARING: 1, READY: 2, OTHER: 3 };
/**
 * Operational order: action-needed lane first, then oldest first within a lane.
 * Deterministic display ordering only — not a competing priority engine.
 */
export function sortForKitchen(orders) {
    return orders
        .map((o, i) => ({ o, i }))
        .sort((a, b) => {
        const rank = BUCKET_RANK[bucketOf(a.o.status)] - BUCKET_RANK[bucketOf(b.o.status)];
        if (rank !== 0)
            return rank;
        const ca = String(a.o.createdAt ?? '');
        const cb = String(b.o.createdAt ?? '');
        if (ca !== cb)
            return ca < cb ? -1 : 1;
        return a.i - b.i; // stable
    })
        .map(({ o }) => o);
}
/** Normalize an unknown API value into safe customization rows. */
export function normalizeCustomizations(v) {
    if (!Array.isArray(v))
        return [];
    const out = [];
    for (const raw of v) {
        if (!raw || typeof raw !== 'object')
            continue;
        const o = raw;
        if (typeof o['name'] !== 'string' || typeof o['value'] !== 'string')
            continue;
        if (!o['name'] || !o['value'])
            continue;
        out.push({
            name: o['name'],
            value: o['value'],
            ...(typeof o['pricePaisa'] === 'number' ? { pricePaisa: o['pricePaisa'] } : {}),
        });
    }
    return out;
}
/** One readable modifier line, e.g. `Size: Large` or `Extra cheese`. */
export function formatCustomization(c) {
    // A modifier with a redundant name/value (e.g. "Extra cheese" / "yes") reads
    // better as just the value.
    if (c.name.toLowerCase() === c.value.toLowerCase())
        return c.value;
    return `${c.name}: ${c.value}`;
}
/** Total customization count across an order's items (board-row badge). */
export function customizationCount(items) {
    if (!items)
        return 0;
    let n = 0;
    for (const it of items)
        n += normalizeCustomizations(it.customizations).length;
    return n;
}
//# sourceMappingURL=kds.js.map