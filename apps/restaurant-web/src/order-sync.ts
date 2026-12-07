/** Build a stable identity key for the exact server-authorized order board scope. */
export function buildOrdersScopeKey(input: {
  userId: string;
  role: string;
  storeId: string;
  storeIds?: readonly string[];
}): string {
  return JSON.stringify([
    input.userId,
    input.role,
    input.storeId,
    input.storeIds ? [...input.storeIds].sort() : null,
  ]);
}

export interface ScopedOrdersSnapshot<T> {
  scopeKey: string;
  orders: T[];
}

/** Never reuse a cached order board after its authenticated scope changes. */
export function snapshotForScope<T>(
  snapshot: ScopedOrdersSnapshot<T> | null,
  requestedScopeKey: string,
): ScopedOrdersSnapshot<T> | null {
  return snapshot?.scopeKey === requestedScopeKey ? snapshot : null;
}

/** Assignment detail is valid only for this board scope and exact order status. */
export function riderDetailKey(scopeKey: string | null, orderId: string, status: string): string | null {
  return scopeKey === null ? null : JSON.stringify([scopeKey, orderId, status]);
}

export type RiderDetail =
  | { state: 'loading' }
  | { state: 'ready'; text: string }
  | { state: 'error' };

/** An invalidated or superseded request cannot repopulate the cache. */
export function completeRiderDetail(
  cache: Map<string, RiderDetail>,
  key: string,
  pending: RiderDetail,
  result: RiderDetail,
): boolean {
  if (cache.get(key) !== pending || pending.state !== 'loading') return false;
  cache.set(key, result);
  return true;
}
