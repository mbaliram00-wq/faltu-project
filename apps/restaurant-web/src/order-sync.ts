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
