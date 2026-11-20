export interface AsyncKeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/;

export function addItemsRequestStorageKey(orderId: string, productId: string, quantity = 1): string {
  return `faltu:add-items:v1:${orderId}:${productId}:${quantity}`;
}

export function createAddItemsRequestKey(): string {
  const secureUuid = globalThis.crypto?.randomUUID?.();
  const suffix = secureUuid ?? `${Date.now()}-${Math.random().toString(36).slice(2, 14)}`;
  return `add-items-${suffix}`;
}

/**
 * Persist the request identity before sending money/stock-affecting work.
 * A timeout or process death must reuse this key; a successful response clears
 * it so a later intentional add of the same SKU gets a new identity.
 */
export async function getOrCreateAddItemsRequestKey(
  storage: AsyncKeyValueStore,
  orderId: string,
  productId: string,
  quantity = 1,
): Promise<string> {
  const storageKey = addItemsRequestStorageKey(orderId, productId, quantity);
  const existing = await storage.getItem(storageKey);
  if (existing && IDEMPOTENCY_KEY_RE.test(existing)) return existing;

  const generated = createAddItemsRequestKey();
  if (!IDEMPOTENCY_KEY_RE.test(generated)) {
    throw new Error('Could not create a valid add-items idempotency key');
  }
  // Fail closed if the durable retry key cannot be stored. Do not submit a
  // stock/payment mutation that this client cannot safely retry after timeout.
  await storage.setItem(storageKey, generated);
  return generated;
}

export async function clearAddItemsRequestKey(
  storage: AsyncKeyValueStore,
  orderId: string,
  productId: string,
  quantity = 1,
): Promise<void> {
  await storage.removeItem(addItemsRequestStorageKey(orderId, productId, quantity));
}

export function addItemsErrorCode(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null;
  const value = error as { code?: unknown; details?: unknown };
  if (value.details && typeof value.details === 'object') {
    const nested = (value.details as { code?: unknown }).code;
    if (typeof nested === 'string') return nested;
  }
  return typeof value.code === 'string' ? value.code : null;
}

/** These outcomes are durable terminal rejections; a deliberate retry needs a new key. */
export function isTerminalAddItemsError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const details = (error as { details?: unknown }).details;
  if (details && typeof details === 'object' && (details as { terminal?: unknown }).terminal === true) {
    return true;
  }
  const code = addItemsErrorCode(error);
  return code !== null && new Set([
    'AMOUNT_SYNC_REQUIRES_NEW_CHARGE',
    'ADD_ITEMS_PAYMENT_SYNC_UNAVAILABLE',
    'ADD_ITEMS_PAYMENT_MISSING',
    'ADD_ITEMS_PAYMENT_NOT_CONFIRMED',
    'ADD_ITEMS_PAYMENT_AMOUNT_MISMATCH',
    'ADD_ITEMS_PAYMENT_REJECTED',
    'ADD_ITEMS_PREVIOUSLY_FAILED',
    'ADD_ITEMS_WINDOW_EXPIRED',
    'FEATURE_DISABLED',
    'FEATURE_FLAG_UNAVAILABLE',
  ]).has(code);
}
