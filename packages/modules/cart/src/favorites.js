/** Stage 19 lite: buyer favorites — Redis `faltu:favorites:{userId}` + memory fallback. */
const PREFIX = 'faltu:favorites:';
const TTL_SECONDS = 90 * 24 * 60 * 60; // 90 days
export const MAX_FAVORITES = 50;
const memory = new Map();
let kv = null;
export function configureFavoritesKv(adapter) {
    kv = adapter;
}
function key(userId) {
    return `${PREFIX}${userId}`;
}
function empty(userId) {
    return {
        userId,
        items: [],
        updatedAt: new Date().toISOString(),
    };
}
function parse(userId, raw) {
    if (!raw)
        return null;
    try {
        const data = JSON.parse(raw);
        if (!data || typeof data !== 'object')
            return null;
        const items = Array.isArray(data.items)
            ? data.items
                .map((i) => ({
                productId: String(i.productId ?? ''),
                storeId: String(i.storeId ?? ''),
                addedAt: String(i.addedAt ?? new Date().toISOString()),
            }))
                .filter((i) => i.productId && i.storeId)
            : [];
        return {
            userId,
            items,
            updatedAt: data.updatedAt ?? new Date().toISOString(),
        };
    }
    catch {
        return null;
    }
}
export async function listFavorites(userId, opts = {}) {
    let list;
    if (kv) {
        try {
            const fromKv = parse(userId, await kv.get(key(userId)));
            if (fromKv) {
                memory.set(userId, fromKv);
                list = fromKv;
            }
            else {
                list = memory.get(userId) ?? empty(userId);
            }
        }
        catch {
            list = memory.get(userId) ?? empty(userId);
        }
    }
    else {
        list = memory.get(userId) ?? empty(userId);
    }
    let items = list.items;
    if (opts.storeId) {
        items = items.filter((i) => i.storeId === opts.storeId);
    }
    if (!opts.storeId && opts.storeIdPrefix) {
        const pref = opts.storeIdPrefix.trim();
        if (pref)
            items = items.filter((i) => i.storeId.startsWith(pref));
    }
    if (opts.q) {
        const q = opts.q.trim().toLowerCase();
        if (q)
            items = items.filter((i) => i.productId.toLowerCase().includes(q));
    }
    if (opts.productId) {
        items = items.filter((i) => i.productId === opts.productId);
    }
    if (opts.excludeProductId) {
        items = items.filter((i) => i.productId !== opts.excludeProductId);
    }
    if (opts.excludeStoreId) {
        items = items.filter((i) => i.storeId !== opts.excludeStoreId);
    }
    if (opts.excludeStoreIdPrefix) {
        const pref = opts.excludeStoreIdPrefix.trim();
        if (pref)
            items = items.filter((i) => !i.storeId.startsWith(pref));
    }
    if (opts.excludeStoreIdSuffix) {
        const suf = opts.excludeStoreIdSuffix.trim();
        if (suf)
            items = items.filter((i) => !i.storeId.endsWith(suf));
    }
    if (opts.excludeStoreIdContains) {
        const sub = opts.excludeStoreIdContains.trim().toLowerCase();
        if (sub)
            items = items.filter((i) => !i.storeId.toLowerCase().includes(sub));
    }
    if (opts.excludeProductIdPrefix) {
        const pref = opts.excludeProductIdPrefix.trim();
        if (pref)
            items = items.filter((i) => !i.productId.startsWith(pref));
    }
    if (opts.excludeProductIdSuffix) {
        const suf = opts.excludeProductIdSuffix.trim();
        if (suf)
            items = items.filter((i) => !i.productId.endsWith(suf));
    }
    if (opts.excludeProductIdContains) {
        const sub = opts.excludeProductIdContains.trim().toLowerCase();
        if (sub)
            items = items.filter((i) => !i.productId.toLowerCase().includes(sub));
    }
    if (opts.sort === 'productId_asc') {
        items = [...items].sort((a, b) => a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0);
    }
    else if (opts.sort === 'productId_desc') {
        items = [...items].sort((a, b) => a.productId > b.productId ? -1 : a.productId < b.productId ? 1 : 0);
    }
    else if (opts.sort === 'storeId_asc') {
        items = [...items].sort((a, b) => a.storeId < b.storeId ? -1 : a.storeId > b.storeId ? 1 : 0);
    }
    else if (opts.sort === 'storeId_desc') {
        items = [...items].sort((a, b) => a.storeId > b.storeId ? -1 : a.storeId < b.storeId ? 1 : 0);
    }
    else if (opts.sort === 'addedAt_asc') {
        items = [...items].sort((a, b) => a.addedAt < b.addedAt ? -1 : a.addedAt > b.addedAt ? 1 : 0);
    }
    else if (opts.sort === 'addedAt_desc') {
        items = [...items].sort((a, b) => a.addedAt > b.addedAt ? -1 : a.addedAt < b.addedAt ? 1 : 0);
    }
    if (opts.offset !== undefined) {
        const off = Math.floor(Number(opts.offset));
        if (Number.isFinite(off) && off > 0) {
            items = items.slice(Math.min(10_000, off));
        }
    }
    if (opts.limit !== undefined) {
        const n = Math.floor(Number(opts.limit));
        if (Number.isFinite(n) && n >= 1) {
            items = items.slice(0, Math.min(200, n));
        }
    }
    return { ...list, items };
}
/**
 * Stage 36 lite: list favorites and attach product names when resolver provided.
 * Missing ids get `name: null` (UI can fall back to short id).
 */
