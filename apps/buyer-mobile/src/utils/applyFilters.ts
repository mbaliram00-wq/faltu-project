export type SortKey = 'relevance' | 'price_asc' | 'price_desc';

export interface Filters {
  sort: SortKey;
  inStockOnly: boolean;
  maxPricePaisa: number | null;
  /** Single-select (radio) — global search server takes one brand. */
  brands: string[];
}

export const DEFAULT_FILTERS: Filters = {
  sort: 'relevance',
  inStockOnly: false,
  maxPricePaisa: null,
  brands: [],
};

/**
 * Client-side filter/sort over an already-loaded page. The global Search
 * screen sends these server-side instead (exact ordering + counts); store
 * listings (CategoryGrid) still apply them locally.
 */
export function applyFilters<
  T extends { pricePaisa?: number; available?: unknown; brand?: string | null },
>(products: T[], filters: Filters): T[] {
  let out = products.filter((p) => {
    if (filters.inStockOnly && p.available != null && Number(p.available) <= 0) return false;
    if (filters.maxPricePaisa != null && (p.pricePaisa ?? 0) > filters.maxPricePaisa) return false;
    if (filters.brands.length > 0 && !filters.brands.includes(String(p.brand ?? ''))) return false;
    return true;
  });
  if (filters.sort === 'price_asc') {
    out = [...out].sort((a, b) => (a.pricePaisa ?? 0) - (b.pricePaisa ?? 0));
  } else if (filters.sort === 'price_desc') {
    out = [...out].sort((a, b) => (b.pricePaisa ?? 0) - (a.pricePaisa ?? 0));
  } else {
    const oos = (p: T) => (p.available != null && Number(p.available) <= 0 ? 1 : 0);
    out = [...out].sort((a, b) => oos(a) - oos(b));
  }
  return out;
}
