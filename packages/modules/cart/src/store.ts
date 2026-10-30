import { conflict } from '@faltu/utils/error';
import type { Cart, CartLine, CartItemCustomization } from './types.js';
import type { TtlStringKvWithDel } from '@faltu/utils/kv';

/** Minimal KV so cart does not depend on ioredis. Wired to Redis at composition root. */
export type CartKv = TtlStringKvWithDel & {
  /** Atomic compare-and-delete for checkout cart snapshots (Redis Lua in production). */
  compareAndDelete?: (key: string, expectedValue: string) => Promise<boolean>;
};

const PREFIX = 'faltu:cart:';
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
    items: items.map((i) => ({
      productId: i.productId,
      quantity: i.quantity,
      customizations: i.customizations,
    })),
    updatedAt: new Date().toISOString(),
  };
  if (kv) {
    try {
      await kv.set(key(userId), JSON.stringify(cart), TTL_SECONDS);
    } catch {
      // Fall back to the process-local cart when Redis is unavailable.
    }
  }
  memory.set(userId, cart);
  return cart;
}

export async function addItem(
  userId: string,
  storeId: string,
  productId: string,
  quantity: number,
  customizations?: CartItemCustomization[],
): Promise<Cart> {
  const cur = await getCart(userId);
  if (cur.storeId && cur.storeId !== storeId && cur.items.length > 0) {
    throw conflict('Cart belongs to another store. Clear it before adding items from this store.', {
      code: 'CART_STORE_MISMATCH',
      currentStoreId: cur.storeId,
      requestedStoreId: storeId,
      currentItemCount: cur.items.reduce((count, line) => count + line.quantity, 0),
    });
  }
  const base: Cart = { ...cur, items: [...cur.items] };
  base.storeId = storeId;
  const idx = base.items.findIndex((i) => i.productId === productId);
  if (idx >= 0) {
    const line = base.items[idx]!;
    line.quantity += quantity;
  } else {
    base.items.push({ productId, quantity, customizations });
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
    n === idx ? { productId: i.productId, quantity, customizations: i.customizations } : { ...i },
  );
  return setCart(userId, cur.storeId, items);
}

function sameCartSnapshot(current: Cart, expected: Cart): boolean {
  return current.userId === expected.userId &&
    current.storeId === expected.storeId &&
    current.updatedAt === expected.updatedAt &&
    JSON.stringify(current.items) === JSON.stringify(expected.items);
}

/**
 * Clear only the exact cart snapshot used to create the order. Redis uses an
 * atomic compare-and-delete when the adapter supports it, so a concurrent add
 * cannot be erased by a late checkout response.
 */
export async function clearCartIfUnchanged(userId: string, expected: Cart): Promise<boolean> {
  if (expected.userId !== userId) return false;
  const cartKey = key(userId);
  if (kv) {
    try {
      const raw = await kv.get(cartKey);
      if (raw !== null) {
        const current = parseCart(userId, raw);
        if (!current || !sameCartSnapshot(current, expected)) return false;
        if (kv.compareAndDelete) {
          if (!(await kv.compareAndDelete(cartKey, raw))) return false;
        } else {
          // Best-effort compatibility for non-Redis adapters. Production
          // Redis adapter provides compareAndDelete for atomic protection.
          if ((await kv.get(cartKey)) !== raw) return false;
          await kv.del(cartKey);
        }
      } else {
        const current = memory.get(userId) ?? empty(userId);
        if (!sameCartSnapshot(current, expected)) return false;
      }
    } catch {
      // Do not clear when the authoritative cart cannot be checked.
      return false;
    }
  } else {
    const current = memory.get(userId) ?? empty(userId);
    if (!sameCartSnapshot(current, expected)) return false;
  }
  memory.set(userId, empty(userId));
  return true;
}

export async function clearCart(userId: string): Promise<Cart> {
  const cart = empty(userId);
  if (kv) {
    try {
      await kv.del(key(userId));
    } catch {
      // Redis unavailable; clear the local fallback below.
    }
  }
  memory.set(userId, cart);
  return cart;
}

export function _resetCartsForTests(): void {
  memory.clear();
  kv = null;
}
