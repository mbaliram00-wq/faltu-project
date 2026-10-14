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
