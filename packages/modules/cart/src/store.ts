import { randomUUID } from 'node:crypto';
import { AppError, conflict } from '@faltu/utils/error';
import type { Cart, CartLine, CartItemCustomization } from './types.js';
import type { TtlStringKvWithDel } from '@faltu/utils/kv';

/** Minimal KV so cart does not depend on ioredis. Wired to Redis at composition root. */
export type CartKv = TtlStringKvWithDel & {
  /** The monolith supplies both atomic writes. Small fixture adapters can omit them. */
  setNx?: (key: string, value: string, ttl: number) => Promise<boolean>;
  compareAndSet?: (key: string, expected: string, value: string, ttl: number) => Promise<boolean>;
  /** Fallback for older adapters without compare-and-set. */
  compareAndDelete?: (key: string, expectedValue: string) => Promise<boolean>;
};

const PREFIX = 'faltu:cart:';
const TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

/** Local fixtures only. A configured shared cart has exactly one source of truth. */
const memory = new Map<string, Cart>();

let kv: CartKv | null = null;

export function configureCartKv(adapter: CartKv | null): void {
  if (adapter !== kv) memory.clear();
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

// Redis compares the original bytes. A revision distinguishes identical writes
// in one millisecond and stays private to storage (parseCart omits it).
function serialize(cart: Cart): string {
  return JSON.stringify({ ...cart, revision: randomUUID() });
}

function parseCart(userId: string, raw: string | null): Cart | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as Cart;
    if (!data || !Array.isArray(data.items) || data.userId !== userId ||
        typeof data.updatedAt !== 'string' ||
        (data.items.length > 0 && !data.storeId) ||
        (data.storeId !== null && typeof data.storeId !== 'string') ||
        data.items.some(line => !line || typeof line.productId !== 'string' ||
          !line.productId || !Number.isSafeInteger(line.quantity) || line.quantity <= 0)) return null;
    return {
      userId,
      storeId: data.storeId,
      items: data.items.map((i) => ({
        productId: i.productId,
        quantity: i.quantity,
        customizations: Array.isArray(i.customizations)
          ? i.customizations.map((c) => ({
              name: String(c.name),
              value: String(c.value),
              pricePaisa: c.pricePaisa != null ? Number(c.pricePaisa) : undefined,
            }))
          : undefined,
      })),
      updatedAt: data.updatedAt,
    };
  } catch {
    return null;
  }
}

function cartUnavailable(): AppError {
  return new AppError(503, 'UNAVAILABLE', 'Cart temporarily unavailable. Refresh and try again.', {
    code: 'CART_UNAVAILABLE',
  });
}

// Keep the original bytes private to the store and service. Re-encoding parsed
// customizations could otherwise turn a valid compare-and-set into a conflict.
interface Snapshot {
  cart: Cart;
  raw: string | null;
}

export async function readSnapshot(userId: string): Promise<Snapshot> {
  if (!kv) {
    const cart = memory.get(userId);
    return { cart: cart ?? empty(userId), raw: cart ? JSON.stringify(cart) : null };
  }
  const raw = await kv.get(key(userId)).catch(() => { throw cartUnavailable(); });
  if (raw === null) return { cart: empty(userId), raw };
  const cart = parseCart(userId, raw);
  if (!cart) throw cartUnavailable();
  return { cart, raw };
}

export async function getCart(userId: string): Promise<Cart> {
  return (await readSnapshot(userId)).cart;
}

function changed(): never {
  throw conflict('Cart changed. Refresh before retrying.', { code: 'CART_CHANGED' });
}

async function saveIfCurrent(
  adapter: CartKv,
  k: string,
  value: string,
  expected: string | null,
): Promise<boolean> {
  if (expected === null && adapter.setNx) return adapter.setNx(k, value, TTL_SECONDS);
  if (expected !== null && adapter.compareAndSet) {
    return adapter.compareAndSet(k, expected, value, TTL_SECONDS);
  }
  // Compatibility for fixtures without the production Redis operations.
  if (await adapter.get(k) !== expected) return false;
  await adapter.set(k, value, TTL_SECONDS);
  return true;
}

