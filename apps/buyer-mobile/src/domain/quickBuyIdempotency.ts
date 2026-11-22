import type { AsyncKeyValueStore } from './addItemsIdempotency.js';

const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/;

/** Per-buyer and per-product: never let an anonymous or changed account replay another buyer's order. */
export function quickBuyStorageKey(buyerId: string, storeId: string, productId: string): string {
  if (!buyerId || !storeId || !productId) throw new Error('Buyer, store and product are required');
  return `faltu:quick-buy:v1:${buyerId}:${storeId}:${productId}`;
}

export async function getOrCreateQuickBuyKey(
  storage: AsyncKeyValueStore,
  buyerId: string,
  storeId: string,
  productId: string,
): Promise<string> {
  const key = quickBuyStorageKey(buyerId, storeId, productId);
  const existing = await storage.getItem(key);
  if (existing && IDEMPOTENCY_KEY_RE.test(existing)) return existing;
  const secureUuid = globalThis.crypto?.randomUUID?.();
  const suffix = secureUuid ?? `${Date.now()}-${Math.random().toString(36).slice(2, 14)}`;
  const generated = `quick-buy-${suffix}`;
  if (!IDEMPOTENCY_KEY_RE.test(generated)) throw new Error('Could not create a valid purchase request key');
  // Write before HTTP: a timeout, app kill or process restart MUST replay this key.
  // If durable storage fails, do not send a money/stock-affecting request.
  await storage.setItem(key, generated);
  return generated;
}

export async function clearQuickBuyKey(
  storage: AsyncKeyValueStore,
  buyerId: string,
  storeId: string,
  productId: string,
): Promise<void> {
  await storage.removeItem(quickBuyStorageKey(buyerId, storeId, productId));
}
