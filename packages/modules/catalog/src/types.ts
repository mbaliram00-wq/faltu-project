/** Stage 18: store rating aggregate from order ratings. */
export interface StoreRating {
  average: number;
  count: number;
}

export interface Store {
  id: string;
  name: string;
  location: string | null;
  /** Food discovery (FOOD_HOME.md): null = grocery, set = restaurant cuisine. */
  cuisine: string | null;
  /** Restaurant cover — `/images/{id}` serves an SVG placeholder. */
  imageUrl: string | null;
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
  /** Grocery identity (PRODUCT_DETAILS.md) — catalogued, never inferred. */
  brand?: string | null;
  /** Pack size display ("500 g", "1 L") — input to unit price. */
  packSize?: string | null;
  /** Base unit "g" | "ml" | "pieces". null = no unit economics. */
  unit?: string | null;
  /** MRP paisa — shown only when > pricePaisa; null = no discount story. */
  mrpPaisa?: number | null;
  /** Gallery beyond imageUrl. */
  images?: string[];
  /** Pack-size siblings share a group; SKU stays id (ADR-005). */
  variantGroupId?: string | null;
  /** Variant chip label ("500 g", "1 kg"). */
  variantLabel?: string | null;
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
