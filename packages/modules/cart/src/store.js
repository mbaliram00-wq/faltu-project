const PREFIX = 'faltu:cart:';
const TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
/** Stage 1 process-local fallback (always used when kv is null; also mirrors writes). */
const memory = new Map();
let kv = null;
export function configureCartKv(adapter) {
    kv = adapter;
}
function empty(userId) {
    return {
        userId,
        storeId: null,
        items: [],
        updatedAt: new Date().toISOString(),
    };
}
function key(userId) {
    return `${PREFIX}${userId}`;
}
function parseCart(userId, raw) {
    if (!raw)
        return null;
    try {
        const data = JSON.parse(raw);
        if (!data || typeof data !== 'object')
            return null;
        return {
            userId,
            storeId: data.storeId ?? null,
            items: Array.isArray(data.items)
                ? data.items.map((i) => ({
                    productId: String(i.productId),
                    quantity: Number(i.quantity) || 0,
                    customizations: Array.isArray(i.customizations)
                        ? i.customizations.map((c) => ({
                            name: String(c.name),
                            value: String(c.value),
                            pricePaisa: c.pricePaisa != null ? Number(c.pricePaisa) : undefined,
                        }))
                        : undefined,
                }))
                : [],
            updatedAt: data.updatedAt ?? new Date().toISOString(),
        };
    }
    catch {
        return null;
    }
}
export async function getCart(userId) {
    if (kv) {
        try {
            const fromKv = parseCart(userId, await kv.get(key(userId)));
            if (fromKv) {
                memory.set(userId, fromKv);
                return fromKv;
            }
        }
        catch {
            // fall through to memory
        }
    }
    return memory.get(userId) ?? empty(userId);
}
export async function setCart(userId, storeId, items) {
    const cart = {
        userId,
        storeId,
        items: items.map((i) => ({
            productId: i.productId,
            quantity: i.quantity,
            customizations: i.customizations,
        })),
        updatedAt: new Date().toISOString(),
    };
    memory.set(userId, cart);
    if (kv) {
        try {
            await kv.set(key(userId), JSON.stringify(cart), TTL_SECONDS);
        }
        catch {
            // memory still holds cart
        }
    }
    return cart;
}
export async function addItem(userId, storeId, productId, quantity, customizations) {
    const cur = await getCart(userId);
    const base = cur.storeId && cur.storeId !== storeId
        ? empty(userId)
        : { ...cur, items: [...cur.items] };
    base.storeId = storeId;
    const idx = base.items.findIndex((i) => i.productId === productId);
    if (idx >= 0) {
        const line = base.items[idx];
        line.quantity += quantity;
    }
    else {
        base.items.push({ productId, quantity, customizations });
    }
    return setCart(userId, storeId, base.items);
}
export async function removeItem(userId, productId) {
    const cur = await getCart(userId);
    const items = cur.items.filter((i) => i.productId !== productId);
    return setCart(userId, cur.storeId, items);
}
/**
 * Stage 22: set absolute line quantity. quantity 0 removes the line.
 * Returns null when product is not in cart (caller maps to 404).
 */
export async function setItemQuantity(userId, productId, quantity) {
    if (quantity === 0) {
        const cur = await getCart(userId);
        if (!cur.items.some((i) => i.productId === productId))
            return null;
        return removeItem(userId, productId);
    }
    const cur = await getCart(userId);
    const idx = cur.items.findIndex((i) => i.productId === productId);
    if (idx < 0)
        return null;
    const items = cur.items.map((i, n) => n === idx ? { productId: i.productId, quantity, customizations: i.customizations } : { ...i });
    return setCart(userId, cur.storeId, items);
}
export async function clearCart(userId) {
    const cart = empty(userId);
    memory.set(userId, cart);
    if (kv) {
        try {
            await kv.del(key(userId));
        }
        catch {
            /* ignore */
        }
    }
    return cart;
}
export function _resetCartsForTests() {
    memory.clear();
    kv = null;
}
//# sourceMappingURL=store.js.map