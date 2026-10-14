/**
 * ETERNAL_SPLIT fulfilment fork.
 *
 * `Store.cuisine` set = restaurant (Mode F, Zomato shape): the partner owns its
 * own food, so no StockSlot rows exist and every stock hook must be inert.
 * `Store.cuisine` null = dark store / kirana (Mode Q, Blinkit shape): inventory
 * is platform-owned and SOFT→HARD reserved through the inventory module.
 */

export type StockLinesFn = (
  storeId: string,
  lines: { productId: string; quantity: number }[],
) => Promise<boolean>;

/** Mode F predicate. */
export type IsMenuStore = (storeId: string) => Promise<boolean>;

/**
 * Wrap an inventory hook so it no-ops on menu stores and reports success.
 *
 * `true` matters: `createOrder` treats it as "reserved", and its catch path
 * calls `releaseLines` — if that were not inert too, a failed restaurant insert
 * would decrement a grocery store's StockSlot.
 */
export function whenStocked(isMenu: IsMenuStore, fn: StockLinesFn): StockLinesFn {
  return async (storeId, lines) => (await isMenu(storeId)) || fn(storeId, lines);
}
