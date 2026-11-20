export interface SyncKeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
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

/** Persist before HTTP mutation; reuse after ambiguous transport failure. */
export function getOrCreateAddItemsRequestKey(
  storage: SyncKeyValueStore,
  orderId: string,
  productId: string,
  quantity = 1,
): string {
  const storageKey = addItemsRequestStorageKey(orderId, productId, quantity);
  const existing = storage.getItem(storageKey);
  if (existing && IDEMPOTENCY_KEY_RE.test(existing)) return existing;

  const generated = createAddItemsRequestKey();
  if (!IDEMPOTENCY_KEY_RE.test(generated)) throw new Error('Could not create a valid add-items idempotency key');
  // If browser storage is unavailable, fail closed rather than submit a
  // mutation that cannot be retried safely after a lost response.
  storage.setItem(storageKey, generated);
  return generated;
}

export function clearAddItemsRequestKey(
  storage: SyncKeyValueStore,
  orderId: string,
  productId: string,
  quantity = 1,
): void {
  storage.removeItem(addItemsRequestStorageKey(orderId, productId, quantity));
}

export function isTerminalAddItemsError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const value = error as { code?: unknown; details?: unknown };
  if (value.details && typeof value.details === 'object') {
    const details = value.details as { code?: unknown; terminal?: unknown };
    if (details.terminal === true) return true;
    const code = typeof details.code === 'string' ? details.code : value.code;
    return typeof code === 'string' && new Set([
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
  return typeof value.code === 'string' && new Set([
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
  ]).has(value.code);
}
