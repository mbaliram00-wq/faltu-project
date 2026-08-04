/** Stage 18: store rating aggregate from order ratings. */
export interface StoreRating {
  average: number;
  count: number;
}

export interface Store {
  id: string;
  name: string;
  location: string | null;
  createdAt: string;
  updatedAt: string;
  /** Stage 18: null when no ratings yet. */
  rating: StoreRating | null;
}

export interface StoreProduct {
  id: string;
  storeId: string;
  name: string;
  description: string | null;
  pricePaisa: number;
  category: string | null;
  /** Self-hosted image URL (served via monolith /images endpoint). */
  imageUrl?: string | null;
  /**
   * Stage 24: AVAILABLE stock units for this product in the store.
   * `null` when stock hook not wired; `0` when no AVAILABLE slots.
   */
  available: number | null;
}

export interface CategoryFacet {
  value: string;
  count: number;
}

export interface ProductSearchResult {
  backend: 'postgres' | 'typesense';
  products: StoreProduct[];
  /** Category facet counts for the store (respects q when possible). */
  categories: CategoryFacet[];
}
