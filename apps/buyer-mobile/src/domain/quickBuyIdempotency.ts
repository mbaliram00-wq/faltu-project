import type { AsyncKeyValueStore } from './addItemsIdempotency.js';

const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/;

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

/** Per-buyer and per-product: never replay another buyer's order identity. */
export function quickBuyStorageKey(buyerId: string, storeId: string, productId: string): string {
  if (!buyerId || !storeId || !productId) throw new Error('Buyer, store and product are required');
  return `faltu:quick-buy:v1:${buyerId}:${storeId}:${productId}`;
}

function parsePending(raw: string): PendingQuickBuy | null {
  try {
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== 'object') return null;
    const row = data as Partial<PendingQuickBuy>;
    if (row.version !== 2 || typeof row.requestKey !== 'string' ||
        !IDEMPOTENCY_KEY_RE.test(row.requestKey) ||
        !row.delivery || !validDelivery(row.delivery)) return null;
    return { version: 2, requestKey: row.requestKey, delivery: row.delivery };
  } catch {
    return null;
  }
}

/**
 * Keep one durable request *and its original delivery pin* until payment is
 * confirmed by the server. Changing address during an ambiguous purchase
 * cannot reuse its key with a different body, nor create a second order.
 */
export async function getOrCreateQuickBuyKey(
  storage: AsyncKeyValueStore,
  buyerId: string,
  storeId: string,
  productId: string,
  delivery: QuickBuyDelivery,
): Promise<string> {
  if (!validDelivery(delivery)) throw new Error('Select a valid delivery location before buying');
  const key = quickBuyStorageKey(buyerId, storeId, productId);
  const existing = await storage.getItem(key);
  if (existing !== null) {
    const pending = parsePending(existing);
    if (!pending || pending.delivery.lat !== delivery.lat || pending.delivery.lng !== delivery.lng) {
      throw new Error('A previous purchase is unresolved or its delivery address changed. Check Orders before retrying.');
    }
    return pending.requestKey;
  }

  const secureUuid = globalThis.crypto?.randomUUID?.();
  const suffix = secureUuid ?? `${Date.now()}-${Math.random().toString(36).slice(2, 14)}`;
  const generated = `quick-buy-${suffix}`;
  if (!IDEMPOTENCY_KEY_RE.test(generated)) throw new Error('Could not create a valid purchase request key');
  // Persist BEFORE HTTP: a timeout or process restart must replay exact inputs.
  await storage.setItem(key, JSON.stringify({ version: 2, requestKey: generated, delivery } satisfies PendingQuickBuy));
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
