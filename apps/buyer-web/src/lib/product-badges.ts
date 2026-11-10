export interface ProductBadgeInput {
  id?: string | number | null;
  rating?: number | null;
  ordersCount?: number;
}

/**
 * Render only labels backed by an explicit source signal.
 * A rating is not a bestseller metric, and a lifetime order count without a
 * defined cohort/window is not evidence of current popularity.
 */
export function productBadges(
  product: ProductBadgeInput,
  sponsored: ReadonlyMap<string, unknown>,
): string {
  if (product.id == null || !sponsored.has(String(product.id))) return '';
  return ' <span class="badge-sponsored" title="Sponsored placement" aria-label="Sponsored">Sponsored</span>';
}
