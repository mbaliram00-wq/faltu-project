/**
 * groceryHome — pure shelf helpers for the Grocery Home screen.
 *
 * Both functions answer the same question a shopper asks: does this section
 * earn its pixels right now? Sections backed by nothing (a "Buy again" with no
 * orderable history, a "Under ₹300" rail that is just the whole catalog again)
 * collapse to [] so the screen never repeats itself or advertises a dead end.
 */
import type { Order, PromoCode, StoreProduct } from '@faltu/api-client';
import { formatPaisa } from '../components/PriceText';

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

/**
 * The store's popularity ranking projected onto the catalog the shopper is
 * actually looking at.
 *
 * Ranked by real units sold server-side; here it is filtered the same way
 * Buy Again is: only products present in the current view (so price, stock
 * and the category filter agree with every other rail) and never out of stock.
 * `exclude` (Buy Again) is preferred but never required — see the fallback.
 */
export function popularShelf(
  products: StoreProduct[],
  rankedIds: string[],
  exclude: StoreProduct[] = [],
  limit = 10,
): StoreProduct[] {
  const filtered = projectPopular(products, rankedIds, exclude, limit);
  if (filtered.length >= 2) return filtered;
  // A stub rail is worse than an overlapping one. When nearly everything this
  // store sells most is also something you already reorder, filtering collapses
  // the section to a single tile — so whether the section exists at all would
  // depend on your own order history. Show the full ranking instead; two rails
  // under different headings ("Buy Again" / "Popular in your store") can both
  // be true about the same carton of milk. Still nothing to show → no rail.
  const full = projectPopular(products, rankedIds, [], limit);
  return full.length >= 2 ? full : [];
}

function projectPopular(
  products: StoreProduct[],
  rankedIds: string[],
  exclude: StoreProduct[],
  limit: number,
): StoreProduct[] {
  const byId = new Map(products.map((p) => [String(p.id), p]));
  const skip = new Set(exclude.map((p) => String(p.id)));
  const seen = new Set<string>();
  const out: StoreProduct[] = [];
  for (const raw of rankedIds) {
    const id = String(raw);
    if (seen.has(id) || skip.has(id)) continue;
    const product = byId.get(id);
    if (!product) continue;
    if (product.available != null && product.available <= 0) continue;
    seen.add(id);
    out.push(product);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Honest hero copy for a real promo code — the offer card the Home hero shows
 * where the old static "Offers & promo codes" placeholder sat.
 *
 * Only ever claims the discount the record actually carries: no countdowns, no
 * invented percentages, no "up to". Returns null when there is nothing
 * displayable, so the caller can fall back to the static slide.
 */
export function promoHeroCopy(
  promo: PromoCode | null | undefined,
): { title: string; subtitle: string } | null {
  if (!promo?.code || promo.enabled === false) return null;
  const pct = Number(promo.discountPercent ?? 0);
  const paisa = Number(promo.discountPaisa ?? 0);
  const discount = pct > 0 ? `${pct}% off` : paisa > 0 ? `${formatPaisa(paisa)} off` : '';
  const description = String(promo.description ?? '').trim();
  const title = description || (discount ? `${discount} with ${promo.code}` : '');
  if (!title) return null;
  const subtitle = description
    ? [discount, `Code ${promo.code}`].filter(Boolean).join(' · ')
    : `Apply ${promo.code} at checkout`;
  return { title, subtitle };
}

/**
 * Chip-day title for the Home coupon row: a promo is a CODE the shopper has
 * to enter, so the chip must show the code alongside its own configured
 * condition — never a bare benefit like "Free delivery on any order", which
 * reads as already applied.
 */
export function promoChipTitle(promo: PromoCode | null | undefined): string {
  if (!promo?.code) return '';
  const desc = String(promo.description ?? '').trim();
  return desc ? `${promo.code} · ${desc}` : promo.code;
}

/**
 * Time-of-day "Shop Lunch" chips are Food-only — grocery shopping has no
 * meal slot, so the chip must not render in grocery mode.
 */
export function showContextualChips(serviceMode: string): boolean {
  return serviceMode === 'food';
}
