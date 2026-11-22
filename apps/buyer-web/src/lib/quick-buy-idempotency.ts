import type { SyncKeyValueStore } from './add-items-idempotency.js';

const VALID_KEY = /^[A-Za-z0-9._:-]{8,128}$/;

/** Session identity in the storage key must come from authenticated /me, never a token string. */
export function quickBuyStorageKey(buyerId: string, storeId: string, productId: string): string {
  if (!buyerId || !storeId || !productId) throw new Error('Buyer, store and product are required');
  return `faltu:quick-buy:v1:${buyerId}:${storeId}:${productId}`;
}

export function getOrCreateQuickBuyKey(
  storage: SyncKeyValueStore,
  buyerId: string,
  storeId: string,
  productId: string,
): string {
  const key = quickBuyStorageKey(buyerId, storeId, productId);
  const existing = storage.getItem(key);
  if (existing && VALID_KEY.test(existing)) return existing;
  const uuid = globalThis.crypto?.randomUUID?.();
  const requestKey = `quick-buy-${uuid ?? `${Date.now()}-${Math.random().toString(36).slice(2, 14)}`}`;
  if (!VALID_KEY.test(requestKey)) throw new Error('Could not create purchase request key');
  // Persist before HTTP; failure to persist means no order request.
  storage.setItem(key, requestKey);
  return requestKey;
}

export function clearQuickBuyKey(
  storage: SyncKeyValueStore,
  buyerId: string,
  storeId: string,
  productId: string,
): void {
  storage.removeItem(quickBuyStorageKey(buyerId, storeId, productId));
}
