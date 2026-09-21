/**
 * Catalog / stock presentation for the merchant console.
 *
 * TRUTHFULNESS: the backend exposes stock *quantity*, not an availability
 * flag, and has no product write endpoint. This module therefore labels stock
 * bands and never claims to toggle availability.
 */

export type StockBand = 'OUT' | 'LOW' | 'OK';

/** Stock at or below this reads as low. */
export const LOW_STOCK_AT = 5;

export function stockBand(available: number | null | undefined): StockBand {
  const n = available ?? 0;
  if (n <= 0) return 'OUT';
  if (n <= LOW_STOCK_AT) return 'LOW';
  return 'OK';
}

export function stockLabel(band: StockBand): string {
  switch (band) {
    case 'OUT':
      return 'Out of stock';
    case 'LOW':
      return 'Low stock';
    default:
      return 'In stock';
  }
}

/** Restock queue order: out first, then low, then healthy; name-tiebroken. */
export function sortForRestock<T extends { name: string; id: string }>(
  products: T[],
  availableOf: (productId: string) => number,
): T[] {
  const rank: Record<StockBand, number> = { OUT: 0, LOW: 1, OK: 2 };
  return [...products].sort((a, b) => {
    const ra = rank[stockBand(availableOf(String(a.id)))];
    const rb = rank[stockBand(availableOf(String(b.id)))];
    if (ra !== rb) return ra - rb;
    return a.name.localeCompare(b.name);
  });
}

export interface StockCounts {
  total: number;
  out: number;
  low: number;
  ok: number;
}

export function stockCounts(
  products: { id: string }[],
  availableOf: (productId: string) => number,
): StockCounts {
  const counts: StockCounts = { total: products.length, out: 0, low: 0, ok: 0 };
  for (const p of products) {
    const band = stockBand(availableOf(String(p.id)));
    if (band === 'OUT') counts.out += 1;
    else if (band === 'LOW') counts.low += 1;
    else counts.ok += 1;
  }
  return counts;
}

/**
 * Items that need restocking: out of stock first, then low. This is the
 * selection the bulk action operates on.
 */
export function needsRestock<T extends { id: string }>(
  products: T[],
  availableOf: (productId: string) => number,
): T[] {
  return products.filter((p) => stockBand(availableOf(String(p.id))) !== 'OK');
}

/** Merchant-facing catalog search: name, category and id. */
export function matchesQuery(
  product: { name?: string | null; category?: string | null; id: string },
  query: string,
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    String(product.name ?? '').toLowerCase().includes(q) ||
    String(product.category ?? '').toLowerCase().includes(q) ||
    String(product.id).toLowerCase().includes(q)
  );
}
