/** Heartbeat TTL — the rider app re-asserts availability every 15s. */
export const AVAILABILITY_TTL_SEC = 300;
const AVAIL_KEY = (riderId) => `faltu:rider:availability:${riderId}`;
/** In-process fallback for tests / single-node dev. */
const mem = new Map();
export function memAvailabilityKv() {
    return {
        async get(key) {
            return mem.get(key) ?? null;
        },
        async set(key, value) {
            mem.set(key, value);
        },
    };
}
export async function setRiderAvailability(kv, riderId, online) {
    const rec = { riderId, online, updatedAt: new Date().toISOString() };
    await kv.set(AVAIL_KEY(riderId), JSON.stringify(rec), AVAILABILITY_TTL_SEC);
    return rec;
}
export async function getRiderAvailability(kv, riderId) {
    const raw = await kv.get(AVAIL_KEY(riderId));
    if (!raw)
        return null;
    try {
        const parsed = JSON.parse(raw);
        return {
            riderId,
            online: parsed.online === true,
            updatedAt: String(parsed.updatedAt ?? ''),
        };
    }
    catch {
        return null;
    }
}
export async function isRiderAvailable(kv, riderId) {
    const rec = await getRiderAvailability(kv, riderId);
    return rec?.online === true;
}
/**
 * Split a candidate pool by explicit availability. `recorded === 0` lets the
 * caller keep its old behaviour when nobody has ever toggled.
 */
export async function filterAvailableRiders(kv, riderIds) {
    const available = [];
    let recorded = 0;
    for (const id of riderIds) {
        const rec = await getRiderAvailability(kv, id);
        if (rec)
            recorded += 1;
        if (rec?.online)
            available.push(id);
    }
    return { available, recorded };
}
//# sourceMappingURL=availability.js.map