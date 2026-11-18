/** Stage 18: store rating aggregate from order ratings. */
export interface StoreRating {
  average: number;
  count: number;
}

/** One order's buyer feedback, store-scoped (partner feedback view). No buyer identity. */
export interface StoreOrderRating {
  orderId: string;
  stars: number;
  comment: string | null;
  createdAt: string;
  /** Zomato parity: merchant reply displayed under the review. */
  reply?: string | null;
  repliedAt?: string | null;
}

/** Owner's Hub sales/order aggregate for one bucket (completed + cancelled). */
export interface StoreReportBucket {
  salesPaisa: number;
  orders: number;
  cancelled: number;
}

/** Partner Owner's Hub report, injected at composition root (order aggregation). */
export interface StoreReport {
  windowDays: number;
  today: StoreReportBucket;
  window: StoreReportBucket;
  prevWindow: { salesPaisa: number; orders: number };
  /** Today's completed sales in paisa per local hour, index 0–23. */
  byHour: number[];
  /** Uncapped operational KPI for all orders created in the outlet's local day. */
  todayOps: {
    total: number;
    open: number;
    unaccepted: number;
    preparing: number;
    readyToDispatch: number;
    inDelivery: number;
    delivered: number;
    cancelled: number;
    revenuePaisa: number;
    avgOrderPaisa: number;
  };
}

/**
 * Fulfillment promise for a store, derived from its city anchor
 * (`CityConfig.defaultStoreId === store.id`). Injected at the composition
 * root so catalog stays free of the config module.
 *
 * All fields null = store has no city anchor → the UI must show no promise
 * rather than invent one (STORE_DETAILS.md D3).
 */
export interface StoreFulfillment {
  /** Delivery ETA in minutes (city `slaMinutes`). */
  etaMinutes: number | null;
  /** Server-clock open state — same hours source checkout enforces. */
  openNow: boolean | null;
  openLocal: string | null;
  closeLocal: string | null;
  timezone: string | null;
  deliveryFeePaisa: number | null;
  freeDeliveryAbovePaisa: number | null;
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
  /** Partner manual availability switch; absent = unset (treated as open). */
  isOpen?: boolean;
  /** Partner intake switch OPEN/BUSY/PAUSED/CLOSED/SCHEDULED; absent = unset (treated as open). */
  intakeMode?: string;
  /** Admin approval stamp for self-registered restaurants; null = pending approval. */
  approvedAt?: string | null;
  /** When intakeMode is SCHEDULED: auto-open instant. null = none. */
  intakeResumeAt?: string | null;
  /** Delivery ETA (city anchor); null = no promise. */
  etaMinutes: number | null;
  /** Server-clock hours; null = unknown (no city anchor). */
  openNow: boolean | null;
  openLocal: string | null;
  closeLocal: string | null;
  timezone: string | null;
  deliveryFeePaisa: number | null;
  freeDeliveryAbovePaisa: number | null;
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
  /** Explicit vegetarian flag; null = unknown (keyword heuristic fallback). */
  veg?: boolean | null;
  /** false = 86'd (hidden from buyers). Partner menu reads round-trip it. */
  listed?: boolean;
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
