import type { GetAvailableForCart } from '@faltu/modules/cart';
import { getBuyerStock } from '@faltu/modules/inventory';

export async function getCartLineStock(storeId: string, productId: string, buyerId: string) {
  const stock = await getBuyerStock(storeId, [productId], buyerId);
  return stock[productId] ?? { available: 0, held: 0 };
}

/** A hold is visible only to its buyer. Catalog availability stays public. */
export const getAvailableForCart: GetAvailableForCart = async (storeId, ids, buyerId) => {
  const stock = await getBuyerStock(storeId, ids, buyerId);
  return Object.fromEntries(
    Object.entries(stock).map(([id, level]) => [id, level.available + level.held]),
  );
};
