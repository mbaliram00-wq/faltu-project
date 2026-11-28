/**
 * Server cart lines are thin ({productId, quantity}) — price them from a
 * catalog so sticky bars never render "1 item ₹0". Same merge CartScreen
 * does for its bill rows.
 */
export function pricedSubtotalPaisa(
  lines: readonly { productId: string | number; quantity?: number; unitPricePaisa?: number; pricePaisa?: number }[] | null | undefined,
  catalog: readonly { id: string | number; pricePaisa?: number }[] | null | undefined,
): number {
  return (lines ?? []).reduce((sum, line) => {
    const p = catalog?.find((x) => String(x.id) === String(line.productId));
    const unit = line.unitPricePaisa || line.pricePaisa || p?.pricePaisa || 0;
    return sum + unit * (line.quantity ?? 0);
  }, 0);
}

/** Home display only. Never interpret a missing price as zero or present
 * a partial catalog subtotal as the basket total. Checkout still quotes
 * the authoritative price, including any customizations and fees.
 */
export function completeHomeSubtotalPaisa(
  cart: { storeId: string | number | null; items: readonly {
    productId: string | number;
    quantity?: number;
    unitPricePaisa?: number | null;
    pricePaisa?: number | null;
    customizations?: readonly unknown[] | null;
  }[] } | null | undefined,
  catalog: readonly { id: string | number; storeId: string | number; pricePaisa?: number | null }[],
): number | undefined {
  if (!cart?.storeId || !cart.items.length) return undefined;
  const prices = new Map(catalog.filter((p) => String(p.storeId) === String(cart.storeId))
    .map((p) => [String(p.id), p.pricePaisa]));
  let subtotal = 0;
  for (const line of cart.items) {
    const price = prices.get(String(line.productId));
    const quantity = line.quantity;
    if (price == null || !Number.isSafeInteger(price) || price < 0 ||
        quantity == null || !Number.isSafeInteger(quantity) || quantity <= 0 ||
        line.customizations?.length ||
        (line.unitPricePaisa != null && line.unitPricePaisa !== price) ||
        (line.pricePaisa != null && line.pricePaisa !== price)) return undefined;
    subtotal += price * quantity;
    if (!Number.isSafeInteger(subtotal)) return undefined;
  }
  return subtotal;
}
