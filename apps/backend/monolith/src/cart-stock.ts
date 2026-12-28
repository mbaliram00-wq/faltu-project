import type { GetAvailableForCart } from '@faltu/modules/cart';
import { getBuyerStock } from '@faltu/modules/inventory';
import { conflict } from '@faltu/utils/error';

export async function getCartLineStock(storeId: string, productId: string, buyerId: string) {
  const stock = await getBuyerStock(storeId, [productId], buyerId);
  return stock[productId] ?? { available: 0, held: 0 };
}

/** A hold is visible only to its buyer. Catalog availability stays public. */
export const getAvailableForCart: GetAvailableForCart = async (storeId, ids, buyerId, checkoutLines) => {
  const stock = await getBuyerStock(storeId, ids, buyerId);
  const limits = Object.fromEntries(
    Object.entries(stock).map(([id, level]) => [id, level.available + level.held]),
  );
  if (!checkoutLines) return limits;

  // reserveCheckoutLines promotes ALL lines or reserves ALL from AVAILABLE.
  // Never quote a basket which only works by combining these two sources.
  const quantities = new Map<string, number>();
  for (const { productId, quantity } of checkoutLines) {
    quantities.set(productId, (quantities.get(productId) ?? 0) + quantity);
  }
  const items = [...quantities];
  const fits = (source: 'available' | 'held') =>
    items.every(([id, quantity]) => (stock[id]?.[source] ?? 0) >= quantity);
  if (fits('held') || fits('available')) return limits;

  // Preserve the cart's per-line shortage and explicit trim handling.
  if (checkoutLines.some(line => (limits[line.productId] ?? 0) < line.quantity)) return limits;
  throw conflict('Stock changed. Review the cart and request a new quote.', {
    code: 'CART_INSUFFICIENT_STOCK',
  });
};
