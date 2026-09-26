export type SortKey = 'relevance' | 'price_asc' | 'price_desc' | 'discount' | 'rating';

export interface Filters {
  sort: SortKey;
  vegOnly: boolean;
  inStockOnly: boolean;
  maxPricePaisa: number | null;
  minRating: number | null;
  brands: string[];
}

export const DEFAULT_FILTERS: Filters = {
  sort: 'relevance',
  vegOnly: false,
  inStockOnly: false,
  maxPricePaisa: null,
  minRating: null,
  brands: [],
};

export function applyFilters<T extends { pricePaisa?: number; veg?: unknown; available?: unknown; rating?: number | null; brand?: string | null; savingsPaisa?: number | null }>(
  products: T[],
  filters: Filters,
): T[] {
  let out = products.filter((p) => {
    if (filters.vegOnly && p.veg !== true) return false;
    if (filters.inStockOnly && p.available != null && Number(p.available) <= 0) return false;
    if (filters.maxPricePaisa != null && (p.pricePaisa ?? 0) > filters.maxPricePaisa) return false;
    if (filters.minRating != null && (p.rating ?? 0) < filters.minRating) return false;
    if (filters.brands.length > 0 && !filters.brands.includes(String(p.brand ?? ''))) return false;
    return true;
  });
  switch (filters.sort) {
    case 'price_asc':
      out = [...out].sort((a, b) => (a.pricePaisa ?? 0) - (b.pricePaisa ?? 0));
      break;
    case 'price_desc':
      out = [...out].sort((a, b) => (b.pricePaisa ?? 0) - (a.pricePaisa ?? 0));
      break;
    case 'discount':
      out = [...out].sort((a, b) => (b.savingsPaisa ?? 0) - (a.savingsPaisa ?? 0));
      break;
    case 'rating':
      out = [...out].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
      break;
    default: {
      const oos = (p: T) => (p.available != null && Number(p.available) <= 0 ? 1 : 0);
      out = [...out].sort((a, b) => oos(a) - oos(b));
      break;
    }
  }
  return out;
}
