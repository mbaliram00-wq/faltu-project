/**
 * selectRecentDeliveredFoodOrders — choose a small, trustworthy Food Home
 * repeat-order shelf from the buyer's existing order history.
 *
 * Food stores are identified by the persisted non-empty cuisine marker
 * (grocery dark stores have no cuisine). Only completed order states are
 * eligible, and the input order is kept as returned by the server (newest
 * first). Current stock and serviceability are deliberately not inferred here:
 * reorder fills the cart, then the server quote/checkout revalidates them.
 */
interface FoodStoreRecord {
  id?: unknown;
  cuisine?: unknown;
}

interface FoodOrderRecord {
  storeId?: unknown;
  store?: { id?: unknown } | null;
  status?: unknown;
  items?: unknown;
}

const COMPLETED_ORDER_STATES = new Set(['DELIVERED', 'SETTLEMENT_PENDING', 'SETTLED']);

export function selectRecentDeliveredFoodOrders<T extends FoodOrderRecord>(
  orders: readonly T[],
  stores: readonly FoodStoreRecord[],
  serviceableStoreIds: readonly string[] | null = null,
  limit = 5,
): T[] {
  const safeLimit = Number.isSafeInteger(limit)
    ? Math.max(0, Math.min(10, limit))
    : 5;
  if (safeLimit === 0) return [];

  const serviceableIds = serviceableStoreIds === null
    ? null
    : new Set(serviceableStoreIds.map(String));
  const restaurantIds = new Set(
    stores
      .filter((store) => typeof store.cuisine === 'string' && store.cuisine.trim().length > 0)
      .map((store) => String(store.id ?? ''))
      .filter(Boolean),
  );

  return orders
    .filter((order) => {
      const storeId = String(order.storeId ?? order.store?.id ?? '');
      return (
        restaurantIds.has(storeId) &&
        (serviceableIds === null || serviceableIds.has(storeId)) &&
        COMPLETED_ORDER_STATES.has(String(order.status ?? '').toUpperCase()) &&
        Array.isArray(order.items) &&
        order.items.length > 0
      );
    })
    .slice(0, safeLimit);
}
