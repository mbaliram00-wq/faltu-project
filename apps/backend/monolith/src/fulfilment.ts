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
 * Mode Q checkout reservation: promote the buyer's SOFT hold when it exists,
 * otherwise reserve fresh AVAILABLE stock. The two inventory operations have
 * different request hashes, so they must use distinct durable operation keys.
 */
export async function reserveWithFallback(
  promote: StockLinesFn,
  reserve: StockLinesFn,
  storeId: string,
  lines: { productId: string; quantity: number }[],
  holderKey?: string,
  operationKey?: string,
): Promise<boolean> {
  const promoteKey = operationKey ? `${operationKey}:promote` : undefined;
  const reserveKey = operationKey ? `${operationKey}:reserve` : undefined;
  if (await promote(storeId, lines, holderKey, promoteKey)) return true;
  return reserve(storeId, lines, undefined, reserveKey);
}
