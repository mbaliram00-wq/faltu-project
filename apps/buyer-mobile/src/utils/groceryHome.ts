/**
 * groceryHome — pure shelf helpers for the Grocery Home screen.
 *
 * Both functions answer the same question a shopper asks: does this section
 * earn its pixels right now? Sections backed by nothing (a "Buy again" with no
 * orderable history, a "Under ₹300" rail that is just the whole catalog again)
 * collapse to [] so the screen never repeats itself or advertises a dead end.
 */
import type { Order, StoreProduct } from '@faltu/api-client';

/**
 * Products from the buyer's recent orders that are still in the current
 * catalog — the only items a one-tap "Buy again" rail can actually add.
 * Newest order first, each product at most once.
 */
export function buyAgainProducts(
  products: StoreProduct[],
  orders: Pick<Order, 'items'>[],
  limit = 10,
): StoreProduct[] {
  const byId = new Map(products.map((p) => [String(p.id), p]));
  const out: StoreProduct[] = [];
  const seen = new Set<string>();
  for (const order of orders) {
    for (const line of order.items ?? []) {
      const id = String(line.productId);
      const product = byId.get(id);
      if (!product || seen.has(id)) continue;
      // A reorder rail must only offer what a one-tap add can actually take.
      // available === null means "stock unknown" — still orderable, keep it.
      if (product.available != null && product.available <= 0) continue;
      seen.add(id);
      out.push(product);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/**
 * "Under ₹300" only earns a rail when it narrows the catalog: at least `min`
 * hits AND strictly fewer than the full listing (otherwise the shopper scrolls
 * the same products twice).
 */
export function valueShelf(
  products: StoreProduct[],
  capPaisa = 30000,
  min = 3,
): StoreProduct[] {
  const hits = products.filter(
    (p) => typeof p.pricePaisa === 'number' && p.pricePaisa <= capPaisa,
  );
  return hits.length >= min && hits.length < products.length ? hits : [];
}
