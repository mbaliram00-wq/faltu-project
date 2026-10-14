/** Stage 17 lite: buyer order ratings — Redis `faltu:order:rating:{orderId}` + memory fallback. */
/** Stage 18 lite: store aggregates — Redis `faltu:store:rating:{storeId}`. */
const KEY = (orderId) => `faltu:order:rating:${orderId}`;
const STORE_KEY = (storeId) => `faltu:store:rating:${storeId}`;
/** Keep ratings ~1 year. */
const TTL_SEC = 365 * 24 * 60 * 60;
const mem = new Map();
const storeMem = new Map();
function parse(raw) {
    if (!raw)
        return null;
    try {
        const data = JSON.parse(raw);
        if (!data || typeof data !== 'object')
            return null;
        if (!data.orderId || !data.buyerId)
            return null;
        if (typeof data.stars !== 'number')
            return null;
        return {
            orderId: String(data.orderId),
            buyerId: String(data.buyerId),
            stars: data.stars,
            comment: data.comment == null ? null : String(data.comment),
            createdAt: data.createdAt ?? new Date().toISOString(),
            updatedAt: data.updatedAt ? String(data.updatedAt) : null,
        };
    }
    catch {
        return null;
    }
}
export async function readRating(orderId, kv) {
    if (kv) {
        try {
            const fromKv = parse(await kv.get(KEY(orderId)));
            if (fromKv) {
                mem.set(orderId, fromKv);
                return fromKv;
            }
        }
        catch {
            /* fall through */
        }
    }
    return mem.get(orderId) ?? null;
}
export async function saveRating(rating, kv) {
    mem.set(rating.orderId, rating);
    if (kv) {
        try {
            await kv.set(KEY(rating.orderId), JSON.stringify(rating), TTL_SEC);
        }
        catch {
            /* memory still holds */
        }
    }
    return rating;
}
/** Stage 37: remove order rating from memory + KV. Returns prior rating if any. */
export async function deleteRating(orderId, kv) {
    const existing = await readRating(orderId, kv);
    if (!existing)
        return null;
    mem.delete(orderId);
    if (kv) {
        try {
            if (kv.del) {
                await kv.del(KEY(orderId));
            }
            else {
                // Empty payload → parse fails → treated as missing
                await kv.set(KEY(orderId), '', TTL_SEC);
            }
        }
        catch {
            /* memory already cleared */
        }
    }
    return existing;
}
function toSummary(storeId, sum, count) {
    const average = count <= 0 ? 0 : Math.round((sum / count) * 10) / 10;
    return { storeId, average, count, sum };
}
function parseStore(raw) {
    if (!raw)
        return null;
    try {
        const data = JSON.parse(raw);
        if (!data || typeof data !== 'object')
            return null;
        const sum = Number(data.sum);
        const count = Number(data.count);
        if (!Number.isFinite(sum) || !Number.isFinite(count) || count < 0)
            return null;
        return { sum, count: Math.floor(count) };
    }
    catch {
        return null;
    }
}
export async function readStoreRating(storeId, kv) {
    if (kv) {
        try {
            const fromKv = parseStore(await kv.get(STORE_KEY(storeId)));
            if (fromKv && fromKv.count > 0) {
                storeMem.set(storeId, fromKv);
                return toSummary(storeId, fromKv.sum, fromKv.count);
            }
        }
        catch {
            /* fall through */
        }
    }
    const m = storeMem.get(storeId);
    if (!m || m.count <= 0)
        return null;
    return toSummary(storeId, m.sum, m.count);
}
async function loadStoreAgg(storeId, kv) {
    let sum = 0;
    let count = 0;
    if (kv) {
        try {
            const cur = parseStore(await kv.get(STORE_KEY(storeId)));
            if (cur) {
                sum = cur.sum;
                count = cur.count;
            }
        }
        catch {
            const m = storeMem.get(storeId);
            if (m) {
                sum = m.sum;
                count = m.count;
            }
        }
    }
    else {
        const m = storeMem.get(storeId);
        if (m) {
            sum = m.sum;
            count = m.count;
        }
    }
    return { sum, count };
}
async function persistStoreAgg(storeId, sum, count, kv) {
    if (count <= 0) {
        storeMem.delete(storeId);
        if (kv) {
            try {
                if (kv.del)
                    await kv.del(STORE_KEY(storeId));
                else
                    await kv.set(STORE_KEY(storeId), JSON.stringify({ sum: 0, count: 0 }), TTL_SEC);
            }
            catch {
                /* ok */
            }
        }
        return toSummary(storeId, 0, 0);
    }
    storeMem.set(storeId, { sum, count });
    if (kv) {
        try {
            await kv.set(STORE_KEY(storeId), JSON.stringify({ sum, count }), TTL_SEC);
        }
        catch {
            /* memory still holds */
        }
    }
    return toSummary(storeId, sum, count);
}
/**
 * Stage 18: fold one new order rating into the store running average.
 */
export async function applyStoreRating(storeId, stars, kv) {
    const cur = await loadStoreAgg(storeId, kv);
    return persistStoreAgg(storeId, cur.sum + stars, cur.count + 1, kv);
}
/**
 * Stage 37: reverse one rating from the store aggregate (best-effort).
 */
export async function reverseStoreRating(storeId, stars, kv) {
    const cur = await loadStoreAgg(storeId, kv);
    if (cur.count <= 0)
        return null;
    const sum = Math.max(0, cur.sum - stars);
    const count = Math.max(0, cur.count - 1);
    return persistStoreAgg(storeId, sum, count, kv);
}
/** Statuses where the buyer may rate (post-delivery). */
export function isRateableStatus(status) {
    return (status === 'DELIVERED' ||
        status === 'RETURN_REQUESTED' ||
        status === 'RETURNED' ||
        status === 'SETTLEMENT_PENDING' ||
        status === 'SETTLED');
}
/** Test helper. */
export function clearMemoryRatings() {
    mem.clear();
    storeMem.clear();
}
//# sourceMappingURL=rating.js.map