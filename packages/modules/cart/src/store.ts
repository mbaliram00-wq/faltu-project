import type { Cart, CartLine } from './types.js';

/** Minimal KV so cart does not depend on ioredis. Wired to Redis at composition root. */
export interface CartKv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
}

const PREFIX = 'werone:cart:';
const TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

/** Stage 1 process-local fallback (always used when kv is null; also mirrors writes). */
const memory = new Map<string, Cart>();

let kv: CartKv | null = null;

export function configureCartKv(adapter: CartKv | null): void {
  kv = adapter;
}

function empty(userId: string): Cart {
  return {
    userId,
    storeId: null,
    items: [],
    updatedAt: new Date().toISOString(),
  };
}

function key(userId: string): string {
  return `${PREFIX}${userId}`;
}

function parseCart(userId: string, raw: string | null): Cart | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as Cart;
    if (!data || typeof data !== 'object') return null;
    return {
      userId,
      storeId: data.storeId ?? null,
      items: Array.isArray(data.items)
        ? data.items.map((i) => ({
            productId: String(i.productId),
            quantity: Number(i.quantity) || 0,
          })).filter((i) => i.productId && i.quantity > 0)
        : [],
      updatedAt: data.updatedAt ?? new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export async function getCart(userId: string): Promise<Cart> {
  if (kv) {
    try {
      const fromKv = parseCart(userId, await kv.get(key(userId)));
      if (fromKv) {
        memory.set(userId, fromKv);
        return fromKv;
      }
    } catch {
      // fall through to memory
    }
  }
  return memory.get(userId) ?? empty(userId);
}

export async function setCart(
  userId: string,
  storeId: string | null,
  items: CartLine[],
): Promise<Cart> {
  const cart: Cart = {
    userId,
    storeId,
    items: items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
    updatedAt: new Date().toISOString(),
  };
  memory.set(userId, cart);
  if (kv) {
    try {
      await kv.set(key(userId), JSON.stringify(cart), TTL_SECONDS);
    } catch {
      // memory still holds cart
    }
  }
  return cart;
}

export async function addItem(
  userId: string,
  storeId: string,
  productId: string,
  quantity: number,
): Promise<Cart> {
  const cur = await getCart(userId);
  const base: Cart =
    cur.storeId && cur.storeId !== storeId
      ? empty(userId)
      : { ...cur, items: [...cur.items] };
  base.storeId = storeId;
  const idx = base.items.findIndex((i) => i.productId === productId);
  if (idx >= 0) {
    const line = base.items[idx]!;
    line.quantity += quantity;
  } else {
    base.items.push({ productId, quantity });
  }
  return setCart(userId, storeId, base.items);
}

export async function removeItem(userId: string, productId: string): Promise<Cart> {
  const cur = await getCart(userId);
  const items = cur.items.filter((i) => i.productId !== productId);
  return setCart(userId, cur.storeId, items);
}

/**
 * Stage 22: set absolute line quantity. quantity 0 removes the line.
 * Returns null when product is not in cart (caller maps to 404).
 */
export async function setItemQuantity(
  userId: string,
  productId: string,
  quantity: number,
): Promise<Cart | null> {
  if (quantity === 0) {
    const cur = await getCart(userId);
    if (!cur.items.some((i) => i.productId === productId)) return null;
    return removeItem(userId, productId);
  }
  const cur = await getCart(userId);
  const idx = cur.items.findIndex((i) => i.productId === productId);
  if (idx < 0) return null;
  const items = cur.items.map((i, n) =>
    n === idx ? { productId: i.productId, quantity } : { ...i },
  );
  return setCart(userId, cur.storeId, items);
}

export async function clearCart(userId: string): Promise<Cart> {
  const cart = empty(userId);
  memory.set(userId, cart);
  if (kv) {
    try {
      await kv.del(key(userId));
    } catch {
      /* ignore */
    }
  }
  return cart;
}

export function _resetCartsForTests(): void {
  memory.clear();
  kv = null;
}
