/**
 * Infrastructure module for bounded TTL event windows (fraud VelocityCounter
 * windows, DPoP-adjacent histories) over a plain string KV. Fail-open by
 * design — corrupt/missing payloads degrade to an empty window, never throw;
 * Redis hiccups must not break checkout/fraud paths.
 */
/** Parse-or-[]: corrupt JSON, non-arrays and non-envelope entries all drop out. */
function parseEnvelopes(raw) {
    if (!raw)
        return [];
    try {
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed))
            return [];
        return parsed.filter((e) => typeof e === 'object' && e !== null && 'item' in e);
    }
    catch {
        return []; // corrupt payload — fail open
    }
}
/** Append item to the capped window at key, refreshing its TTL. */
export async function pushWindowItem(kv, key, item, opts) {
    const envelopes = parseEnvelopes(await kv.get(key));
    envelopes.push({ at: new Date().toISOString(), item });
    await kv.set(key, JSON.stringify(envelopes.slice(-opts.cap)), opts.ttlSec);
}
/** All items in the window, oldest first. */
export async function windowItems(kv, key) {
    return parseEnvelopes(await kv.get(key)).map((e) => e.item);
}
/** Items pushed at or after cutoffMs (epoch ms), oldest first. */
export async function windowItemsSince(kv, key, cutoffMs) {
    return parseEnvelopes(await kv.get(key))
        .filter((e) => Date.parse(e.at) >= cutoffMs)
        .map((e) => e.item);
}
//# sourceMappingURL=window-kv.js.map