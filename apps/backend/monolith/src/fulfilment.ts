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
  holderKey?: string,
  operationKey?: string,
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
  return async (storeId: string, lines: { productId: string; quantity: number }[], holderKey?: string, operationKey?: string) =>
    (await isMenu(storeId)) ||
    (operationKey !== undefined
      ? fn(storeId, lines, holderKey, operationKey)
      : holderKey !== undefined
        ? fn(storeId, lines, holderKey)
        : fn(storeId, lines));
}


/**
 * Keyed order reservations must use one atomic inventory intent across both
 * stock sources. Keep unkeyed legacy calls on the existing fallback path.
 */
export async function reserveWithFallback(
  promote: StockLinesFn,
  reserve: StockLinesFn,
  reserveAtomic: (storeId: string, lines: { productId: string; quantity: number }[], holderKey: string, operationKey: string) => Promise<boolean>,
  storeId: string,
  lines: { productId: string; quantity: number }[],
  holderKey?: string,
  operationKey?: string,
): Promise<boolean> {
  if (operationKey !== undefined) {
    if (!holderKey || !operationKey) throw new Error('Keyed order stock reservation requires an intent and holder');
    return reserveAtomic(storeId, lines, holderKey, operationKey);
  }
  if (await promote(storeId, lines, holderKey, undefined)) return true;
  return reserve(storeId, lines, undefined, undefined);
}
