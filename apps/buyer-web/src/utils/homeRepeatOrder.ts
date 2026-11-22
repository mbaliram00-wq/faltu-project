import type { Order, Store } from '@faltu/api-client';

export type HomeRepeatOrderMode = 'grocery' | 'restaurants';

const REPEATABLE_ORDER_STATES = new Set(['DELIVERED', 'SETTLEMENT_PENDING', 'SETTLED']);

/**
 * Select the newest completed order that belongs to the currently selected
 * service mode. Store classification must be explicit: cuisine identifies a
 * restaurant; cuisine === null identifies a grocery outlet. An absent store
 * or absent classification is unknown, not a reason to guess.
 */
export function selectHomeRepeatOrder(
  orders: readonly Order[],
  stores: readonly Store[],
  mode: HomeRepeatOrderMode,
): Order | null {
  const storeById = new Map(stores.map((store) => [String(store.id), store]));

  return orders.find((order) => {
    if (
      !REPEATABLE_ORDER_STATES.has(String(order.status).toUpperCase()) ||
      !Array.isArray(order.items) ||
      order.items.length === 0
    ) {
      return false;
    }

    const store = storeById.get(String(order.storeId));
    if (!store) return false;

    const isRestaurant = typeof store.cuisine === 'string' && store.cuisine.trim().length > 0;
    const isGrocery = store.cuisine === null;
    return mode === 'restaurants' ? isRestaurant : isGrocery;
  }) ?? null;
}