export async function listFavoritesWithNames(userId, resolveNames, opts = {}) {
    // Stage 97: when q set, load full list (store only), resolve names, filter, then page
    const nameQ = opts.q?.trim().toLowerCase() ?? '';
    const listOpts = nameQ
        ? { ...opts, q: undefined, limit: undefined, offset: undefined }
        : opts;
    const list = await listFavorites(userId, listOpts);
    if (!resolveNames || list.items.length === 0) {
        // No names: fall back to productId filter via listFavorites q path
        if (nameQ) {
            return listFavorites(userId, opts);
        }
        return {
            ...list,
            items: list.items.map((i) => ({ ...i, name: i.name ?? null })),
        };
    }
    let names = {};
    try {
        names = await resolveNames(list.items.map((i) => i.productId));
    }
    catch {
        names = {};
    }
    let items = list.items.map((i) => ({
        ...i,
        name: names[i.productId] ?? null,
    }));
    if (nameQ) {
        items = items.filter((i) => (i.name && i.name.toLowerCase().includes(nameQ)) ||
            i.productId.toLowerCase().includes(nameQ));
        if (opts.offset !== undefined) {
            const off = Math.floor(Number(opts.offset));
            if (Number.isFinite(off) && off > 0) {
                items = items.slice(Math.min(10_000, off));
            }
        }
        if (opts.limit !== undefined) {
            const n = Math.floor(Number(opts.limit));
            if (Number.isFinite(n) && n >= 1) {
                items = items.slice(0, Math.min(200, n));
            }
        }
    }
    return { ...list, items };
}
async function persist(list) {
    memory.set(list.userId, list);
    if (kv) {
        try {
            if (list.items.length === 0) {
                await kv.del(key(list.userId));
            }
            else {
                await kv.set(key(list.userId), JSON.stringify(list), TTL_SECONDS);
            }
        }
        catch {
            /* memory still holds */
        }
    }
    return list;
}
/**
 * Add product to favorites. Idempotent if same productId already present
 * (updates storeId + bumps to front).
 */
export async function addFavorite(userId, storeId, productId) {
    const cur = await listFavorites(userId);
    const rest = cur.items.filter((i) => i.productId !== productId);
    const next = {
        productId,
        storeId,
        addedAt: new Date().toISOString(),
    };
    const items = [next, ...rest].slice(0, MAX_FAVORITES);
    return persist({
        userId,
        items,
        updatedAt: new Date().toISOString(),
    });
}
export async function removeFavorite(userId, productId) {
    const cur = await listFavorites(userId);
    return persist({
        userId,
        items: cur.items.filter((i) => i.productId !== productId),
        updatedAt: new Date().toISOString(),
    });
}
/**
 * Stage 30 lite: remove all favorites for the user.
 * Returns how many items were cleared + empty list.
 */
export async function clearFavorites(userId) {
    const cur = await listFavorites(userId);
    const cleared = cur.items.length;
    const list = await persist({
        userId,
        items: [],
        updatedAt: new Date().toISOString(),
    });
    return { ...list, cleared };
}
/** Test helper. */
export function _resetFavoritesForTests() {
    memory.clear();
    kv = null;
}
//# sourceMappingURL=favorites.js.map