export async function setCart(
  userId: string,
  storeId: string | null,
  items: CartLine[],
  expected?: string | null,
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
    const value = serialize(cart);
    if (expected === undefined) {
      // Explicit full replacement (PUT /cart or reorder).
      await kv.set(key(userId), value, TTL_SECONDS).catch(() => { throw cartUnavailable(); });
    } else if (!await saveIfCurrent(kv, key(userId), value, expected).catch(() => { throw cartUnavailable(); })) {
      changed();
    }
  } else {
    if (expected !== undefined && (JSON.stringify(memory.get(userId)) ?? null) !== expected) changed();
    memory.set(userId, cart);
  }
  return cart;
}

export async function addItem(
  before: Snapshot,
  storeId: string,
  productId: string,
  quantity: number,
  customizations?: CartItemCustomization[],
): Promise<Cart> {
  const { cart, raw } = before;
  const customizationKey = (mods: CartItemCustomization[] | undefined) =>
    JSON.stringify((mods ?? []).map((m) => ({ name: m.name, value: m.value, pricePaisa: m.pricePaisa ?? null })).sort((a, b) => `${a.name}:${a.value}`.localeCompare(`${b.name}:${b.value}`)));
  const items = [...cart.items];
  const idx = items.findIndex((i) => i.productId === productId && customizationKey(i.customizations) === customizationKey(customizations));
  if (idx >= 0) {
    const line = items[idx]!;
    items[idx] = { ...line, quantity: line.quantity + quantity };
  } else if (items.some((i) => i.productId === productId)) {
    throw conflict('This item is already in your cart with different options. Remove it first to change add-ons.', { code: 'CART_ADDON_CONFLICT' });
  } else {
    items.push({ productId, quantity, customizations });
  }
  return setCart(cart.userId, storeId, items, raw);
}

export async function removeItem(before: Snapshot, productId: string): Promise<Cart> {
  const { cart, raw } = before;
  const items = cart.items.filter((i) => i.productId !== productId);
  return setCart(cart.userId, cart.storeId, items, raw);
}

export async function setItemQuantity(
  before: Snapshot,
  productId: string,
  quantity: number,
): Promise<Cart> {
  if (quantity === 0) return removeItem(before, productId);
  const { cart, raw } = before;
  const idx = cart.items.findIndex(i => i.productId === productId);
  const items = cart.items.map((i, n) => n === idx ? { ...i, quantity } : i);
  return setCart(cart.userId, cart.storeId, items, raw);
}

function sameCartSnapshot(current: Cart, expected: Cart): boolean {
  return current.userId === expected.userId &&
    current.storeId === expected.storeId &&
    current.updatedAt === expected.updatedAt &&
    JSON.stringify(current.items) === JSON.stringify(expected.items);
}

async function clearIfCurrent(adapter: CartKv, k: string, raw: string, cleared: Cart): Promise<boolean> {
  // Keep a versioned empty value. Deleting the key would let an older first
  // writer succeed with SET NX after another replica created and cleared it.
  if (adapter.compareAndSet) return adapter.compareAndSet(k, raw, serialize(cleared), TTL_SECONDS);
  if (adapter.compareAndDelete) return adapter.compareAndDelete(k, raw);
  if (await adapter.get(k) !== raw) return false;
  await adapter.del(k);
  return true;
}

/** A late checkout must not clear a newer cart. */
export async function clearCartIfUnchanged(userId: string, expected: Cart): Promise<boolean> {
  if (expected.userId !== userId) return false;
  const cartKey = key(userId);
  if (kv) {
    try {
      const raw = await kv.get(cartKey);
      if (raw === null) return false;
      const current = parseCart(userId, raw);
      if (!current || !sameCartSnapshot(current, expected)) return false;
      return await clearIfCurrent(kv, cartKey, raw, empty(userId));
    } catch {
      // Do not clear when the authoritative cart cannot be checked.
      return false;
    }
  }
  const current = memory.get(userId) ?? empty(userId);
  if (!sameCartSnapshot(current, expected)) return false;
  memory.delete(userId);
  return true;
}

export async function clearCart({ cart, raw }: Snapshot): Promise<Cart> {
  const { userId } = cart;
  if (raw === null) return cart;
  const cleared = empty(userId);
  if (kv) {
    let saved: boolean;
    try {
      saved = await clearIfCurrent(kv, key(userId), raw, cleared);
    } catch {
      throw cartUnavailable();
    }
    if (!saved) changed();
  } else {
    if (JSON.stringify(memory.get(userId)) !== raw) changed();
    memory.delete(userId);
  }
  return cleared;
}

export function _resetCartsForTests(): void {
  memory.clear();
  kv = null;
}
