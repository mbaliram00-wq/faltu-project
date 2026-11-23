import type { SyncKeyValueStore } from './add-items-idempotency.js';

const VALID_KEY = /^[A-Za-z0-9._:-]{8,128}$/;

export interface QuickBuyDelivery {
  lat: number;
  lng: number;
}

interface PendingQuickBuy {
  version: 2;
  requestKey: string;
  delivery: QuickBuyDelivery;
}

function validDelivery(delivery: QuickBuyDelivery): boolean {
  return Number.isFinite(delivery.lat) && Number.isFinite(delivery.lng) &&
    delivery.lat >= -90 && delivery.lat <= 90 &&
    delivery.lng >= -180 && delivery.lng <= 180;
}

export function quickBuyStorageKey(buyerId: string, storeId: string, productId: string): string {
  if (!buyerId || !storeId || !productId) throw new Error('Buyer, store and product are required');
  return `faltu:quick-buy:v1:${buyerId}:${storeId}:${productId}`;
}

function parsePending(raw: string): PendingQuickBuy | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const entry = parsed as Partial<PendingQuickBuy>;
    if (entry.version !== 2 || typeof entry.requestKey !== 'string' ||
        !VALID_KEY.test(entry.requestKey) || !entry.delivery || !validDelivery(entry.delivery)) {
      return null;
    }
    return { version: 2, requestKey: entry.requestKey, delivery: entry.delivery };
  } catch {
    return null;
  }
}

/** Never mutate the request body behind a durable in-flight order key. */
export function getOrCreateQuickBuyKey(
  storage: SyncKeyValueStore,
  buyerId: string,
  storeId: string,
  productId: string,
  delivery: QuickBuyDelivery,
): string {
  if (!validDelivery(delivery)) throw new Error('Choose a valid delivery location first');
  const key = quickBuyStorageKey(buyerId, storeId, productId);
  const existing = storage.getItem(key);
  if (existing !== null) {
    const pending = parsePending(existing);
    if (!pending || pending.delivery.lat !== delivery.lat || pending.delivery.lng !== delivery.lng) {
      throw new Error('A previous purchase is unresolved or its delivery address changed. Check Orders before retrying.');
    }
    return pending.requestKey;
  }
  const uuid = globalThis.crypto?.randomUUID?.();
  const requestKey = `quick-buy-${uuid ?? `${Date.now()}-${Math.random().toString(36).slice(2, 14)}`}`;
  if (!VALID_KEY.test(requestKey)) throw new Error('Could not create purchase request key');
  storage.setItem(key, JSON.stringify({ version: 2, requestKey, delivery } satisfies PendingQuickBuy));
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
