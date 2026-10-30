import type { OrderStatus } from '@faltu/types';

export type { OrderStatus };

export interface Order {
  id: string;
  buyerId: string;
  storeId: string;
  items: OrderItem[];
  status: OrderStatus;
  totalPaisa: number;
  /** Fee itemization (DYNAMIC_PRICING.md) — persisted at checkout. */
  deliveryFeePaisa: number;
  surgeMultiplier: number;
  surgeFeePaisa: number;
  /** Server-authoritative prep timer start (set on first PICKING transition). */
  prepStartedAt?: string | null;
  /** Partner-declared kitchen prep minutes, set on STORE_ACCEPTED (null = not declared). */
  prepMinutes?: number | null;
  /** First picker lock; second picker cannot advance this order. */
  pickerId?: string | null;
  pickerLockedAt?: Date | string | null;
  /** PREPAID (PSP captured) or COD (cash on delivery). */
  paymentMethod?: string;
  /** COD amount due in paisa (0 for prepaid). */
  codDuePaisa?: number;
  /** COD amount collected by the rider. */
  codCollectedPaisa?: number;
  /** NONE | UNPAID | PARTIAL | PAID | FAILED | PENDING | RECONCILIATION_REQUIRED. */
  codStatus?: string;
  /**
   * Drop-off address as entered by the buyer. Rider-facing navigation input
   * (maps handoff); store-scoped staff already see the order.
   */
  deliveryAddress?: string | null;
  /**
   * Drop-off coordinates (buyer-supplied / saved delivery pin). null = the
   * order has no geographic destination — travel-time consumers degrade.
   */
  deliveryLat?: number | null;
  deliveryLng?: number | null;
  /** Zomato parity: buyer kitchen instructions (≤500); merchant can edit later. */
  cookingInstructions?: string | null;
  /** Zomato parity: buyer "don't send cutlery". */
  noCutlery?: boolean;
  /**
   * Pickup anchor for rider navigation: store name + coords (nullable — a
   * store without coords falls back to address-only handoff).
   */
  store?: { name: string; lat: number | null; lng: number | null } | null;
  createdAt: string;
  updatedAt: string;
}

/** Customer-selected food customization (modifier / variant / add-on). */
export interface OrderItemCustomization {
  name: string;
  value: string;
  pricePaisa?: number;
}

export interface OrderItem {
  /** Line id — referenced by partial-line returns (`ReturnRequest.orderItemIds`). */
  id: string;
  productId: string;
  /** Product name hydrated at read time (null only if relation missing). */
  name?: string | null;
  /** Explicit veg flag hydrated at read time (null = unknown / legacy row). */
  veg?: boolean | null;
  quantity: number;
  unitPricePaisa: number;
  /** Original product id when substituted during picking (null = original). */
  substituteOfProductId?: string | null;
  /**
   * Customer food customizations. Persisted as `OrderItem.customizations` JSON;
   * must be surfaced so kitchen staff never prepare against dropped modifiers.
   * null = no customizations (or legacy row).
   */
  customizations?: OrderItemCustomization[] | null;
}

export interface CreateOrderInput {
  buyerId: string;
  storeId: string;
  /** Cart lines; `customizations` carries food modifiers persisted on the order item. */
  items: { productId: string; quantity: number; customizations?: OrderItemCustomization[] }[];
  /**
   * Stage 3 lite — city delivery fee (paisa). Applied after free-delivery threshold.
   * Omitted / 0 = no fee (direct POST /orders behavior).
   */
  deliveryFeePaisa?: number;
  freeDeliveryAbovePaisa?: number;
  /** Surge multiplier applied to deliveryFeePaisa at checkout (1 = no surge). */
  surgeMultiplier?: number;
  /** Paid fee uplift vs base: round(base × (multiplier − 1)); 0 when free/surge 1. */
  surgeFeePaisa?: number;
  citySlug?: string;
  /** Stage 14 lite — rider tip in paisa (0–50000). */
  tipPaisa?: number;
  /** Stage 15 lite — paisa off subtotal (clamped to subtotal). */
  discountPaisa?: number;
  /** Stage 16 — percent 0–100 off subtotal (computed after pricing if set). */
  discountPercent?: number;
  /** Stage 15 — minimum subtotal required for promo (validated after pricing). */
  promoMinSubtotalPaisa?: number;
  /** Stage 15 — applied promo code for audit (not persisted separately). */
  promoCode?: string;
  /** Fraud velocity fingerprints (FRAUD_DETECTION.md Tier 1). */
  deviceId?: string;
  deliveryAddress?: string;
  /** Drop-off coordinates — both or neither; range-checked at the boundary. */
  deliveryLat?: number;
  deliveryLng?: number;
  /** Stage 20 lite — buyer delivery instruction (stored in Redis, not Prisma). */
  deliveryNote?: string;
  /** Zomato parity — buyer kitchen instructions persisted on the order (≤500 chars). */
  cookingInstructions?: string;
  /** Zomato parity — buyer "don't send cutlery" flag. */
  noCutlery?: boolean;
  /** Stage 38: LEAVE_AT_DOOR | CALL_ON_ARRIVAL | DO_NOT_RING | OTHER */
  deliveryNoteCode?: string;
  /** PREPAID (default) or COD — COD sets `codDuePaisa` to the order total. */
  paymentMethod?: 'PREPAID' | 'COD';
  /** Internal cart-checkout invariant; not accepted by the public POST /orders schema. */
  expectedPricing?: {
    subtotalPaisa: number;
    appliedDeliveryFeePaisa: number;
    tipPaisa: number;
    discountPaisa: number;
    totalPaisa: number;
    /** The buyer-reviewed server-priced line breakdown, including add-ons. */
    items?: {
      productId: string;
      quantity: number;
      unitPricePaisa: number;
      customizations?: { name: string; value: string; pricePaisa?: number }[];
    }[];
  };
}
