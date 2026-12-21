/**
 * Stage 1 HTTP client for Faltu modular monolith.
 * Paths match docs/API.md (unversioned). No React/Expo deps.
 */
import type { OrderStatus } from '@faltu/types';

export interface ApiClientOptions {
  baseUrl: string;
  /** Opaque bearer session credential; omit when using HttpOnly cookie auth or public routes. */
  getToken?: () => string | null | Promise<string | null>;
  /**
   * Logical session generation; changes on account switch/logout, stable across
   * credential refresh. Lets a 401 retry detect that the initiating session was
   * retired instead of inferring it from token inequality.
   */
  getSessionGeneration?: () => string | number | null;
  /** Persist pending support operation keys across native restarts. */
  supportRetryStore?: () => Promise<SupportRetryStore>;
  /** Verified actor, when available, stays stable across credential rotation. */
  getSupportActor?: () => string | null;
  fetchImpl?: typeof fetch;
  /** Called on 401 — use to refresh token before retry. */
  onUnauthorized?: () => void | Promise<void>;
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/**
 * A checkout can have committed before its HTTP response was lost. Only a
 * server-provided conflict with a persisted order ID authorizes recovery.
 * This does not prove that any prepaid tender has been captured.
 */
export function getAlreadyPlacedCheckoutOrderId(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.status !== 409 || error.code !== 'CONFLICT') {
    return null;
  }
  const details = error.details;
  if (!details || typeof details !== 'object' || Array.isArray(details)) return null;
  const value = details as { code?: unknown; orderId?: unknown };
  if (value.code !== 'CHECKOUT_ALREADY_PLACED' || typeof value.orderId !== 'string') {
    return null;
  }
  // Order IDs are UUIDs; reject arbitrary strings before constructing a route.
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return uuid.test(value.orderId) ? value.orderId : null;
}

export interface ReplenishmentRecord {
  id: string;
  storeId: string;
  productId: string;
  quantity: number;
  receivedQuantity: number;
  pendingQuantity: number;
  remainingQuantity: number;
  pendingReceipts: { id: string; quantity: number; coldChain: boolean }[];
  status: string;
  createdAt: string;
}

export type ModerationQueueStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'ESCALATED' | 'ALL';

export interface ModerationQueueItem {
  id: string;
  contentId: string;
  contentType: string;
  priority: string;
  status: string;
  rule: string | null;
  reasons: string[];
  reviewedBy: string | null;
  escalatedAt: string | null;
  createdAt: string;
}

export interface HealthResponse {
  status: string;
  service?: string;
  timestamp?: string;
  [key: string]: unknown;
}

/** Server-authoritative per-order picking progress returned by GET and PATCH picklist routes. */
export interface OrderPicklistItem {
  id: string;
  productId: string;
  quantity: number;
  pickedQty: number;
  picked: boolean;
  reason?: string | null;
}

export interface OrderPicklistResponse {
  orderId: string;
  storeId: string;
  status: string;
  items: OrderPicklistItem[];
}

export interface Order {
  id: string;
  userId: string;
  storeId: string;
  status: OrderStatus | string;
  totalPaisa: number;
  /** Hydrated for partner read models (customer ordinal chip); may be omitted elsewhere. */
  buyerId?: string | null;
  items?: {
    productId: string;
    quantity: number;
    unitPricePaisa?: number;
    substituteOfProductId?: string | null;
    /** Product name hydrated server-side (legacy rows may omit it). */
    name?: string | null;
    /** Explicit veg flag hydrated server-side (null = unknown / legacy row). */
    veg?: boolean | null;
    /** Customer food customizations (modifiers / variants / add-ons). */
    customizations?: { name: string; value: string; pricePaisa?: number }[] | null;
  }[];
  createdAt?: string;
  updatedAt?: string;
  /** Server-authoritative prep timer start (set on first PICKING transition). */
  prepStartedAt?: string | null;
  /** Partner-declared kitchen prep minutes (ETERNAL_SPLIT Mode F; null = not declared). */
  prepMinutes?: number | null;
  /** Order-row payment facts; partner cannot read /payments/*. */
  paymentMethod?: string;
  codStatus?: string;
  codDuePaisa?: number;
  codCollectedPaisa?: number;
  /**
   * Merchant-agreed cancel state (ETERNAL_SPLIT Mode F). `PENDING` while a buyer
   * cancel waits on the kitchen; null otherwise. Redis, never an order status.
   */
  mac?: 'PENDING' | null;
  /** First picker lock; second picker cannot advance this order. */
  pickerId?: string | null;
  pickerLockedAt?: string | null;
  /** Stage 35: live return window on reads (DELIVERED only; 0 when expired). */
  returnWindowMsRemaining?: number;
  returnExpiresAt?: string;
  /** Drop-off coordinates (null = address only). */
  deliveryLat?: number | null;
  deliveryLng?: number | null;
  /** Hydrated store on rider-facing reads; absent on plain order payloads. */
  store?: {
    id?: string;
    name?: string | null;
    address?: string | null;
    lat?: number | null;
    lng?: number | null;
  } | null;
  /** Zomato parity: buyer kitchen instructions (≤500 chars); merchant may edit via cooking-instructions route. */
  cookingInstructions?: string | null;
  /** Zomato parity: buyer "don't send cutlery". */
  noCutlery?: boolean;
  [key: string]: unknown;
}

/** Store-side pickup handover code issuance response (server-issued, short-lived, single-use). */
export interface PickupHandover {
  orderId: string;
  /** Plaintext code — delivered once, never persisted by the client. */
  handoverCode: string;
  /** ISO 8601 expiry timestamp (server-authoritative). */
  expiresAt: string;
}

export interface CreateOrderInput {
  storeId: string;
  items: { productId: string; quantity: number }[];
  /** Zomato parity: buyer kitchen instructions (≤500 chars). */
  cookingInstructions?: string;
  /** Zomato parity: buyer "don't send cutlery". */
  noCutlery?: boolean;
  /** Drop-off coordinates (both or neither) — travel-time scoring + live ETA. */
  deliveryLat?: number;
  deliveryLng?: number;
}

export interface PaymentMethods {
  cod: true;
  upi: { available: boolean; provider: 'youpi'; mode: 'sandbox' };
}

/** Unknown or malformed responses must not enable online tender. */
export function isYoupiSandboxAvailable(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const methods = value as { cod?: unknown; upi?: unknown };
  if (methods.cod !== true || !methods.upi || typeof methods.upi !== 'object') return false;
  const upi = methods.upi as { available?: unknown; provider?: unknown; mode?: unknown };
  return upi.available === true && upi.provider === 'youpi' && upi.mode === 'sandbox';
}

export interface Payment {
  id: string;
  orderId: string;
  amountPaisa: number;
  status: string;
  gatewayTxId?: string | null;
  [key: string]: unknown;
}

export interface InventoryLevel {
  storeId: string;
  productId: string;
  available: number;
  reserved: number;
  consumed?: number;
  [key: string]: unknown;
}

export interface InventoryAdjustment {
  id: string;
  storeId: string;
  productId: string;
  fromQty: number;
  toQty: number;
  delta: number;
  /** Null only for historical rows that predate operator attribution. */
  actorId: string | null;
  actorRole: string | null;
  reason: string | null;
  createdAt: string;
}

export interface ReconciliationReport {
  storeId: string;
  checkedAt: string;
  discrepancies: { kind: string; detail: string }[];
  stuckOperations: { operationKey: string; kind: string; createdAt: string | null }[];
}

export interface StoreProduct {
  id: string;
  storeId: string;
  name: string;
  description?: string | null;
  pricePaisa: number;
  category?: string | null;
  /** Stage 24: AVAILABLE stock (null if unknown). */
  available?: number | null;
  /** Stage 24: vegetarian flag (boolean or string from API). */
  veg?: boolean | string;
  /** GS1 GTIN for scan confirm; null = no scan for this SKU. */
  barcode?: string | null;
  /** Shelf location the picker walks to; null = unknown. */
  location?: string | null;
  /** Stage 24: product image URL. */
  imageUrl?: string | null;
  /** Catalog visibility: false = hidden from buyer lists/search (the 86 state). */
  listed?: boolean;
  /** Stage 24: delivery time in minutes. */
  deliveryTime?: number | null;
  /** Stage 24: aggregate rating (0-5). */
  rating?: number | null;
  /** Stage 24: total orders count for popularity badge. */
  ordersCount?: number;
  /** Stage 24: savings in paisa (null if none). */
  savingsPaisa?: number;
  /** Stage 24: product weight string (e.g. "500g"). */
  weight?: string;
  /** Stage 24: brand name. */
  brand?: string;
  /** Catalogued pack size ("500 g", "1 L") — input to unit price. */
  packSize?: string | null;
  /** Base unit "g" | "ml" | "pieces". */
  unit?: string | null;
  /** MRP paisa — discount only when > pricePaisa. */
  mrpPaisa?: number | null;
  /** Gallery URLs beyond imageUrl. */
  images?: string[];
  /** Pack-size variant group (siblings = separate rows, SKU = id). */
  variantGroupId?: string | null;
  /** Variant chip label ("500 g", "1 kg"). */
  variantLabel?: string | null;
  /** Zomato dish detail (Phase 3): GST %, spice, meat type, serving info, nutrition per serving. */
  gstRate?: number | null;
  spiceLevel?: string | null;
  meatType?: string | null;
  servingInfo?: string | null;
  nutritionalInfo?: Record<string, unknown> | null;
  [key: string]: unknown;
}

export interface StoreRating {
  average: number;
  count: number;
}

/** One order's buyer feedback, store-scoped. No buyer identity. */
export interface StoreOrderRating {
  orderId: string;
  stars: number;
  comment: string | null;
  createdAt: string;
  /** Zomato parity: merchant reply shown under the review. */
  reply?: string | null;
  repliedAt?: string | null;
}

export interface StoreRatingsQuery {
  /** Recent N kept (server 1–50, default 20). */
  limit?: number;
  /** Optional star filter (1–5). */
  stars?: number;
  /** Optional free-text match over comment/reply. */
  q?: string;
}

export interface StoreRatingsResponse {
  storeId: string;
  rating: StoreRating | null;
  items: StoreOrderRating[];
}

/** Owner's Hub sales/order aggregate for one bucket (completed + cancelled). */
export interface StoreReportBucket {
  salesPaisa: number;
  orders: number;
  cancelled: number;
}

/** Partner business report across the selected outlets (GET /business/report). */
export interface BusinessReport extends Omit<StoreReport, 'storeId'> {
  /** Outlets in scope (the partner's own; `storeIds` narrows it). */
  outlets: { id: string; name: string }[];
  days: number;
}

/** Partner Owner's Hub report (GET /stores/{storeId}/report). */
export interface StoreReport {
  storeId: string;
  windowDays: number;
  today: StoreReportBucket;
  window: StoreReportBucket;
  prevWindow: { salesPaisa: number; orders: number };
  /** Today's completed sales in paisa per local hour, index 0–23. */
  byHour: number[];
  /** Completed sales per local day of the current window, oldest → newest. */
  byDay: number[];
  /** Same for the equal-length window before — the sparkline comparison basis. */
  prevByDay: number[];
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

export interface Store {
  id: string;
  name: string;
  location?: string | null;
  createdAt?: string;
  updatedAt?: string;
  /** Stage 18: aggregate from order ratings; null when none. */
  rating?: StoreRating | null;
  /** Stage 126: cuisine type; null = grocery store (real since FOOD_HOME). */
  cuisine?: string | null;
  /** Restaurant cover image path (`/images/{storeId}` SVG placeholder). */
  imageUrl?: string | null;
  /** Server-clock open state from the store's city anchor; null = unknown. */
  openNow?: boolean | null;
  /** Stage 126: average prep time in minutes. */
  prepMinutes?: number;
  /** Stage 126: minimum order in paisa. */
  minOrderPaisa?: number;
  /** City-anchor free-delivery threshold; null = none/unknown. */
  freeDeliveryAbovePaisa?: number | null;
  /** City-anchor delivery fee; null = unknown. */
  deliveryFeePaisa?: number | null;
  /** Stage 169: SLA minutes for this store. */
  slaMinutes?: number;
  /** Partner manual intake. false forces openNow false. */
  isOpen?: boolean;
  /** Live intake mode: OPEN / BUSY / PAUSED / CLOSED / SCHEDULED. */
  intakeMode?: string;
  /** SCHEDULED intake: auto-resume instant. */
  intakeResumeAt?: string | null;
  /** City-anchor delivery ETA in minutes; null = no promise (STORE_DETAILS.md). */
  etaMinutes?: number | null;
  /** City-anchor opening time HH:MM in `timezone`; null = no anchor. */
  openLocal?: string | null;
  /** City-anchor closing time HH:MM in `timezone`; null = no anchor. */
  closeLocal?: string | null;
  /** IANA timezone of the store's city anchor; null = no anchor. */
  timezone?: string | null;
  [key: string]: unknown;
}

export interface OrderEvent {
  id: string;
  orderId: string;
  fromStatus: string;
  toStatus: string;
  actorId: string;
  note?: string;
  createdAt: string;
  [key: string]: unknown;
}

export interface OrderRating {
  orderId: string;
  buyerId: string;
  stars: number;
  comment: string | null;
  createdAt: string;
  [key: string]: unknown;
}

export interface OrderTimeline {
  orderId: string;
  status: string;
  storeId: string;
  buyerId: string;
  totalPaisa: number;
  updatedAt: string;
  events: {
    id: string;
    fromStatus: string;
    toStatus: string;
    actorId: string;
    note?: string;
    createdAt: string;
  }[];
  actions: {
    canCancel: boolean;
    canReturn: boolean;
    canCompleteReturn: boolean;
    canSettle: boolean;
    /** Stage 17: buyer may submit a first-time rating. */
    canRate: boolean;
    /** Stage 37: buyer may delete existing rating. */
    canDeleteRating: boolean;
    /** Stage 51: buyer may edit existing rating. */
    canEditRating: boolean;
    /** Stage 33: buyer may edit delivery note pre-dispatch. */
    canEditNote: boolean;
    /** Stage 40: buyer may add post-delivery tip. */
    canAddTip: boolean;
    /** Stage 55: buyer may change post-delivery tip. */
    canEditTip: boolean;
    /** Stage 56: buyer may remove post-delivery tip. */
    canDeleteTip: boolean;
  };
  /** Stage 13: rough remaining minutes (null when terminal). */
  etaMinutes: number | null;
  /** Stage 13: ETA window lower bound (same heuristic; null when terminal). */
  etaMin: number | null;
  /** Stage 13: ETA window upper bound (null when terminal). */
  etaMax: number | null;
  /** Live arrival window lower bound (from the rider's position, else the SLA estimate). */
  liveEtaMin?: number | null;
  /** Live arrival window upper bound. */
  liveEtaMax?: number | null;
  /** 'rider-position' (travel time from the rider's fix) or 'sla' (status estimate). */
  etaBasis?: 'rider-position' | 'sla' | null;
  /** How the travel time was computed: 'road' | 'straight-line' (null = no travel time). */
  etaMode?: 'road' | 'straight-line' | null;
  /** Straight-line rider → drop-off distance in km (null when unknown). */
  etaDistanceKm?: number | null;
  /** When the rider's position was captured (null when there was no fix). */
  etaLastFixAt?: string | null;
  /** The rider's live fix, when there is one (tracking statuses only). */
  riderFix?: { lat: number; lng: number; updatedAt: string; vehicleType?: string } | null;
  /** Stage 13: UI phase chip. */
  phase: string;
  /** Stage 17: existing rating if any. */
  rating: OrderRating | null;
  /** Stage 20/38: buyer delivery instruction display if any. */
  deliveryNote: string | null;
  /** Stage 38: structured delivery note code if set. */
  deliveryNoteCode: string | null;
  /** Stage 40: post-delivery tip add-on (paisa). */
  tipExtraPaisa: number | null;
  /** Stage 29: cancel reason display string if set. */
  cancelReason: string | null;
  /** Stage 31: structured cancel code if set. */
  cancelCode: string | null;
  /** Stage 32: return reason display string if set. */
  returnReason: string | null;
  /** Stage 32: structured return code if set. */
  returnCode: string | null;
  /** Stage 169: delivery partner info if assigned. */
  rider?: {
    name?: string;
    phone?: string;
    vehicle?: string;
    [key: string]: unknown;
  };
}

export const CANCEL_REASON_CODES = [
  'CHANGED_MIND',
  'FOUND_CHEAPER',
  'TOO_SLOW',
  'DUPLICATE',
  'OTHER',
] as const;

export const RETURN_REASON_CODES = [
  'DAMAGED',
  'WRONG_ITEM',
  'EXPIRED',
  'UNDERWEIGHT',
  'MISSING',
  'QUALITY',
  'OTHER',
] as const;

export interface AuthUser {
  sub: string;
  role: string;
  storeId?: string;
  name?: string;
  phone?: string;
  email?: string;
  [key: string]: unknown;
}

export interface Cart {
  userId: string;
  storeId: string | null;
  items: {
    productId: string;
    quantity: number;
    unitPricePaisa?: number;
    /** Food modifiers/variants/add-ons carried on the line. */
    customizations?: { name: string; value: string; pricePaisa?: number }[] | null;
  }[];
  updatedAt: string;
  [key: string]: unknown;
}

/** Result of POST /cart/apply-promo — a validation preview, not a mutation. */
export interface PromoPreview {
  code: string;
  discountPaisa: number;
  discountPercent: number;
  minSubtotalPaisa: number;
  freeDelivery: boolean;
  description?: string | null;
  [key: string]: unknown;
}

/** Server-priced buyer checkout preview. Quote IDs are short-lived and buyer-bound. */
export interface CheckoutQuote {
  quoteId: string;
  expiresAt: string;
  storeId: string;
  itemCount: number;
  pricing: {
    subtotalPaisa: number;
    deliveryFeePaisa: number;
    appliedDeliveryFeePaisa: number;
    freeDeliveryAbovePaisa: number;
    freeDeliveryApplied: boolean;
    tipPaisa: number;
    promoCode: string | null;
    discountPaisa: number;
    surgeMultiplier: number;
    surgeFeePaisa: number;
    totalPaisa: number;
    lines: { productId: string; quantity: number; unitPricePaisa: number; lineTotalPaisa: number }[];
  };
}


/** Stage 19: saved product favorite. Stage 36: optional `name`. */
export interface FavoriteLine {
  productId: string;
  storeId: string;
  addedAt: string;
  /** Stage 36: catalog product name when resolved. */
  name?: string | null;
  [key: string]: unknown;
}

export interface FavoritesList {
  userId: string;
  items: FavoriteLine[];
  updatedAt: string;
  [key: string]: unknown;
}

export interface Notification {
  id: string;
  userId: string;
  type: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  createdAt: string;
  read: boolean;
  [key: string]: unknown;
}

/** Authenticated store-queue keyset page. The cursor is opaque to clients. */
export interface StoreOrdersPage {
  items: Order[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface FaltuApiClient {
  baseUrl: string;
  health: () => Promise<HealthResponse>;
    me: () => Promise<AuthUser>;
    updateMe: (input: { name?: string | null; email?: string | null }) => Promise<AuthUser>;
  listOrders: (opts?: {
    buyerId?: string;
    status?: string;
    /** Stage 52: 1–200 */
    limit?: number;
    /** Partner board scope — the selected outlets ("All Outlets"). */
    storeIds?: string[];
    /** Stage 58: skip N (0–10000) */
    offset?: number;
    /** Stage 87/139/201 */
    sort?:
      | 'created_asc'
      | 'created_desc'
      | 'total_asc'
      | 'total_desc'
      | 'updated_asc'
      | 'updated_desc'
      | 'status_asc'
      | 'status_desc'
      | 'buyerId_asc'
      | 'buyerId_desc'
      | 'storeId_asc'
      | 'storeId_desc'
      | 'status_asc'
      | 'status_desc';
    /** Stage 93 */
    minTotalPaisa?: number;
    maxTotalPaisa?: number;
    /** Stage 103 */
    storeId?: string;
    /** Stage 124 */
    since?: string;
    until?: string;
    /** Stage 149 */
    statusPrefix?: string;
    /** Stage 171 */
    updatedSince?: string;
    updatedUntil?: string;
    /** Stage 191 */
    storeIdPrefix?: string;
    /** Stage 211 */
    buyerIdPrefix?: string;
    /** Stage 221 */
    statusSuffix?: string;
    /** Stage 231 */
    storeIdSuffix?: string;
    /** Stage 241 */
    buyerIdSuffix?: string;
    /** Stage 251 */
    excludeStatus?: string;
    /** Stage 291 */
    excludeStatusPrefix?: string;
      /** Stage 311 */
    excludeStatusSuffix?: string;
      /** Stage 331 */
    excludeBuyerIdPrefix?: string;
    /** Stage 351 */
    excludeBuyerIdSuffix?: string;
    /** Stage 371 */
    excludeStatusContains?: string;
    /** Stage 431 */
    storeIdContains?: string;
    /** Stage 441 */
    buyerIdContains?: string;
    /** Stage 450 */
    statusContains?: string;
    /** Stage 451 */
    excludeStoreIdContains?: string;
    /** Stage 461 */
    excludeBuyerIdContains?: string;
    /** Stage 511 */
    excludeStoreId?: string;
    /** Stage 512 */
    excludeBuyerId?: string;
    /** Stage 513 */
    excludeStoreIdPrefix?: string;
    /** Stage 514 */
    excludeStoreIdSuffix?: string;
}) => Promise<Order[]>;
  /** Keyset-paged partner/store queue; retains listOrders array API for legacy callers. */
  listStoreOrderPage: (opts?: { limit?: number; cursor?: string }) => Promise<StoreOrdersPage>;
  getOrder: (id: string, opts?: { includeEvents?: boolean }) => Promise<Order & { events?: OrderEvent[] }>;
  getOrderEvents: (
    id: string,
    opts?: { limit?: number; offset?: number },
  ) => Promise<OrderEvent[]>;
  /** Stage 12 lite: status + events + role-aware actions. */
  getOrderTimeline: (id: string, opts?: { eventsLimit?: number }) => Promise<OrderTimeline>;
  /** Stage 33/38 lite: update delivery note (empty string clears; optional code). */
  updateOrderNote: (
    orderId: string,
    deliveryNote: string,
    opts?: { code?: string },
  ) => Promise<{
    orderId: string;
    status: string;
    deliveryNote: string | null;
    deliveryNoteCode?: string | null;
  }>;
  /** Stage 40 lite: post-delivery tip add-on (once; no PSP). */
  addOrderTip: (
    orderId: string,
    tipPaisa: number,
  ) => Promise<{ orderId: string; tipExtraPaisa: number }>;
  /** Stage 55 lite: replace post-delivery tip amount. */
  updateOrderTip: (
    orderId: string,
    tipPaisa: number,
  ) => Promise<{ orderId: string; tipExtraPaisa: number }>;
  /** Stage 56 lite: remove post-delivery tip. */
  deleteOrderTip: (orderId: string) => Promise<{ deleted: true; orderId: string }>;
  /** Stage 17 lite: rate delivered order (buyer, once). */
  rateOrder: (
    orderId: string,
    input: { stars: number; comment?: string },
  ) => Promise<OrderRating>;
  /** Stage 17 lite: get order rating. */
  getOrderRating: (orderId: string) => Promise<OrderRating>;
  /** Stage 37 lite: delete own rating (re-rate allowed). */
  deleteOrderRating: (orderId: string) => Promise<{ deleted: true; orderId: string }>;
  /** Stage 51 lite: edit existing rating. */
  updateOrderRating: (
    orderId: string,
    input: { stars: number; comment?: string },
  ) => Promise<OrderRating>;
  createOrder: (
    input: CreateOrderInput,
    opts?: { idempotencyKey?: string },
  ) => Promise<Order>;
  transitionOrderStatus: (
    id: string,
    status: string,
    opts?: { reason?: string; prepMinutes?: number; handoverCode?: string },
  ) => Promise<Order>;
  /** Store-side pickup handover code issuance (partner/manager/kitchen/picker/packer/admin). */
  issuePickupHandover: (orderId: string) => Promise<PickupHandover>;
  /**
   * Merchant refusal of a live order (ETERNAL_SPLIT Mode F). `productIds` is
   * required for `IOOS` and must name lines of the order — those items stop
   * being listed afterwards.
   */
  merchantRejectOrder: (
    id: string,
    body: {
      code: 'IOOS' | 'KITCHEN_CLOSED' | 'TOO_BUSY' | 'OTHER';
      reason?: string;
      productIds?: string[];
    },
  ) => Promise<Order>;
  /** Merchant answers a parked buyer cancel (ETERNAL_SPLIT Mode F). */
  decideMerchantCancel: (
    id: string,
    decision: 'confirm' | 'deny',
  ) => Promise<Order>;
  getOrderPicklist: (orderId: string) => Promise<OrderPicklistResponse>;
  /** PATCH returns the updated server picklist; callers should not issue a redundant GET. */
  setPickItemPickedQty: (orderId: string, productId: string, pickedQty: number, reason?: 'DAMAGED' | 'EXPIRED' | 'NOT_STOCKED') => Promise<OrderPicklistResponse>;
  /** Substitution V1: picker swaps an out-of-stock item during PICKING. */
  substituteOrderItem: (
    orderId: string,
    body: { productId: string; substituteProductId: string },
  ) => Promise<Order & { substitutionDeltaPaisa: number }>;
  /**
   * Substitution V2: server-ranked replacement candidates for an item while
   * PICKING. Same-store guard + price cap applied server-side; the picker UI
   * renders this list rather than ranking locally.
   */
  suggestSubstituteCandidates: (
    orderId: string,
    productId: string,
  ) => Promise<
    {
      productId: string;
      pricePaisa: number;
      category: string | null;
      name?: string | null;
      acceptanceRate: number;
      score: number;
    }[]
  >;
  /** Stage 4 lite: add items within 5 min of PAYMENT_CONFIRMED. */
  addOrderItems: (
    orderId: string,
    items: { productId: string; quantity: number }[],
    opts: { idempotencyKey: string },
  ) => Promise<Order & {
    addItemsWindowMsRemaining?: number;
    addItemsExpiresAt?: string;
    paymentAmountPaisa?: number | null;
    addedPaisa?: number;
  }>;
  /** Stage 6 lite: ops complete return (restock). */
  completeOrderReturn: (orderId: string) => Promise<
    Order & {
      refund?: {
        paymentId: string;
        paymentStatus: string;
        amountPaisa: number;
      } | null;
    }
  >;
  /** Stage 10 lite: cancel pre-delivery + optional auto-refund. */
  cancelOrder: (
    orderId: string,
    opts?: { reason?: string; code?: string; caseId?: string },
  ) => Promise<
    Order & {
      refund?: {
        paymentId: string;
        paymentStatus: string;
        amountPaisa: number;
        ledgerStatus?: 'PENDING' | 'FAILED' | 'PROCESSED' | null;
      } | null;
      /** Stage 29 display string */
      cancelReason?: string | null;
      /** Stage 31 structured code */
      cancelCode?: string | null;
    }
  >;
  /** Stage 11 lite: ops settle RETURNED/REFUNDED → SETTLED. */
  settleOrder: (orderId: string) => Promise<Order>;
  getPaymentMethods: () => Promise<PaymentMethods>;
  createPaymentCheckout: (
    orderId: string,
    opts?: { amountPaisa?: number; provider?: string; idempotencyKey?: string },
  ) => Promise<Payment>;
  getPayment: (id: string) => Promise<Payment>;
  getPaymentByOrder: (orderId: string) => Promise<Payment>;
  listPayments: (opts?: {
    status?: string;
    limit?: number;
    offset?: number;
    provider?: string;
    sort?:
      | 'created_asc'
      | 'created_desc'
      | 'amount_asc'
      | 'amount_desc'
      | 'status_asc'
      | 'status_desc'
      | 'provider_asc'
      | 'provider_desc'
      | 'userId_asc'
      | 'userId_desc'
      | 'orderId_asc'
      | 'orderId_desc'
      | 'gatewayTxId_asc'
      | 'gatewayTxId_desc';
    minAmountPaisa?: number;
    maxAmountPaisa?: number;
    userId?: string;
    /** Stage 131 */
    since?: string;
    until?: string;
    /** Stage 141 */
    orderId?: string;
    /** Stage 159 */
    providerPrefix?: string;
    /** Stage 168 */
    hasGatewayTx?: boolean;
    /** Stage 172 */
    statusPrefix?: string;
    /** Stage 188 */
    orderIdPrefix?: string;
    /** Stage 192 */
    userIdPrefix?: string;
    /** Stage 202 */
    gatewayTxIdPrefix?: string;
    /** Stage 212 */
    providerSuffix?: string;
    /** Stage 222 */
    statusSuffix?: string;
    /** Stage 232 */
    updatedSince?: string;
    updatedUntil?: string;
    /** Stage 242 */
    userIdSuffix?: string;
    /** Stage 252 */
    orderIdSuffix?: string;
    /** Stage 261 */
    excludeStatus?: string;
    /** Stage 262 */
    gatewayTxIdSuffix?: string;
    /** Stage 272 */
    excludeProvider?: string;
    /** Stage 292 */
    excludeProviderPrefix?: string;
    /** Stage 302 */
    excludeStatusPrefix?: string;
      /** Stage 312 */
    excludeProviderSuffix?: string;
    /** Stage 322 */
    excludeUserId?: string;
      /** Stage 332 */
    excludeOrderIdPrefix?: string;
    /** Stage 342 */
    excludeGatewayTxIdPrefix?: string;
    /** Stage 352 */
    excludeOrderIdSuffix?: string;
    /** Stage 362 */
    excludeGatewayTxIdSuffix?: string;
    /** Stage 372 */
    excludeProviderContains?: string;
    /** Stage 381 */
    excludeOrderIdContains?: string;
    /** Stage 382 */
    excludeUserIdPrefix?: string;
    /** Stage 392 */
    excludeUserIdSuffix?: string;
    /** Stage 402 */
    excludeUserIdContains?: string;
    /** Stage 421 */
    excludeGatewayTxIdContains?: string;
    /** Stage 432 */
    providerContains?: string;
    /** Stage 442 */
    orderIdContains?: string;
    /** Stage 442 */
    userIdContains?: string;
    /** Stage 442 */
    gatewayTxIdContains?: string;
    /** Stage 462 */
    statusContains?: string;
    /** Stage 515 */
    excludeOrderId?: string;
    /** Stage 471 */
    excludeStatusContains?: string;
    /** Stage 488 */
    excludeStatusSuffix?: string;
}) => Promise<Payment[]>;
  confirmPayment: (id: string, gatewayTxId: string) => Promise<Payment>;
  /** Stage 1 ledger refund (admin/support) — support callers must link a refund-intent case. */
  refundPayment: (id: string, opts?: { caseId?: string }) => Promise<Payment>;
  /** Pure-rule refund advice for support tooling. */
  getRefundAdvice: (id: string, reason?: string) => Promise<{
    score: number;
    verdict: string;
    triggeredRules: string[];
  }>;
  /** Stage 1 webhook sim — requires `x-webhook-secret` matching server env. */
  confirmPaymentWebhook: (
    paymentId: string,
    gatewayTxId: string,
    webhookSecret: string,
  ) => Promise<Payment>;
  getInventory: (storeId: string, productId: string) => Promise<InventoryLevel>;
  listStoreInventory: (storeId: string, opts?: { limit?: number; productIds?: string[] }) => Promise<InventoryLevel[]>;
  getStoreInventorySummary: (storeId: string, opts?: { lowThreshold?: number }) => Promise<{ storeId: string; totalProducts: number; outCount: number; lowCount: number }>;  restockInventory: (storeId: string, productId: string, quantity: number, opts?: { idempotencyKey?: string }) => Promise<InventoryLevel>;
  listInventoryAdjustments: (storeId: string, opts?: { limit?: number }) => Promise<InventoryAdjustment[]>;
  reconcileStore: (storeId: string) => Promise<ReconciliationReport>;
  postInventoryCount: (
    storeId: string,
    lines: { productId: string; countedQty: number }[],
    opts?: { idempotencyKey?: string; reason?: string },
  ) => Promise<{ counted: number }>;
  listStoreProducts: (
    storeId: string,
    opts?: {
      /** Partner menu read: include 86'd (`listed=false`) rows. Partner/manager/admin, own store only. */
      includeUnlisted?: boolean;
      q?: string;
      category?: string;
      /** Stage 122 */
      categoryPrefix?: string;
      /** Stage 200 */
      categorySuffix?: string;
      /** Stage 140 */
      namePrefix?: string;
      /** Stage 210 */
      nameSuffix?: string;
      /** Stage 230 */
      descriptionPrefix?: string;
      /** Stage 249 */
      descriptionSuffix?: string;
      /** Stage 269 */
      productIdPrefix?: string;
      /** Stage 288 */
      productIdSuffix?: string;
      /** Stage 308 */
      excludeCategory?: string;
      /** Stage 160 */
      hasCategory?: boolean;
      /** Stage 190 */
      hasDescription?: boolean;
      inStock?: boolean;
      sort?: string;
      limit?: number;
      offset?: number;
      minPricePaisa?: number;
      maxPricePaisa?: number;
          /** Stage 328 */
      excludeNamePrefix?: string;
          /** Stage 348 */
      excludeNameSuffix?: string;
      /** Stage 368 */
      excludeCategoryPrefix?: string;
      /** Stage 388 */
      excludeCategorySuffix?: string;
      /** Stage 408 */
      excludeCategoryContains?: string;
      /** Stage 428 */
      nameContains?: string;
      /** Stage 428 */
      categoryContains?: string;
      /** Stage 448 */
      descriptionContains?: string;
      /** Stage 448 */
      excludeNameContains?: string;
      /** Stage 463 */
      excludeDescriptionContains?: string;
      /** Stage 464 */
      description?: string;
      /** Stage 474 */
      excludeDescriptionPrefix?: string;
      /** Stage 475 */
      excludeDescriptionSuffix?: string;
      /** Stage 490 */
      productId?: string;
      /** Pack-size variant group — returns every sibling row. */
      variantGroupId?: string;
      /** Stage 521 */
      excludeDescription?: string;
}) => Promise<StoreProduct[]>;
  /** Authoritative single product — PDP deep link / cold start / revalidation. */
  getProduct: (productId: string) => Promise<StoreProduct>;
  /** Partner catalog write — POST /stores/:storeId/products. */
  createStoreProduct: (
    storeId: string,
    input: {
      name: string;
      pricePaisa: number;
      description?: string | null;
      category?: string | null;
      veg?: boolean | null;
      mrpPaisa?: number | null;
      images?: string[];
    },
  ) => Promise<StoreProduct>;
  /** Partner catalog write — PATCH /products/:productId. */
  patchProduct: (
    productId: string,
    input: {
      name?: string;
      pricePaisa?: number;
      description?: string | null;
      category?: string | null;
      imageUrl?: string | null;
      /** false = 86 the item (hidden from buyers). */
      listed?: boolean;
      veg?: boolean | null;
      mrpPaisa?: number | null;
      images?: string[];
      /** Zomato dish detail: nutrition per serving (Phase 3). */
      nutritionalInfo?: Record<string, unknown> | null;
      meatType?: string | null;
      servingInfo?: string | null;
      gstRate?: number | null;
      spiceLevel?: string | null;
    },
  ) => Promise<StoreProduct>;
  listStoreRecommendations: (
    storeId: string,
    opts?: { productId?: string; limit?: number },
  ) => Promise<StoreProduct[]>;
  getHomeFeed: () => Promise<{
    sections: {
      id: string;
      type: string;
      title: string;
      emoji: string;
      items: {
        id: string;
        name: string;
        imageUrl: string | null;
        rating: number | null;
        ratingCount: number;
        cuisine: string | null;
        etaMinutes: number;
        priceLevel: number;
        tags: string[];
      }[];
    }[];
    banners: {
      id: string;
      title: string;
      subtitle: string;
      gradient: string;
      cta: string;
      target: string;
    }[];
    updatedAt: string;
  }>;
  listStores: (opts?: {
    q?: string;
    limit?: number;
    offset?: number;
    minRating?: number;
    /** Stage 126/150 */
    sort?: 'name_asc' | 'name_desc' | 'rating_asc' | 'rating_desc';
    /** Stage 169 */
    hasRating?: boolean;
    /** Stage 180 */
    hasLocation?: boolean;
    /** Stage 189 */
    namePrefix?: string;
    /** Stage 209 */
    locationPrefix?: string;
    /** Stage 250 */
    maxRating?: number;
    /** Stage 270 */
    locationSuffix?: string;
    /** Stage 289 */
    nameSuffix?: string;
    /** Stage 309 */
    name?: string;
      /** Stage 329 */
    excludeNamePrefix?: string;
      /** Stage 349 */
    excludeNameSuffix?: string;
    /** Stage 369 */
    excludeLocationPrefix?: string;
    /** Stage 389 */
    excludeLocationSuffix?: string;
    /** Stage 409 */
    excludeLocationContains?: string;
    /** Stage 429 */
    nameContains?: string;
    /** Stage 429 */
    locationContains?: string;
    /** Stage 449 */
    excludeNameContains?: string;
    /** Stage 506 */
    location?: string;
    /** Stage 517 */
    excludeLocation?: string;
}) => Promise<Store[]>;
  getStore: (storeId: string) => Promise<Store>;
  /** Partner feedback: store rating aggregate + recent order ratings; `stars` filter or `q` text search. */
  listStoreRatings: (
    storeId: string,
    limit?: number,
    query?: StoreRatingsQuery,
  ) => Promise<StoreRatingsResponse>;
  /** Zomato parity: merchant reply to one order rating (stored against the rating). */
  replyStoreRating: (
    storeId: string,
    orderId: string,
    reply: string,
  ) => Promise<StoreOrderRating>;
  /** Partner Owner's Hub: trailing-window sales/orders + today by hour. */
  getStoreReport: (storeId: string, days?: number) => Promise<StoreReport>;
  /** Swiggy "All Outlets" business card: one report across the selected outlets. */
  getBusinessReport: (opts?: { days?: number; storeIds?: string[] }) => Promise<BusinessReport>;
  /** Zomato parity: real per-buyer order counts for the ticket list (ordinals). */
  customerOrderCounts: (storeId: string, buyerIds: string[]) => Promise<Record<string, number>>;
  /** Zomato Spark parity: partner console assistant (grounded facts; LLM-glossed when enabled). */
  sparkAsk: (
    storeId: string,
    question: string,
  ) => Promise<{
    answer: string;
    source: string;
    facts?: Record<string, unknown>;
  }>;
  setStoreOpen: (storeId: string, isOpen: boolean) => Promise<Store>;
  setStoreIntake: (storeId: string, mode: string, resumeAt?: string | null) => Promise<Store>;
  scanStoreBarcode: (storeId: string, barcode: string) => Promise<StoreProduct>;
  listMyStores: () => Promise<{
    stores: { id: string; name: string; isOpen: boolean; intakeMode: string; approvedAt: string | null; location: string | null }[];
  }>;
  /** Partner onboarding: stage the restaurant + send the OTP (Swiggy owner app). */
  registerPartner: (input: {
    name: string;
    phone: string;
    restaurantName: string;
    location?: string;
    cuisine?: string;
  }) => Promise<{
    ok: boolean;
    otpLength: number;
    expiresIn: number;
    resendAfter: number;
    remainingAttempts: number;
  }>;
  switchStore: (storeId: string) => Promise<{ token?: string; storeId: string; storeName: string }>;
  /** Search envelope — Stage 35/63/71/75/88: inStock, sort, limit, offset, price. */
  searchCatalog: (
    storeId: string,
    opts?: {
      q?: string;
      category?: string;
      /** Stage 122 */
      categoryPrefix?: string;
      /** Stage 200 */
      categorySuffix?: string;
      /** Stage 140 */
      namePrefix?: string;
      /** Stage 210 */
      nameSuffix?: string;
      /** Stage 230 */
      descriptionPrefix?: string;
      /** Stage 249 */
      descriptionSuffix?: string;
      /** Stage 269 */
      productIdPrefix?: string;
      /** Stage 288 */
      productIdSuffix?: string;
      /** Stage 308 */
      excludeCategory?: string;
      /** Stage 160 */
      hasCategory?: boolean;
      /** Stage 190 */
      hasDescription?: boolean;
      inStock?: boolean;
      sort?: string;
      limit?: number;
      offset?: number;
      minPricePaisa?: number;
      maxPricePaisa?: number;
          /** Stage 328 */
      excludeNamePrefix?: string;
          /** Stage 348 */
      excludeNameSuffix?: string;
      /** Stage 368 */
      excludeCategoryPrefix?: string;
      /** Stage 388 */
      excludeCategorySuffix?: string;
      /** Stage 408 */
      excludeCategoryContains?: string;
      /** Stage 428 */
      nameContains?: string;
      /** Stage 428 */
      categoryContains?: string;
      /** Stage 448 */
      descriptionContains?: string;
      /** Stage 448 */
      excludeNameContains?: string;
      /** Stage 463 */
      excludeDescriptionContains?: string;
      /** Stage 464 */
      description?: string;
      /** Stage 474 */
      excludeDescriptionPrefix?: string;
      /** Stage 475 */
      excludeDescriptionSuffix?: string;
      /** Stage 490 */
      productId?: string;
      /** Exact brand (case-insensitive). */
      brand?: string;
}) => Promise<CatalogSearchResult>;
  /** Cross-store search — mode scopes store pool (food = cuisine, grocery = null). */
  searchGlobal: (opts?: {
    q?: string;
    mode?: 'food' | 'grocery';
    category?: string;
    brand?: string;
    inStock?: boolean;
    /** relevance (default) | name | price_asc | price_desc */
    sort?: string;
    minPricePaisa?: number;
    maxPricePaisa?: number;
    limit?: number;
    offset?: number;
  }) => Promise<CatalogGlobalSearchResult>;
  getCart: (opts?: {
    includeMeta?: boolean;
    /** Stage 125 */
    includeStock?: boolean;
  }) => Promise<
    Cart & {
      lineCount?: number;
      itemCount?: number;
      stock?: unknown;
    }
  >;
  /** Stage 27/49: saved delivery pin (+ optional label). */
  getDeliveryPin: () => Promise<{
    userId: string;
    lat: number;
    lng: number;
    citySlug: string | null;
    label?: string | null;
    updatedAt: string;
  }>;
  setDeliveryPin: (input: {
    lat: number;
    lng: number;
    citySlug?: string;
    label?: string | null;
  }) => Promise<{
    userId: string;
    lat: number;
    lng: number;
    citySlug: string | null;
    label?: string | null;
    updatedAt: string;
  }>;
  clearDeliveryPin: () => Promise<{ cleared: true }>;
  /** Stage 54: multi-address pin book. */
  listDeliveryPins: (opts?: {
    sort?: 'label_asc' | 'label_desc' | 'updated_desc' | 'citySlug_asc' | 'citySlug_desc';
    citySlug?: string;
    /** Stage 143 */
    limit?: number;
    /** Stage 153 */
    offset?: number;
    /** Stage 163 */
    labelPrefix?: string;
    /** Stage 183 */
    hasLabel?: boolean;
    /** Stage 204 */
    citySlugPrefix?: string;
    /** Stage 224 */
    labelSuffix?: string;
    /** Stage 244 */
    citySlugSuffix?: string;
    /** Stage 283 */
    hasCitySlug?: boolean;
    /** Stage 303 */
    excludeCitySlug?: string;
      /** Stage 323 */
    excludeLabelPrefix?: string;
      /** Stage 343 */
    excludeLabelSuffix?: string;
    /** Stage 363 */
    excludeCitySlugPrefix?: string;
    /** Stage 383 */
    excludeCitySlugSuffix?: string;
    /** Stage 403 */
    excludeLabelContains?: string;
    /** Stage 423 */
    labelContains?: string;
    /** Stage 423 */
    citySlugContains?: string;
    /** Stage 443 */
    excludeCitySlugContains?: string;
}) => Promise<{
    userId: string;
    items: {
      id: string;
      lat: number;
      lng: number;
      citySlug: string | null;
      label: string | null;
      updatedAt: string;
    }[];
    updatedAt: string;
  }>;
  addDeliveryPin: (input: {
    lat: number;
    lng: number;
    citySlug?: string;
    label?: string | null;
  }) => Promise<{
    userId: string;
    items: {
      id: string;
      lat: number;
      lng: number;
      citySlug: string | null;
      label: string | null;
      updatedAt: string;
    }[];
    updatedAt: string;
  }>;
  removeDeliveryPin: (addressId: string) => Promise<{
    userId: string;
    items: {
      id: string;
      lat: number;
      lng: number;
      citySlug: string | null;
      label: string | null;
      updatedAt: string;
    }[];
    updatedAt: string;
  }>;
  /** Stage 68: clear entire address book. */
  clearDeliveryPins: () => Promise<{
    userId: string;
    items: {
      id: string;
      lat: number;
      lng: number;
      citySlug: string | null;
      label: string | null;
      updatedAt: string;
    }[];
    updatedAt: string;
  }>;
  /** Stage 57: patch saved address fields. */
  updateDeliveryPin: (
    addressId: string,
    input: {
      lat?: number;
      lng?: number;
      citySlug?: string | null;
      label?: string | null;
    },
  ) => Promise<{
    userId: string;
    items: {
      id: string;
      lat: number;
      lng: number;
      citySlug: string | null;
      label: string | null;
      updatedAt: string;
    }[];
    updatedAt: string;
  }>;
  useDeliveryPin: (addressId: string) => Promise<{
    pin: {
      userId: string;
      lat: number;
      lng: number;
      citySlug: string | null;
      label?: string | null;
      updatedAt: string;
    };
    book: {
      userId: string;
      items: {
        id: string;
        lat: number;
        lng: number;
        citySlug: string | null;
        label: string | null;
        updatedAt: string;
      }[];
      updatedAt: string;
    };
  }>;
  /** Stage 25: AVAILABLE stock vs cart lines. */
  checkCartStock: (opts?: { shortOnly?: boolean }) => Promise<{
    ok: boolean;
    storeId: string | null;
    lines: {
      productId: string;
      quantity: number;
      available: number;
      ok: boolean;
    }[];
  }>;
  /** Stage 50: bulk set cart line quantities. */
  setCartItemQuantities: (
    items: { productId: string; quantity: number }[],
  ) => Promise<Cart>;
  /** Stage 26: reduce cart qtys to AVAILABLE stock. */
  trimCartStock: () => Promise<{
    cart: Cart;
    trimmed: number;
    removed: number;
    stock: {
      ok: boolean;
      storeId: string | null;
      lines: {
        productId: string;
        quantity: number;
        available: number;
        ok: boolean;
      }[];
    };
  }>;
  replaceCart: (
    storeId: string,
    items: { productId: string; quantity: number }[],
  ) => Promise<Cart>;
  addCartItem: (
    storeId: string,
    productId: string,
    quantity?: number,
    /** Zomato parity: per-line add-ons/customizations (already a contract field). */
    customizations?: { name: string; value: string; pricePaisa?: number }[],
    idempotencyKey?: string,
  ) => Promise<Cart>;
  /** Stage 22: set absolute line qty (0 removes). */
  setCartItemQuantity: (productId: string, quantity: number) => Promise<Cart>;
  removeCartItem: (productId: string) => Promise<Cart>;
  clearCart: () => Promise<Cart>;
  /**
   * Preview a promo against the current cart (`POST /cart/apply-promo`).
   * Validation-only: the discount is applied for real at checkout.
   */
  applyPromo: (code: string) => Promise<PromoPreview>;
  /** Stage 19/47: buyer favorites; optional store filter. */
  listFavorites: (opts?: {
    storeId?: string;
    limit?: number;
    offset?: number;
    q?: string;
    sort?:
      | 'newest'
      | 'productId_asc'
      | 'productId_desc'
      | 'storeId_asc'
      | 'storeId_desc'
      | 'addedAt_asc'
      | 'addedAt_desc';
    /** Stage 151 */
    productIdPrefix?: string;
    /** Stage 274 */
    productId?: string;
    /** Stage 254 */
    productIdSuffix?: string;
    /** Stage 294 */
    excludeProductId?: string;
    /** Stage 174 */
    storeIdPrefix?: string;
    /** Stage 234 */
    storeIdSuffix?: string;
      /** Stage 314 */
    excludeStoreId?: string;
      /** Stage 334 */
    excludeStoreIdPrefix?: string;
    /** Stage 354 */
    excludeStoreIdSuffix?: string;
    /** Stage 374 */
    excludeStoreIdContains?: string;
    /** Stage 394 */
    excludeProductIdContains?: string;
    /** Stage 414 */
    productIdContains?: string;
    /** Stage 434 */
    storeIdContains?: string;
    /** Stage 472 */
    excludeProductIdPrefix?: string;
    /** Stage 473 */
    excludeProductIdSuffix?: string;
}) => Promise<FavoritesList>;
  addFavorite: (storeId: string, productId: string) => Promise<FavoritesList>;
  removeFavorite: (productId: string) => Promise<FavoritesList>;
  /** Stage 30: clear all favorites. */
  clearFavorites: () => Promise<FavoritesList & { cleared: number }>;
  /** Stage 23/42/45/48: copy favorites into cart; clear, storeId, quantity. */
  favoritesToCart: (
    productIdOrOpts?:
      | string
      | {
          productId?: string;
          clear?: boolean;
          storeId?: string;
          quantity?: number;
        },
  ) => Promise<{
    cart: Cart;
    added: number;
    storeId: string;
    skipped: number;
    cleared?: number;
  }>;
  quoteCartCheckout: (opts?: {
    citySlug?: string;
    lat?: number;
    lng?: number;
    tipPaisa?: number;
    promoCode?: string;
    deliveryNote?: string;
    deliveryNoteCode?: string;
    cookingInstructions?: string;
    noCutlery?: boolean;
    paymentMethod?: 'PREPAID' | 'COD';
  }) => Promise<CheckoutQuote>;
  checkoutCart: (opts: {
    citySlug?: string;
    /** Stage 8 lite — pin for serviceability gate */
    lat?: number;
    lng?: number;
    /** Stage 14 lite — rider tip (paisa) */
    tipPaisa?: number;
    /** Stage 15 promo code */
    promoCode?: string;
    /** Stage 20 lite — delivery instruction */
    deliveryNote?: string;
    /** Stage 38 structured note type */
    deliveryNoteCode?: string;
    /** Zomato parity: buyer kitchen instructions (≤500). */
    cookingInstructions?: string;
    /** Zomato parity: "don't send cutlery". */
    noCutlery?: boolean;
    /** COD = pay at delivery (order confirms without a PSP capture). */
    paymentMethod?: 'PREPAID' | 'COD';
    /** Required short-lived server quote; revalidated before order creation. */
    quoteId: string;
    signal?: AbortSignal;
  }) => Promise<{
    order: {
      id: string;
      status: string;
      totalPaisa: number;
      deliveryNote?: string | null;
      deliveryNoteCode?: string | null;
    };
    cart: Cart;
    pricing?: {
      citySlug: string | null;
      deliveryFeePaisa: number;
      freeDeliveryAbovePaisa: number;
      subtotalPaisa: number;
      appliedDeliveryFeePaisa: number;
      freeDeliveryApplied: boolean;
      /** Stage 46 */
      stockTrimmed?: number;
      stockRemoved?: number;
      tipPaisa?: number;
      promoCode?: string | null;
      discountPaisa?: number;
      /** Stage 28: coords/city came from saved pin */
      pinApplied?: boolean;
      lat?: number | null;
      lng?: number | null;
    };
  }>;
  listPromos: (opts?: {
    includeDisabled?: boolean;
    q?: string;
    kind?: string;
    limit?: number;
    offset?: number;
    /** Stage 134 */
    sort?: 'code_asc' | 'code_desc' | 'kind_asc' | 'kind_desc';
    /** Stage 144 */
    minDiscountPaisa?: number;
    /** Stage 154 */
    maxDiscountPaisa?: number;
    /** Stage 164 */
    minDiscountPercent?: number;
    /** Stage 175 */
    codePrefix?: string;
    /** Stage 184 */
    maxDiscountPercent?: number;
    /** Stage 205 */
    codeSuffix?: string;
    /** Stage 225 */
    hasPercentDiscount?: boolean;
    /** Stage 245 */
    hasFixedDiscount?: boolean;
    /** Stage 284 */
    excludeKind?: string;
    /** Stage 304 */
    kindPrefix?: string;
      /** Stage 324 */
    excludeCodePrefix?: string;
      /** Stage 344 */
    excludeCodeSuffix?: string;
    /** Stage 364 */
    excludeKindPrefix?: string;
    /** Stage 384 */
    excludeKindSuffix?: string;
    /** Stage 404 */
    excludeCodeContains?: string;
    /** Stage 424 */
    codeContains?: string;
    /** Stage 424 */
    kindContains?: string;
    /** Stage 444 */
    descriptionContains?: string;
    /** Stage 482 */
    description?: string;
}) => Promise<PromoCode[]>;
  getPromo: (code: string) => Promise<PromoCode>;
  /** Admin only — patch Redis overlay for a known promo. */
  updatePromo: (
    code: string,
    patch: {
      enabled?: boolean;
      description?: string;
      discountPaisa?: number;
      discountPercent?: number;
      minSubtotalPaisa?: number;
      kind?: string;
    },
  ) => Promise<PromoCode>;
  /** Stage 3 lite: fill cart from past order (default last DELIVERED). */
  reorderCart: (orderId?: string) => Promise<{ cart: Cart; sourceOrderId: string }>;
  /** Security Center: enumerate own sessions (SessionManager). */
  listSessions: () => Promise<
    {
      sessionId: string;
      userId: string;
      role: string;
      deviceType: string;
      deviceId: string;
      createdAt: string;
      lastActiveAt: string;
      expiresAt: string;
      revoked: boolean;
    }[]
  >;
  /** Security Center: revoke one session. */
  revokeSession: (sessionId: string) => Promise<void>;
  /** Play/DPDP account self-deletion: anonymizes contact data, keeps order history for retention. */
  deleteAccount: () => Promise<{ ok: boolean }>;
  /** Security Center: list own passkeys. */
  listCredentials: () => Promise<
    { credentialId: string; userId: string; counter: number; createdAt: string }[]
  >;
  /** Security Center: delete one passkey. */
  deleteCredential: (credentialId: string) => Promise<void>;
  /** Security Center: login history (risk engine auth events). */
  loginHistory: () => Promise<{ deviceId: string; ip: string; at: string; lat?: number; lng?: number }[]>;
  /** Gourmet curated section. */
  gourmetSection: () => Promise<
    { id: string; name: string; pricePaisa: number; rank: number; badge: string; premium: boolean }[]
  >;
  /** AI shopping assistant plan (multi-turn: pass `prior` to refine a previous plan). */
  assistantPlan: (
    query: string,
    budgetPaisa: number,
    vegOnly?: boolean,
    prior?: { query?: string; lines?: { productId: string; quantity: number }[] },
    storeId?: string,
  ) => Promise<{
    lines: { productId: string; quantity: number }[];
    totalPaisa: number;
    abortedStage?: string;
    stages: { name: string; kind: 'llm' | 'deterministic'; ms: number; timedOut?: boolean }[];
  }>;
  /** Supplier: my supply orders. */
  listSupplyOrders: () => Promise<
    {
      id: string;
      supplierId: string;
      storeId: string;
      status: string;
      grossPaisa: number;
      commissionPaisa: number;
      netPaisa: number;
      createdAt: string;
    }[]
  >;
  /** Supplier: accept/reject/fulfill a supply order. */
  transitionSupplyOrder: (id: string, to: 'ACCEPTED' | 'REJECTED' | 'FULFILLED') => Promise<unknown>;
  /** Supplier (ETERNAL_SPLIT supply): replenishment requests. */
  listReplenishments: (opts?: { storeId?: string; status?: 'OPEN' | 'RECEIVED' | 'CANCELLED' }) => Promise<ReplenishmentRecord[]>;
  /** Supplier (ETERNAL_SPLIT supply): raise a replenishment request. */
  createReplenishment: (input: {
    storeId: string;
    productId: string;
    quantity: number;
  }) => Promise<{ replenishment: { id: string } }>;
  /** Supplier (ETERNAL_SPLIT supply): receive goods — the only stock writer. */
  receiveReplenishment: (input: {
    requestId: string;
    quantity: number;
    coldChain?: boolean;
    /** Stable client-generated idempotency key; reuse unchanged on every retry. */
    receiptId: string;
  }) => Promise<{
    receipt: {
      id: string;
      requestId: string;
      storeId: string;
      productId: string;
      quantity: number;
      coldChain: boolean;
      receivedAt: string;
    };
  }>;
  /** DR: failover controller status. */
  drStatus: () => Promise<{ state: string; failureStreak: number; reason?: string; replayOffset?: string }>;
  /** DR: manual tick. */
  drTick: () => Promise<{ state: string; failureStreak: number; reason?: string }>;
  /** Gourmet: curate a product into the section. */
  curateProduct: (productId: string, rank: number, badge?: string, pricePaisa?: number) => Promise<unknown>;
  /** Pharmacy: list pharmacies. */
  listPharmacies: () => Promise<{ id: string; name: string; license: string; status: string }[]>;
  /** Pharmacy: items of one pharmacy. */
  listPharmacyItems: (pharmacyId: string) => Promise<
    { id: string; name: string; pricePaisa: number; schedule: string; available: boolean }[]
  >;
  /** Pharmacy: submit a prescription (covers item ids). */
  submitPrescription: (issuedBy: string, expiresAt: string, coversItemIds: string[]) => Promise<unknown>;
  /** Pharmacy (ops/pharmacist): list all prescriptions. */
  listAllPrescriptions: () => Promise<
    { id: string; userId: string; issuedBy: string; status: string; coversItemIds: string[]; createdAt: string }[]
  >;
  /** Pharmacy (pharmacist): approve/reject a prescription. */
  reviewPrescription: (id: string, status: 'APPROVED' | 'REJECTED') => Promise<unknown>;
  /** Pharmacy: place an order (Rx-gated). */
  createPharmacyOrder: (
    pharmacyId: string,
    items: { itemId: string; quantity: number }[],
  ) => Promise<{ id: string; status: string; totalPaisa: number }>;
  /** Experiments: run the 7-agent loop. */
  runExperiment: (metric: string, baseline: number, variant: string, mdePct?: number) => Promise<{
    hypothesis: { metric: string; variant: string; expectedLiftPct: number; generatedBy: string };
    decision: { action: string; reasons: string[] };
  }>;
  /** Supplier: my settlement statements. */
  listSupplierStatements: () => Promise<
    {
      id: string;
      cycleStart: string;
      cycleEnd: string;
      grossPaisa: number;
      commissionPaisa: number;
      deductionsPaisa: number;
      netPaisa: number;
      status: string;
    }[]
  >;
  /** Roadmap 2.5 — AI reorder: best candidate among recent orders, one tap. */
  reorderBest: () => Promise<{
    cart: Cart;
    sourceOrderId: string;
    candidate: {
      orderId: string;
      storeId: string;
      status: string;
      createdAt?: string;
      items: { productId: string; quantity: number }[];
    };
  }>;
  listCities: (opts?: {
    q?: string;
    limit?: number;
    offset?: number;
    maxSlaMinutes?: number;
    /** Stage 136 */
    minSlaMinutes?: number;
    /** Stage 130 */
    minRadiusKm?: number;
    maxRadiusKm?: number;
    /** Stage 146/246 */
    sort?:
      | 'name_asc'
      | 'name_desc'
      | 'sla_asc'
      | 'sla_desc'
      | 'radius_asc'
      | 'radius_desc'
      | 'fee_asc'
      | 'fee_desc'
      | 'slug_asc'
      | 'slug_desc'
      | 'currency_asc'
      | 'currency_desc'
      | 'timezone_asc'
      | 'timezone_desc'
      | 'freeDelivery_asc'
      | 'freeDelivery_desc';
    /** Stage 155 */
    hasDefaultStore?: boolean;
    /** Stage 165 */
    maxDeliveryFeePaisa?: number;
    /** Stage 176 */
    minDeliveryFeePaisa?: number;
    /** Stage 185 */
    maxFreeDeliveryAbovePaisa?: number;
    /** Stage 196 */
    minFreeDeliveryAbovePaisa?: number;
    /** Stage 206 */
    slugPrefix?: string;
    /** Stage 216 */
    namePrefix?: string;
    /** Stage 226 */
    slugSuffix?: string;
    /** Stage 236 */
    nameSuffix?: string;
    /** Stage 266 */
    hasFreeDelivery?: boolean;
    /** Stage 276 */
    timezone?: string;
    /** Stage 285 */
    currency?: string;
    /** Stage 296 */
    excludeTimezone?: string;
    /** Stage 305 */
    excludeCurrency?: string;
      /** Stage 316 */
    excludeSlugPrefix?: string;
    /** Stage 325 */
    excludeSlug?: string;
      /** Stage 336 */
    excludeSlugSuffix?: string;
    /** Stage 345 */
    excludeTimezonePrefix?: string;
    /** Stage 356 */
    excludeNamePrefix?: string;
    /** Stage 365 */
    excludeNameSuffix?: string;
    /** Stage 376 */
    excludeSlugContains?: string;
    /** Stage 385 */
    excludeTimezoneSuffix?: string;
    /** Stage 396 */
    excludeNameContains?: string;
    /** Stage 405 */
    excludeCurrencyPrefix?: string;
    /** Stage 416 */
    slugContains?: string;
    /** Stage 425 */
    nameContains?: string;
    /** Stage 430 */
    currencyContains?: string;
    /** Stage 436 */
    timezoneContains?: string;
    /** Stage 445 */
    excludeCurrencySuffix?: string;
    /** Stage 445 */
    excludeTimezoneContains?: string;
    /** Stage 465 */
    timezonePrefix?: string;
    /** Stage 466 */
    timezoneSuffix?: string;
    /** Stage 467 */
    currencyPrefix?: string;
    /** Stage 468 */
    currencySuffix?: string;
    /** Stage 489 */
    name?: string;
    /** Stage 518–520 */
    exactSlaMinutes?: number;
    exactRadiusKm?: number;
    exactDeliveryFeePaisa?: number;
    /** Stage 527 */
    slug?: string;
    /** Stage 495 */
    excludeName?: string;
    /** Stage 505 */
    exactFreeDeliveryAbovePaisa?: number;
}) => Promise<CityConfig[]>;
  getCity: (slug: string) => Promise<CityConfig>;
  /** Admin hot-update: whitelisted city fields → Redis overlay (effective immediately). */
  updateCity: (
    slug: string,
    patch: {
      deliveryFeePaisa?: number;
      freeDeliveryAbovePaisa?: number;
      slaMinutes?: number;
      openLocal?: string;
      closeLocal?: string;
      radiusKm?: number;
    },
  ) => Promise<CityConfig>;
  /** Stage 7 lite: haversine + open hours for lat/lng. */
  checkServiceability: (opts: {
    lat: number;
    lng: number;
    citySlug?: string;
    storeId?: string;
  }) => Promise<ServiceabilityResult>;
  listFlags: (opts?: {
    enabled?: boolean;
    q?: string;
    limit?: number;
    offset?: number;
    /** Stage 129 */
    killSwitch?: boolean;
    /** Stage 135/235 */
    sort?:
      | 'key_asc'
      | 'key_desc'
      | 'description_asc'
      | 'description_desc'
      | 'enabled_asc'
      | 'enabled_desc';
    /** Stage 145 */
    keyPrefix?: string;
    /** Stage 181 */
    keySuffix?: string;
    /** Stage 195 */
    descriptionPrefix?: string;
    /** Stage 215 */
    descriptionSuffix?: string;
    /** Stage 275 */
    key?: string;
    /** Stage 295 */
    excludeKey?: string;
      /** Stage 315 */
    excludeKeyPrefix?: string;
      /** Stage 335 */
    excludeKeySuffix?: string;
    /** Stage 355 */
    excludeKeyContains?: string;
    /** Stage 375 */
    excludeDescriptionContains?: string;
    /** Stage 395 */
    excludeDescriptionPrefix?: string;
    /** Stage 395 */
    excludeDescriptionSuffix?: string;
    /** Stage 415 */
    keyContains?: string;
    /** Stage 435 */
    descriptionContains?: string;
    /** Stage 455 */
    description?: string;
    /** Stage 516 */
    excludeDescription?: string;
}) => Promise<FeatureFlag[]>;
  getFlag: (key: string) => Promise<FeatureFlag>;
  /** Admin only — patch Redis overlay for a known flag. */
  updateFlag: (
    key: string,
    patch: { enabled?: boolean; killSwitch?: boolean },
  ) => Promise<FeatureFlag>;
  /** Stage 34/53/62: unreadOnly + type + offset. */
  listNotifications: (opts?: {
    limit?: number;
    unreadOnly?: boolean;
    type?: string;
    offset?: number;
    since?: string;
    until?: string;
    typePrefix?: string;
    /** Stage 138 */
    sort?:
      | 'created_asc'
      | 'created_desc'
      | 'type_asc'
      | 'type_desc'
      | 'title_asc'
      | 'title_desc'
      | 'body_asc'
      | 'body_desc';
    /** Stage 148 */
    q?: string;
    /** Stage 167 */
    readOnly?: boolean;
    /** Stage 187 */
    typeSuffix?: string;
    /** Stage 208 */
    titlePrefix?: string;
    /** Stage 220 */
    bodyPrefix?: string;
    /** Stage 229 */
    titleSuffix?: string;
    /** Stage 240 */
    bodySuffix?: string;
    /** Stage 280 */
    excludeType?: string;
    /** Stage 290 */
    excludeTypePrefix?: string;
    /** Stage 300 */
    excludeTypeSuffix?: string;
    /** Stage 310 */
    excludeTitlePrefix?: string;
      /** Stage 320 */
    excludeBodyPrefix?: string;
    /** Stage 330 */
    excludeBodySuffix?: string;
      /** Stage 340 */
    excludeTitleSuffix?: string;
    /** Stage 350 */
    excludeTypeContains?: string;
    /** Stage 360 */
    excludeTitleContains?: string;
    /** Stage 370 */
    excludeBodyContains?: string;
    /** Stage 380 */
    typeContains?: string;
    /** Stage 390 */
    titleContains?: string;
    /** Stage 400 */
    bodyContains?: string;
    /** Stage 410 */
    status?: string;
    /** Stage 420 */
    excludeStatus?: string;
    /** Stage 440 */
    statusContains?: string;
    /** Stage 476 */
    excludeStatusContains?: string;
    /** Stage 486 */
    title?: string;
    /** Stage 487 */
    body?: string;
}) => Promise<Notification[]>;
  getNotification: (id: string) => Promise<Notification>;
  markNotificationRead: (id: string) => Promise<Notification>;
  /** Stage 60: mark unread. */
  markNotificationUnread: (id: string) => Promise<Notification>;
  /** Stage 59: delete notification. */
  deleteNotification: (id: string) => Promise<{ deleted: true; id: string }>;
  /** Stage 21/128: unread count for JWT subject (+ optional type filters). */
  getNotificationUnreadCount: (opts?: {
    type?: string;
    typePrefix?: string;
    /** Stage 158 */
    since?: string;
    /** Stage 179 */
    until?: string;
  }) => Promise<{ unread: number }>;
  /** Stage 21: mark all notifications read. */
  markAllNotificationsRead: () => Promise<{ updated: number }>;
  /** Stage 65: delete all notifications for caller. */
  clearAllNotifications: () => Promise<{ deleted: number }>;
  /** Notification preferences: channel toggles + quiet hours. */
  getNotificationPreferences: () => Promise<{ push: boolean; sms: boolean; email: boolean; quietStart: string | null; quietEnd: string | null }>;
  updateNotificationPreferences: (prefs: { channels?: { push?: boolean; sms?: boolean; email?: boolean }; quietStart?: string | null; quietEnd?: string | null }) => Promise<{ push: boolean; sms: boolean; email: boolean; quietStart: string | null; quietEnd: string | null }>;
  /** Register or atomically transfer this installation's FCM/APNs token to the caller. */
  registerDeviceToken: (token: string, platform?: string) => Promise<unknown>;
  /** Remove a device token owned by the caller; a transferred token is a no-op. */
  unregisterDeviceToken: (token: string) => Promise<{ deleted: number }>;
  listDispatchQueue: (opts?: {
    limit?: number;
    status?: string;
    offset?: number;
    /** Stage 147/237 */
    sort?: 'created_asc' | 'created_desc' | 'total_asc' | 'total_desc';
    /** Stage 177 */
    minTotalPaisa?: number;
    /** Stage 197 */
    maxTotalPaisa?: number;
    /** Stage 217 */
    storeIdPrefix?: string;
    /** Stage 248 */
    statusSuffix?: string;
    /** Stage 257 */
    storeIdSuffix?: string;
    /** Stage 268 */
    statusPrefix?: string;
    /** Stage 277 */
    excludeStatus?: string;
    /** Stage 307 */
    excludeStatusPrefix?: string;
    /** Stage 287 */
    buyerIdPrefix?: string;
    /** Stage 297 */
    buyerIdSuffix?: string;
      /** Stage 317 */
    excludeStatusSuffix?: string;
      /** Stage 337 */
    excludeBuyerIdPrefix?: string;
    /** Stage 347 */
    excludeBuyerIdSuffix?: string;
    /** Stage 357 */
    excludeStoreIdPrefix?: string;
    /** Stage 367 */
    excludeStoreIdSuffix?: string;
    /** Stage 377 */
    excludeStoreIdContains?: string;
    /** Stage 387 */
    excludeBuyerIdContains?: string;
    /** Stage 427 */
    excludeStatusContains?: string;
    /** Stage 437 */
    buyerIdContains?: string;
    /** Stage 447 */
    storeIdContains?: string;
    /** Stage 457 */
    statusContains?: string;
    /** Stage 522 */
    excludeStoreId?: string;
}) => Promise<DispatchQueueItem[]>;
  /** Rider active jobs (ASSIGNED | PICKED_UP | IN_TRANSIT). Admin may pass riderId. */
  listMyDispatchAssignments: (
    riderId?: string,
    opts?: {
      limit?: number;
      status?: string;
      /** Stage 127 */
      offset?: number;
      /** Stage 161 */
      sort?: 'created_asc' | 'created_desc' | 'storeId_asc' | 'storeId_desc';
      /** Stage 198 */
      storeId?: string;
      /** Stage 218 */
      minTotalPaisa?: number;
      /** Stage 228 */
      maxTotalPaisa?: number;
      /** Stage 247 */
      statusPrefix?: string;
      /** Stage 306 */
      statusSuffix?: string;
      /** Stage 267 */
      storeIdPrefix?: string;
      /** Stage 286 */
      storeIdSuffix?: string;
      /** Stage 326 */
      excludeStatus?: string;
          /** Stage 346 */
      excludeStatusPrefix?: string;
      /** Stage 366 */
      excludeStoreIdPrefix?: string;
      /** Stage 386 */
      excludeStoreIdSuffix?: string;
      /** Stage 406 */
      excludeStoreIdContains?: string;
      /** Stage 446 */
      storeIdContains?: string;
      /** Stage 479 */
      statusContains?: string;
      /** Stage 480 */
      excludeStatusContains?: string;
      /** Stage 523 */
      excludeBuyerId?: string;
      /** Stage 525 */
      buyerIdPrefix?: string;
      /** Stage 526 */
      buyerIdSuffix?: string;
      /** Stage 524 */
      buyerIdContains?: string;
},
  ) => Promise<DispatchQueueItem[]>;
  /** Ops: active load per seed-pool rider. */
  listDispatchLoads: (opts?: {
    limit?: number;
    minActive?: number;
    maxActive?: number;
    /** Stage 137 */
    withGps?: boolean;
    /** Stage 156/227 */
    sort?:
      | 'active_asc'
      | 'active_desc'
      | 'distance_asc'
      | 'distance_desc'
      | 'riderId_asc'
      | 'riderId_desc';
    /** Stage 166 */
    offset?: number;
    /** Stage 186 */
    maxDistanceKm?: number;
    /** Stage 207 */
    minDistanceKm?: number;
    /** Stage 238 */
    riderIdPrefix?: string;
    /** Stage 258 */
    riderIdSuffix?: string;
    /** Stage 298 */
    riderId?: string;
      /** Stage 318 */
    excludeRiderIdPrefix?: string;
      /** Stage 338 */
    excludeRiderIdSuffix?: string;
    /** Stage 358 */
    zeroActive?: boolean;
    /** Stage 378 */
    hasActive?: boolean;
    /** Stage 398 */
    withDistance?: boolean;
    /** Stage 418 */
    withoutDistance?: boolean;
    /** Stage 438 */
    zeroDistance?: boolean;
    /** Stage 458 */
    exactActive?: number;
    /** Stage 469 */
    exactDistanceKm?: number;
}) => Promise<RiderLoad[]>;
  /** Ops dashboard snapshot (REALTIME_OPS_DASHBOARD.md; admin). */
  /** Admin-only read surface. Returns at most 100 review metadata rows. */
  listModerationQueue: (status?: ModerationQueueStatus) => Promise<ModerationQueueItem[]>;
  getOpsMetrics: () => Promise<OpsMetrics>;
  /** SLA breach list — open actives stuck > 45 min, worst first (admin). */
  getOpsAlerts: () => Promise<{ slaBreaches: SlaBreach[]; moneyExceptions?: MoneyException[] }>;
  /** Rider GPS ping (self). */
  updateDispatchLocation: (
    lat: number,
    lng: number,
    vehicleType?: string,
    telemetry?: { at?: string; accuracy?: number; speed?: number; heading?: number; batteryLevel?: number },
  ) => Promise<RiderLocation>;
  getDispatchLocation: (riderId: string) => Promise<RiderLocation>;
  listDispatchLocations: (opts?: {
    limit?: number;
    /** Stage 121 */
    withGps?: boolean;
    /** Stage 157 */
    offset?: number;
    /** Stage 178/219 */
    sort?: 'updated_asc' | 'updated_desc' | 'riderId_asc' | 'riderId_desc';
    /** Stage 199 */
    riderIdPrefix?: string;
    /** Stage 279 */
    riderId?: string;
    /** Stage 299 */
    riderIdSuffix?: string;
    /** Stage 239 */
    updatedSince?: string;
    /** Stage 259 */
    updatedUntil?: string;
      /** Stage 319 */
    excludeRiderId?: string;
      /** Stage 339 */
    excludeRiderIdSuffix?: string;
    /** Stage 359 */
    withoutGps?: boolean;
    /** Stage 379 */
    excludeRiderIdContains?: string;
    /** Stage 399 */
    riderIdContains?: string;
    /** Stage 419 */
    hasUpdatedAt?: boolean;
    /** Stage 439 */
    withoutUpdatedAt?: boolean;
    /** Stage 459 */
    excludeRiderIdPrefix?: string;
}) => Promise<RiderLocation[]>;
  getDispatchAssignment: (orderId: string) => Promise<DispatchAssignment>;
  assignDispatch: (orderId: string, riderId?: string) => Promise<DispatchAssignment>;
  autoAssignDispatch: (
    riderId?: string,
  ) => Promise<{ count: number; assignments: DispatchAssignment[] }>;
  createDispatchOffers: (orderId: string, riderId?: string) => Promise<{
    count: number;
    offers: DispatchOffer[];
  }>;
  /** Rider: open offers polling-friendly via /dispatch/my-offers. */
  listMyDispatchOffers: () => Promise<DispatchOffer[]>;
  acceptDispatchOffer: (orderId: string) => Promise<DispatchOffer>;
  declineDispatchOffer: (orderId: string) => Promise<DispatchOffer>;
  getWelfareSummary: (state: string, quarter: string) => Promise<WelfareSummary>;
  /** Rider transparency: own welfare accruals (rides, fee, per-quarter). */
  getMyWelfare: () => Promise<MyWelfare>;
  /** Rider: completed/assigned history (delivered legs, newest first). */
  listMyDispatchHistory: (opts?: { limit?: number }) => Promise<DispatchHistoryItem[]>;
  /** Rider: own duty state (online/offline). */
  getRiderAvailability: () => Promise<RiderAvailability>;
  /** Whether an explicitly configured server-side masked-call provider is active. */
  getRiderContactCapability: () => Promise<{ enabled: boolean }>;
  /** Create/reuse a short-lived assigned-order masked number; never returns either real party number. */
  createRiderContactSession: (orderId: string) => Promise<{ maskedNumber: string; expiresAt: string }>;
  /** `intent: 'heartbeat'` renews an online record; it never creates/revives. */
  setRiderAvailability: (
    online: boolean,
    opts?: { heartbeat?: boolean; intent?: 'explicit' | 'heartbeat' },
  ) => Promise<RiderAvailability>;
  /** Rider: own weekly earnings from payout settlement. */
  getMyEarnings: () => Promise<PayoutSummary>;
  /** Partner/rider: own weekly settlement history, newest week first. */
  listMySettlements: (limit?: number) => Promise<PayoutSettlement[]>;
  /** Admin/support: ready settlements whose payout remains stale; no payee identifiers are exposed. */
  listStaleSettlements: (opts?: { staleDays?: number; limit?: number }) => Promise<PayoutSettlement[]>;
  /** Admin/support: PSP settlement batches requiring manual reconciliation. */
  listFinancialMismatches: (limit?: number) => Promise<FinancialMismatch[]>;
  /** Phase 4: request a delivery OTP challenge (code goes to the buyer). */
  requestDeliveryOtp: (orderId: string) => Promise<{
    proof: DeliveryProof;
    delivered: boolean;
    devOtp?: string;
  }>;
  /** Phase 4: submit proof of delivery (OTP / photo / signature). */
  submitDeliveryProof: (
    orderId: string,
    input: { type: 'OTP' | 'PHOTO' | 'SIGNATURE'; otp?: string; photoId?: string },
  ) => Promise<{ proof: DeliveryProof; orderStatus: string }>;
  uploadDeliveryProofPhoto: (orderId: string, data: string, contentType?: string) => Promise<{ url: string; id: string }>;
  getDeliveryProof: (orderId: string) => Promise<DeliveryProof>;
  getOrderCod: (orderId: string) => Promise<CodView>;
  getOrderCodCollectionAttempt: (orderId: string, idempotencyKey: string) => Promise<CodCollectionAttempt>;
  collectOrderCod: (
    orderId: string,
    amountPaisa: number,
    opts: { idempotencyKey: string; method?: 'CASH' | 'UPI' },
  ) => Promise<CodView>;
  failOrderCod: (orderId: string) => Promise<CodView>;
  markWelfareFilingDeposited: (
    state: string,
    quarter: string,
    body: { depositDate?: string; receiptUrl?: string },
  ) => Promise<WelfareFiling>;
  listWelfareAccruals: (opts?: {
    riderId?: string;
    state?: string;
    quarter?: string;
    limit?: number;
  }) => Promise<WelfareAccrual[]>;
  createReturnRequest: (body: {
    orderId: string;
    reasonCode: string;
    description?: string;
    evidenceUrls?: string[];
    orderItemIds?: string[];
  }) => Promise<ReturnRequest>;
  listReturnRequests: (opts?: {
    status?: 'PENDING' | 'CANCELLED' | 'RESOLVED';
    limit?: number;
  }) => Promise<ReturnRequest[]>;
  getReturnRequest: (id: string) => Promise<ReturnRequest>;
  cancelReturnRequest: (id: string) => Promise<ReturnRequest>;
  inspectReturnRequest: (
    id: string,
    body: { verified: boolean; notes?: string; fssaiFlag?: boolean },
  ) => Promise<ReturnRequest>;
  resolveReturnRequest: (
    id: string,
    body: { type: 'REFUND' | 'REPLACEMENT' | 'COUPON' | 'REJECTED'; amountPaisa?: number; notes?: string },
  ) => Promise<ReturnRequest>;
  createSupportCase: (body: {
    idempotencyKey?: string;
    subject: string;
    message: string;
    orderId?: string;
  }) => Promise<SupportCase>;
  listSupportCases: (opts?: {
    status?: SupportCaseStatus;
    limit?: number;
    orderId?: string;
  }) => Promise<SupportCase[]>;
  getSupportCase: (id: string) => Promise<SupportCase>;
  /** Stage 1 W7: case messages + the order's authoritative event trail. */
  getSupportCaseTimeline: (id: string) => Promise<{
    caseId: string;
    orderId: string | null;
    entries: SupportTimelineEntry[];
  }>;
  replySupportCase: (id: string, body: { body: string; idempotencyKey?: string }) => Promise<SupportCaseMessage>;
  updateSupportCase: (
    id: string,
    body: { status?: SupportCaseStatus; intent?: SupportIntent },
  ) => Promise<SupportCase>;
  /** Zomato parity: Store management. */
  patchStoreRushHour: (storeId: string) => Promise<Store>;
  getStoreCategories: (storeId: string) => Promise<CategoryConfig[]>;
  patchStoreCategoryListed: (storeId: string, categoryId: string) => Promise<CategoryConfig>;
  getStoreStaff: (storeId: string) => Promise<Staff[]>;
  postStoreStaff: (storeId: string, input: { name: string; phone?: string; role?: string }) => Promise<Staff>;
  patchStoreStaff: (storeId: string, staffId: string, input: { name?: string; phone?: string; role?: string; active?: boolean }) => Promise<Staff>;
  deleteStoreStaff: (storeId: string, staffId: string) => Promise<{ deleted: true }>;
  getStoreLeaves: (storeId: string) => Promise<LeaveSchedule[]>;
  postStoreLeave: (storeId: string, input: { label: string; startDate: string; endDate: string; reason?: string }) => Promise<LeaveSchedule>;
  deleteStoreLeave: (storeId: string, leaveId: string) => Promise<{ deleted: true }>;
  getStoreMetrics: (storeId: string, days?: number) => Promise<MetricsResult>;
  patchStoreOutletInfo: (storeId: string, input: { fssaiNumber?: string; bankDetails?: unknown; name?: string; location?: string }) => Promise<Store>;
  /** Zomato parity: dish add-ons (Phase 3). */
  listProductAddons: (storeId: string, productId: string) => Promise<Addon[]>;
  /** Zomato Grow (shot-5): this store's ad campaigns (partner/admin read). */
  listAdCampaigns: (storeId: string, status?: string) => Promise<AdCampaign[]>;
  /** Retail media campaign create — bidPaisa integer (ADR-005). */
  createAdCampaign: (input: { storeId: string; productId: string; bidPaisa: number }) => Promise<AdCampaign>;
  /** Retail media campaign state — DRAFT|ACTIVE|PAUSED. */
  setAdCampaignStatus: (campaignId: string, status: string) => Promise<AdCampaign>;
  /** Zomato feedback shot-6: per-dish drill — avg stars per dish over rated orders. */
  dishRatings: (
    storeId: string,
    limit?: number,
  ) => Promise<{ productId: string; name: string | null; avg: number; orders: number }[]>;
  /** ETERNAL_SPLIT retail media: this store's sponsored campaigns, relevance-ranked. */
  rankAds: (storeId: string) => Promise<
    {
      campaignId: string;
      productId: string;
      bidPaisa: number;
      relevance: number;
      score: number;
    }[]
  >;
  /** Retail media counter ingest — 202 fire-and-forget, swallowed failures. */
  trackAdEvent: (type: 'impression' | 'click', campaignId: string) => Promise<{ accepted: boolean } | void>;
  /** POST /stores/:storeId/products/:productId/addons — pricePaisa is integer paisa. */
  createProductAddon: (storeId: string, productId: string, input: { name: string; pricePaisa: number }) => Promise<Addon>;
  patchAddon: (addonId: string, input: { name?: string; pricePaisa?: number; active?: boolean }) => Promise<Addon>;
  deleteAddon: (addonId: string) => Promise<{ deleted: true }>;
  /** Zomato parity: food variants — sibling product rows sharing variantGroupId. */
  createProductVariant: (
    storeId: string,
    productId: string,
    input: { name: string; pricePaisa: number; variantLabel?: string },
  ) => Promise<StoreProduct>;
  /** Zomato parity: merchant help centre — store-scoped support cases. */
  getStoreSupportCases: (storeId: string) => Promise<SupportCase[]>;
  /** Store-level add-on groups (the menu screen's "Add-ons" tab). */
  listStoreAddons: (storeId: string) => Promise<{
    addons: { name: string; count: number; pricePaisa: number; products: number }[];
  }>;
  createStoreSupportCase: (storeId: string, input: { subject: string; message?: string; idempotencyKey?: string }) => Promise<SupportCase>;
  patchStoreSupportCase: (storeId: string, caseId: string, input: { status?: SupportCaseStatus; subject?: string }) => Promise<SupportCase>;
  replyStoreSupportCase: (storeId: string, caseId: string, input: { body: string; idempotencyKey?: string }) => Promise<SupportCase>;
  /** Zomato parity: category timings (PUT upserts the CategoryConfig). */
  putStoreCategoryConfig: (
    storeId: string,
    categoryName: string,
    input: { listed?: boolean; sortOrder?: number; timings?: unknown },
  ) => Promise<CategoryConfig>;
}

/** Ops dashboard snapshot — GET /ops/metrics (REALTIME_OPS_DASHBOARD.md). */
export interface OpsMetrics {
  activeByStatus: Record<string, number>;
  velocity: { perMinute: number; windowMinutes: number; sampledAt: string };
  fleet: { availableRiders: number; poolSize: number; surgeMultiplier: number } | null;
  topSurgeZones: { cell: string; demand: number; supply: number; multiplier: number }[];
  /** 5-minute error ring — this process only. null ratio = below sample floor. */
  errors?: {
    windowMinutes: number;
    total: number;
    serverErrors: number;
    ratio: number | null;
    top: { route: string; count: number }[];
    sampledAt: string;
  } | null;
}

/** One stuck order row — GET /ops/alerts. */
export interface SlaBreach {
  orderId: string;
  status: string;
  storeId: string;
  minutesStuck: number;
}

/**
 * A money exception — the ledger and the order disagree (Stage 1 W7).
 * REFUND_STUCK: the buyer is owed money nobody settled. PAYMENT_FAILED_OPEN_ORDER:
 * an order that looks payable but cannot be paid.
 */
export interface MoneyException {
  kind: 'REFUND_STUCK' | 'PAYMENT_FAILED_OPEN_ORDER';
  paymentId: string;
  orderId: string;
  orderStatus: string | null;
  amountPaisa: number;
  refundRetryCount: number;
  minutesWaiting: number;
}

/** One entry of a support case timeline (Stage 1 W7). */
export interface SupportTimelineEntry {
  at: string;
  kind: 'order' | 'case';
  label: string;
  actorId?: string;
  note?: string;
}

export interface RiderLoad {
  riderId: string;
  active: number;
  lat?: number;
  lng?: number;
  distanceKm?: number;
  locationUpdatedAt?: string;
  vehicleType?: string;
}

export interface RiderLocation {
  riderId: string;
  lat: number;
  lng: number;
  updatedAt: string;
  vehicleType?: string;
}

export interface MyWelfare {
  riderId: string;
  totalRides: number;
  totalPaisa: number;
  quarters: { quarter: string; rides: number; feePaisa: number }[];
  rows: WelfareAccrual[];
}

/** Rider duty state. Server-authoritative; absence means no V1 contract. */
export interface RiderAvailability {
  riderId: string;
  online: boolean;
  updatedAt: string | null;
}

/** Rider: own weekly earnings from payout settlement. */
export interface PayoutSummary {
  currentWeek: { grossPaisa: number; netPaisa: number; orderCount: number };
  lastSettledWeek: { week: string; netPaisa: number } | null;
  pendingPayouts: number;
}

/** Minimal PSP reconciliation exception; no raw PSP report or payment identifiers. */
export interface FinancialMismatch {
  id: string;
  reportDate: string;
  provider: string;
  pspBatchId: string;
  variancePaisa: number;
  status: string;
}

/** One weekly settlement row (partner/rider payout leg). */
export interface PayoutSettlementPayout {
  id: string;
  amountPaisa: number;
  method: string;
  status: 'PENDING' | 'PROCESSING' | 'SUCCESS' | 'FAILED' | 'REVERSED';
  gatewayPayoutId: string | null;
  createdAt: string;
  processedAt: string | null;
}

/** One weekly settlement row (partner/rider payout leg). */
export interface PayoutSettlement {
  id: string;
  payeeId: string;
  payeeType: 'rider' | 'partner';
  /** ISO week `YYYY-Www`. */
  week: string;
  grossPaisa: number;
  deductionsPaisa: number;
  netPaisa: number;
  status: 'CALCULATING' | 'READY' | 'PAYOUT_CREATED' | 'FAILED';
  /** null when legacy settlement rows do not contain a usable order list. */
  orderCount?: number | null;
  /** Legacy response field; the partner UI uses orderCount, not raw order IDs. */
  orderIds?: string[] | null;
  payout?: PayoutSettlementPayout | null;
  createdAt: string;
  updatedAt: string;
}

/** One completed leg of a rider's dispatch history. */
export interface DispatchHistoryItem {
  id: string;
  orderId: string;
  status: string;
  storeId: string;
  totalPaisa: number;
  deliveredAt: string | null;
  updatedAt: string;
}

/** Phase 4: proof-of-delivery record (OTP / photo / signature). */
export interface DeliveryProof {
  id: string;
  orderId: string;
  riderId: string;
  type: string;
  status: string;
  attempts: number;
  photoUrl: string | null;
  verifiedAt: string | null;
  createdAt: string;
}

/** Exact receipt for a keyed COD collection. */
export interface CodCollectionAttempt {
  amountPaisa: number;
  method: 'CASH' | 'UPI' | null;
  createdAt: string;
}

/** Cash-on-delivery view for an order. */
export interface CodView {
  orderId: string;
  paymentMethod: string;
  duePaisa: number;
  collectedPaisa: number;
  outstandingPaisa: number;
  status: string;
}

export interface WelfareSummary {
  state: string;
  quarter: string;
  rides2W: number;
  rides3W: number;
  rides4W: number;
  feePaisa: number;
  filing: {
    id: string;
    state: string;
    quarter: string;
    deposited: boolean;
    depositDate: string | null;
    receiptUrl: string | null;
    createdAt: string;
    updatedAt: string;
  } | null;
}

export interface WelfareAccrual {
  id: string;
  orderId: string;
  riderId: string;
  state: string;
  quarter: string;
  vehicleClass: '2W' | '3W' | '4W';
  feePaisa: number;
  createdAt: string;
}

export interface WelfareFiling {
  id: string;
  state: string;
  quarter: string;
  deposited: boolean;
  depositDate: string | null;
  receiptUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReturnRequest {
  id: string;
  orderId: string;
  buyerId: string;
  reasonCode: string;
  description: string | null;
  evidenceUrls: string[];
  status: 'PENDING' | 'CANCELLED' | 'RESOLVED';
  verified: boolean | null;
  inspectorNotes: string | null;
  fssaiFlag: boolean;
  resolutionType: 'REFUND' | 'REPLACEMENT' | 'COUPON' | 'REJECTED' | null;
  resolutionAmountPaisa: number | null;
  resolutionNotes: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
}

export const SUPPORT_CASE_STATUSES = ['OPEN', 'RESOLVED', 'CLOSED'] as const;
export type SupportCaseStatus = (typeof SUPPORT_CASE_STATUSES)[number];

export const SUPPORT_INTENTS = [
  'refund',
  'order_status',
  'delivery',
  'payment',
  'account',
  'product',
  'other',
] as const;
export type SupportIntent = (typeof SUPPORT_INTENTS)[number];

export interface SupportCaseMessage {
  id: string;
  caseId: string;
  authorId: string;
  authorRole: 'buyer' | 'rider' | 'support' | 'admin';
  body: string;
  createdAt: string;
}

export interface SupportCase {
  id: string;
  buyerId: string | null;
  riderId: string | null;
  orderId: string | null;
  subject: string;
  status: SupportCaseStatus;
  intent: SupportIntent;
  agentId: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  messages?: SupportCaseMessage[];
}

export interface CityConfig {  slug: string;
  name: string;
  defaultStoreId: string | null;
  deliveryFeePaisa: number;
  freeDeliveryAbovePaisa: number;
  slaMinutes: number;
  openLocal: string;
  closeLocal: string;
  currency: string;
  timezone: string;
  lat?: number;
  lng?: number;
  radiusKm?: number;
  [key: string]: unknown;
}

export interface ServiceabilityHit {
  citySlug: string;
  cityName: string;
  storeId: string | null;
  distanceKm: number;
  radiusKm: number;
  serviceable: boolean;
  etaMinutes: number | null;
  openNow: boolean;
  openLocal: string;
  closeLocal: string;
  /** null = grocery/quick-commerce (no cuisine); string = restaurant cuisine. */
  cuisine?: string | null;
}

export interface ServiceabilityResult {
  lat: number;
  lng: number;
  /** Store = per-outlet coordinates; city = legacy city-anchor fallback. */
  scope: 'store' | 'city';
  serviceable: boolean;
  best: ServiceabilityHit | null;
  hits: ServiceabilityHit[];
}

export interface FeatureFlag {
  key: string;
  description: string;
  enabled: boolean;
  killSwitch: boolean;
  [key: string]: unknown;
}

export interface PromoCode {
  code: string;
  description: string;
  kind: 'free_delivery' | 'fixed_discount' | 'percent_discount' | string;
  discountPaisa: number;
  discountPercent?: number;
  minSubtotalPaisa: number;
  enabled: boolean;
  [key: string]: unknown;
}

export interface CatalogCategoryFacet { value: string; count: number }

export interface CatalogSearchResult {
  backend: string;
  products: StoreProduct[];
  categories: CatalogCategoryFacet[];
}

export interface CatalogGlobalSearchResult {
  backend: string;
  /** Exact matches after filters. */
  total: number;
  products: StoreProduct[];
  /** Stores matching q (cap 8); empty when q empty. */
  stores: Store[];
  categories: CatalogCategoryFacet[];
}

export interface DispatchAssignment {
  id: string;
  orderId: string;
  riderId: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
  [key: string]: unknown;
}

export interface DispatchOffer {
  id: string;
  orderId: string;
  riderId: string;
  status: string;
  expiresAt: string;
  createdAt: string;
  /**
   * Hydrated order summary when the dispatch read includes it. Absent on
   * `/dispatch/my-offers` (offers carry factors, not order money).
   */
  order?: {
    totalPaisa?: number;
    storeName?: string | null;
    itemCount?: number;
  } | null;
  [key: string]: unknown;
}

export interface DispatchQueueItem {
  id: string;
  storeId: string;
  status: string;
  totalPaisa: number;
  buyerId: string;
  assignment: DispatchAssignment | null;
  [key: string]: unknown;
}

/** Native implementations use SecureStore. Browser tabs use sessionStorage. */
export interface SupportRetryStore {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

function browserStore(): SupportRetryStore | undefined {
  if (typeof document === 'undefined' || typeof sessionStorage === 'undefined') return;
  return {
    getItemAsync: async (key) => sessionStorage.getItem(key),
    setItemAsync: async (key, value) => sessionStorage.setItem(key, value),
    deleteItemAsync: async (key) => sessionStorage.removeItem(key),
  };
}

// Local lookup only. Never persist a bearer, a CSRF token or message text.
// The backend separately enforces actor, case and SHA-256 payload equality.
function slotFor(scope: string): string {
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (let i = 0; i < scope.length; i++) {
    a = Math.imul(a ^ scope.charCodeAt(i), 0x01000193);
    b = Math.imul(b ^ scope.charCodeAt(scope.length - 1 - i), 0x5bd1e995);
  }
  return 'faltu.support.v1.' + (a >>> 0).toString(16) + '.' + (b >>> 0).toString(16);
}

// Share the key acquisition, never another request's response or credentials.
const acquiring = new Map<string, Promise<string>>();

async function supportOperation(
  scope: string,
  getStore: (() => Promise<SupportRetryStore>) | undefined,
  memory: Map<string, string>,
) {
  const slot = slotFor(scope);
  const store = browserStore() ?? await getStore?.();
  const read = () => store ? store.getItemAsync(slot) : Promise.resolve(memory.get(slot));
  let pending = acquiring.get(slot);
  if (!pending) {
    pending = (async () => {
      const existing = await read();
      if (existing) return existing;
      const key = 'support-' + (globalThis.crypto?.randomUUID?.() ??
        Date.now().toString(36) + '-' + Math.random().toString(36).slice(2));
      if (store) await store.setItemAsync(slot, key);
      else memory.set(slot, key);
      return key;
    })();
    acquiring.set(slot, pending);
  }
  try {
    const key = await pending;
    return {
      key,
      async confirmed() {
        if (await read() !== key) return;
        if (store) await store.deleteItemAsync(slot);
        else memory.delete(slot);
      },
    };
  } finally {
    if (acquiring.get(slot) === pending) acquiring.delete(slot);
  }
}

export function createApiClient(options: ApiClientOptions): FaltuApiClient {
  const baseUrl = options.baseUrl.replace(/\/$/, '');
  const fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  type Generation = string | number | null;
  interface RefreshFlight { generation: Generation; token: string; promise: Promise<string | null> }
  let refreshInFlight: RefreshFlight | null = null;
  function currentGeneration(): Generation {
    return options.getSessionGeneration?.() ?? null;
  }
  function assertCurrent(generation: Generation): void {
    if (generation !== currentGeneration()) {
      throw new ApiError(401, 'SESSION_RETIRED', 'Session changed during request');
    }
  }
  function startRefresh(generation: Generation, token: string): Promise<string | null> {
    // Without an explicit generation, only identical bearers may share work.
    if (refreshInFlight?.generation === generation &&
      (generation !== null || refreshInFlight.token === token)) {
      return refreshInFlight.promise;
    }
    const promise = (async () => {
      const recovery = options.onUnauthorized?.();
      const immediate = options.getToken?.() ?? null;
      const [snapshot] = await Promise.all([immediate, recovery]);
      assertCurrent(generation);
      const post = options.getToken ? await options.getToken() : null;
      // Legacy clients can prove only a synchronous rotation by their own
      // handler. An asynchronous read could already belong to another user.
      if (generation === null && (snapshot !== post || (post !== token && typeof immediate !== 'string'))) {
        return null;
      }
      return post;
    })();
    refreshInFlight = { generation, token, promise };
    const clear = () => {
      if (refreshInFlight?.promise === promise) refreshInFlight = null;
    };
    void promise.then(clear, clear);
    return promise;
  }
  function readCsrfToken(): string | undefined {
    const g = globalThis as { document?: { cookie: string } };
    if (typeof globalThis === 'undefined' || typeof g.document === 'undefined') return undefined;
    return g.document.cookie.split('; ').find((c: string) => c.startsWith('faltu_csrf='))?.split('=').slice(1).join('=');
  }
  // Last 200 body per GET path. React Native's fetch revalidates with
  // If-None-Match, so a 304 arrives with an empty body; without this cache
  // every poll looks like "no data" and callers clear their lists (the rider
  // app lost live dispatch offers this way).
  const responseCache = new Map<string, unknown>();

  async function request<T>(
    method: string,
    path: string,
    body?: unknown,
    headers?: Record<string, string>,
    signal?: AbortSignal,
    owner?: { generation: Generation; token: string | null; csrf: string | undefined; actor: string | null },
  ): Promise<T> {
    const allHeaders: Record<string, string> = {
      Accept: 'application/json',
      ...headers,
    };
    if (body !== undefined) {
      allHeaders['Content-Type'] = 'application/json';
    }
    // Capture the logical session before credential acquisition. A request
    // whose session was retired while its credential was still loading must
    // not be dispatched under the newer account.
    const generationAtStart = currentGeneration();
    const token = options.getToken ? await options.getToken() : null;
    assertCurrent(generationAtStart);
    if (owner && (owner.generation !== generationAtStart || owner.token !== token ||
        owner.actor !== (options.getSupportActor?.() ?? null) || owner.csrf !== readCsrfToken())) {
      throw new ApiError(401, 'SESSION_RETIRED', 'Session changed while preparing support request');
    }
    const isMutation = method !== 'GET' && method !== 'HEAD';
    const browser = typeof globalThis !== 'undefined' && typeof (globalThis as { document?: unknown }).document !== 'undefined';
    const unscopedCookie = browser && !token && generationAtStart === null;
    const requestBody = body === undefined ? undefined : JSON.stringify(body);
    function send(credential: string | null) {
      const attemptHeaders = { ...allHeaders };
      if (credential) attemptHeaders.Authorization = `Bearer ${credential}`;
      if (isMutation) {
        // Re-read the CSRF cookie on each attempt.
        const csrf = readCsrfToken();
        if (csrf) attemptHeaders['x-csrf-token'] = csrf;
      }
      assertCurrent(generationAtStart);
      return fetchImpl(`${baseUrl}${path}`, {
        method,
        headers: attemptHeaders,
        body: requestBody,
        signal,
        ...(browser ? { credentials: 'include' as const } : {}),
      });
    }

    const res = await send(token);
    const text = await res.text();
    assertCurrent(generationAtStart);
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text) as unknown;
      } catch {
        data = { raw: text };
      }
    }

    const cacheKey = JSON.stringify([generationAtStart, method, path, token]);
    if (res.status === 304) {
      const cached = responseCache.get(cacheKey);
      if (cached !== undefined) return cached as T;
    }

    if (!res.ok) {
      const err = data as ApiErrorBody | null;
      const code = err?.error?.code ?? 'HTTP_ERROR';
      const message = err?.error?.message ?? (res.statusText || `HTTP ${res.status}`);
      const failure = new ApiError(res.status, code, message, err?.error?.details);
      if (res.status === 401 && options.onUnauthorized) {
        // Anonymous reads may heal during boot without signaling session death.
        // Never replay anonymous writes or unscoped HttpOnly cookie requests.
        if ((!token && isMutation) || unscopedCookie) throw failure;
        const tokenAtFailure = options.getToken ? await options.getToken() : null;
        assertCurrent(generationAtStart);
        let expectedToken = tokenAtFailure;
        if (token) {
          if (tokenAtFailure === token) {
            expectedToken = await startRefresh(generationAtStart, token);
            assertCurrent(generationAtStart);
            if (!expectedToken) throw failure;
          } else if (!tokenAtFailure || generationAtStart === null) {
            // A concurrent rotation can skip refresh only in a proven session.
            throw failure;
          }
        }

        const retryToken = options.getToken ? await options.getToken() : null;
        assertCurrent(generationAtStart);
        if ((token && !retryToken) ||
          (generationAtStart === null && expectedToken && retryToken !== expectedToken)) {
          throw failure;
        }
        const retryRes = await send(retryToken);
        const retryText = await retryRes.text();
        assertCurrent(generationAtStart);
        if (retryRes.ok) return (retryText ? JSON.parse(retryText) : null) as T;
        // The authenticated attempt can carry a committed order or a business
        // conflict. Do not replace that response with the original 401.
        let retryError: ApiErrorBody | undefined;
        try { retryError = JSON.parse(retryText) as ApiErrorBody; } catch { /* non-JSON gateway response */ }
        throw new ApiError(retryRes.status, retryError?.error?.code ?? 'HTTP_ERROR',
          retryError?.error?.message ?? (retryRes.statusText || 'Request failed'), retryError?.error?.details);
      }
      throw failure;
    }

    if (!isMutation && !unscopedCookie) {
      // Bound the cache: dynamic GET paths would otherwise grow it forever.
      if (responseCache.size >= 200) {
        const oldest = responseCache.keys().next().value;
        if (oldest !== undefined) responseCache.delete(oldest);
      }
      responseCache.set(cacheKey, data);
    }
    return data as T;
  }

  const pendingSupport = new Map<string, string>();
  async function supportWrite<T>(path: string, input: { idempotencyKey?: string } & Record<string, unknown>): Promise<T> {
    const { idempotencyKey, ...body } = input;
    if (idempotencyKey !== undefined) return request<T>('POST', path, body, { 'Idempotency-Key': idempotencyKey });
    const generation = currentGeneration();
    const csrf = readCsrfToken();
    const actor = options.getSupportActor?.() ?? null;
    const token = options.getToken ? await options.getToken() : null;
    assertCurrent(generation);
    const scope = JSON.stringify([baseUrl, actor || token || csrf || generation, path, body.orderId,
      String(body.subject ?? '').trim(), String(body.message ?? body.body ?? '').trim()]);
    const operation = await supportOperation(scope, options.supportRetryStore, pendingSupport);
    const result = await request<T>('POST', path, body, { 'Idempotency-Key': operation.key }, undefined,
      { generation, token, csrf, actor });
    await operation.confirmed().catch(() => undefined);
    assertCurrent(generation);
    return result;
  }

  return {
    baseUrl,
    health: () => request<HealthResponse>('GET', '/health'),
    me: () => request<AuthUser>('GET', '/me'),
    updateMe: (input: { name?: string | null; email?: string | null }) => request<AuthUser>('PATCH', '/me', input),
    listOrders: (opts) => {
      const params = new URLSearchParams();
      if (opts?.buyerId) params.set('buyerId', opts.buyerId);
      if (opts?.status) params.set('status', opts.status);
      if (opts?.limit !== undefined) params.set('limit', String(opts.limit));
      if (opts?.offset !== undefined) params.set('offset', String(opts.offset));
      if (opts?.sort) params.set('sort', opts.sort);
      if (opts?.minTotalPaisa !== undefined) {
        params.set('minTotalPaisa', String(opts.minTotalPaisa));
      }
      if (opts?.maxTotalPaisa !== undefined) {
        params.set('maxTotalPaisa', String(opts.maxTotalPaisa));
      }
      if (opts?.storeId) params.set('storeId', opts.storeId);
      // Partner board scope: the selected outlets ("All Outlets" in Swiggy).
      if (opts?.storeIds && opts.storeIds.length > 0) {
        params.set('storeIds', opts.storeIds.join(','));
      }
      if (opts?.since) params.set('since', opts.since);
      if (opts?.until) params.set('until', opts.until);
      if (opts?.statusPrefix) params.set('statusPrefix', opts.statusPrefix);
      if (opts?.updatedSince) params.set('updatedSince', opts.updatedSince);
      if (opts?.updatedUntil) params.set('updatedUntil', opts.updatedUntil);
      if (opts?.storeIdPrefix) params.set('storeIdPrefix', opts.storeIdPrefix);
      if (opts?.buyerIdPrefix) params.set('buyerIdPrefix', opts.buyerIdPrefix);
      if (opts?.statusSuffix) params.set('statusSuffix', opts.statusSuffix);
      if (opts?.storeIdSuffix) params.set('storeIdSuffix', opts.storeIdSuffix);
      if (opts?.buyerIdSuffix) params.set('buyerIdSuffix', opts.buyerIdSuffix);
      if (opts?.excludeStatus) params.set('excludeStatus', opts.excludeStatus);
      if (opts?.excludeStatusPrefix) params.set('excludeStatusPrefix', opts.excludeStatusPrefix);
      if (opts?.excludeStatusSuffix) params.set('excludeStatusSuffix', opts.excludeStatusSuffix);
      if (opts?.excludeBuyerIdPrefix) params.set('excludeBuyerIdPrefix', opts.excludeBuyerIdPrefix);
      if (opts?.excludeBuyerIdSuffix) params.set('excludeBuyerIdSuffix', opts.excludeBuyerIdSuffix);
      if (opts?.excludeStatusContains) params.set('excludeStatusContains', opts.excludeStatusContains);
      if (opts?.storeIdContains) params.set('storeIdContains', opts.storeIdContains);
      if (opts?.buyerIdContains) params.set('buyerIdContains', opts.buyerIdContains);
      if (opts?.statusContains) params.set('statusContains', opts.statusContains);
      if (opts?.excludeStoreIdContains) params.set('excludeStoreIdContains', opts.excludeStoreIdContains);
      if (opts?.excludeBuyerIdContains) params.set('excludeBuyerIdContains', opts.excludeBuyerIdContains);
      if (opts?.excludeStoreId) params.set('excludeStoreId', opts.excludeStoreId);
      if (opts?.excludeBuyerId) params.set('excludeBuyerId', opts.excludeBuyerId);
      if (opts?.excludeStoreIdPrefix) params.set('excludeStoreIdPrefix', opts.excludeStoreIdPrefix);
      if (opts?.excludeStoreIdSuffix) params.set('excludeStoreIdSuffix', opts.excludeStoreIdSuffix);
      const q = params.toString() ? `?${params.toString()}` : '';
      return request<Order[]>('GET', `/orders${q}`);
    },
    listStoreOrderPage: (opts) => {
      const params = new URLSearchParams();
      params.set('pagination', 'cursor');
      params.set('limit', String(opts?.limit ?? 200));
      if (opts?.cursor) params.set('cursor', opts.cursor);
      return request<StoreOrdersPage>('GET', `/orders?${params.toString()}`);
    },
    getOrder: (id, opts) => {
      const params = new URLSearchParams();
      if (opts?.includeEvents) params.set('includeEvents', 'true');
      const q = params.toString() ? `?${params.toString()}` : '';
      return request<Order & { events?: OrderEvent[] }>('GET', `/orders/${id}${q}`);
    },
    getOrderEvents: (id, opts) => {
      const params = new URLSearchParams();
      if (opts?.limit !== undefined) params.set('limit', String(opts.limit));
      if (opts?.offset !== undefined) params.set('offset', String(opts.offset));
      const q = params.toString() ? `?${params.toString()}` : '';
      return request<OrderEvent[]>('GET', `/orders/${id}/events${q}`);
    },
    getOrderTimeline: (id, opts) => {
      const params = new URLSearchParams();
      if (opts?.eventsLimit !== undefined) params.set('eventsLimit', String(opts.eventsLimit));
      const q = params.toString() ? `?${params.toString()}` : '';
      return request<OrderTimeline>('GET', `/orders/${id}/timeline${q}`);
    },
    updateOrderNote: (orderId, deliveryNote, opts) =>
      request<{
        orderId: string;
        status: string;
        deliveryNote: string | null;
        deliveryNoteCode?: string | null;
      }>('PATCH', `/orders/${orderId}/note`, {
        deliveryNote,
        ...(opts?.code ? { code: opts.code } : {}),
      }),
    addOrderTip: (orderId, tipPaisa) =>
      request<{ orderId: string; tipExtraPaisa: number }>('POST', `/orders/${orderId}/tip`, {
        tipPaisa,
      }),
    updateOrderTip: (orderId, tipPaisa) =>
      request<{ orderId: string; tipExtraPaisa: number }>('PATCH', `/orders/${orderId}/tip`, {
        tipPaisa,
      }),
    deleteOrderTip: (orderId) =>
      request<{ deleted: true; orderId: string }>('DELETE', `/orders/${orderId}/tip`),
    rateOrder: (orderId, input) =>
      request<OrderRating>('POST', `/orders/${orderId}/rating`, input),
    getOrderRating: (orderId) =>
      request<OrderRating>('GET', `/orders/${orderId}/rating`),
    deleteOrderRating: (orderId) =>
      request<{ deleted: true; orderId: string }>('DELETE', `/orders/${orderId}/rating`),
    updateOrderRating: (orderId, input) =>
      request<OrderRating>('PATCH', `/orders/${orderId}/rating`, input),
    createOrder: (input, opts) =>
      request<Order>(
        'POST',
        '/orders',
        input,
        opts?.idempotencyKey !== undefined
          ? { 'Idempotency-Key': opts.idempotencyKey }
          : undefined,
      ),
    transitionOrderStatus: (id, status, opts) =>
      request<Order>('PATCH', `/orders/${id}/status`, {
        status,
        ...(opts?.reason != null ? { reason: opts.reason } : {}),
        ...(opts?.prepMinutes != null ? { prepMinutes: opts.prepMinutes } : {}),
        ...(opts?.handoverCode ? { handoverCode: opts.handoverCode } : {}),
      }),
    issuePickupHandover: (id) =>
      request<PickupHandover>('POST', `/orders/${id}/pickup-handover`, {}),
    merchantRejectOrder: (id, body) =>
      request<Order>('POST', `/orders/${id}/merchant-reject`, body),
    decideMerchantCancel: (id, decision) =>
      request<Order>('POST', `/orders/${id}/mac`, { decision }),
    substituteOrderItem: (orderId, body) =>
      request<Order & { substitutionDeltaPaisa: number }>('POST', `/orders/${orderId}/substitute`, body),
    suggestSubstituteCandidates: (orderId, productId) =>
      request<
        {
          productId: string;
          pricePaisa: number;
          category: string | null;
          name?: string | null;
          acceptanceRate: number;
          score: number;
        }[]
      >(
        'GET',
        `/orders/${orderId}/substitute-candidates?productId=${encodeURIComponent(productId)}`,
      ),
    addOrderItems: (orderId, items, opts) =>
      request<Order>('POST', `/orders/${orderId}/items`, { items }, {
        'Idempotency-Key': opts.idempotencyKey,
      }),
    completeOrderReturn: (orderId) =>
      request<Order>('POST', `/orders/${orderId}/return/complete`),
    cancelOrder: (orderId, opts) => {
      const body: { reason?: string; code?: string; caseId?: string } = {};
      if (opts?.reason) body.reason = opts.reason;
      if (opts?.code) body.code = opts.code;
      if (opts?.caseId) body.caseId = opts.caseId;
      return request<Order>(
        'POST',
        `/orders/${orderId}/cancel`,
        Object.keys(body).length ? body : {},
      );
    },
    settleOrder: (orderId) => request<Order>('POST', `/orders/${orderId}/settle`),
    getPaymentMethods: () => request<PaymentMethods>('GET', '/payments/methods'),
    createPaymentCheckout: (orderId, opts) =>
      request<Payment>(
        'POST',
        '/payments/checkout',
        {
          orderId,
          ...(opts?.amountPaisa !== undefined ? { amountPaisa: opts.amountPaisa } : {}),
          ...(opts?.provider !== undefined ? { provider: opts.provider } : {}),
        },
        opts?.idempotencyKey !== undefined
          ? { 'Idempotency-Key': opts.idempotencyKey }
          : undefined,
      ),
    getPayment: (id) => request<Payment>('GET', `/payments/${id}`),
    getPaymentByOrder: (orderId) => request<Payment>('GET', `/payments/by-order/${orderId}`),
    listPayments: (opts) => {
      const params = new URLSearchParams();
      if (opts?.status) params.set('status', opts.status);
      if (opts?.limit !== undefined) params.set('limit', String(opts.limit));
      if (opts?.offset !== undefined) params.set('offset', String(opts.offset));
      if (opts?.provider) params.set('provider', opts.provider);
      if (opts?.sort) params.set('sort', opts.sort);
      if (opts?.minAmountPaisa !== undefined) {
        params.set('minAmountPaisa', String(opts.minAmountPaisa));
      }
      if (opts?.maxAmountPaisa !== undefined) {
        params.set('maxAmountPaisa', String(opts.maxAmountPaisa));
      }
      if (opts?.userId) params.set('userId', opts.userId);
      if (opts?.since) params.set('since', opts.since);
      if (opts?.until) params.set('until', opts.until);
      if (opts?.orderId) params.set('orderId', opts.orderId);
      if (opts?.providerPrefix) params.set('providerPrefix', opts.providerPrefix);
      if (opts?.hasGatewayTx !== undefined) {
        params.set('hasGatewayTx', String(opts.hasGatewayTx));
      }
      if (opts?.statusPrefix) params.set('statusPrefix', opts.statusPrefix);
      if (opts?.orderIdPrefix) params.set('orderIdPrefix', opts.orderIdPrefix);
      if (opts?.userIdPrefix) params.set('userIdPrefix', opts.userIdPrefix);
      if (opts?.gatewayTxIdPrefix) params.set('gatewayTxIdPrefix', opts.gatewayTxIdPrefix);
      if (opts?.providerSuffix) params.set('providerSuffix', opts.providerSuffix);
      if (opts?.statusSuffix) params.set('statusSuffix', opts.statusSuffix);
      if (opts?.updatedSince) params.set('updatedSince', opts.updatedSince);
      if (opts?.updatedUntil) params.set('updatedUntil', opts.updatedUntil);
      if (opts?.userIdSuffix) params.set('userIdSuffix', opts.userIdSuffix);
      if (opts?.excludeUserId) params.set('excludeUserId', opts.excludeUserId);
      if (opts?.excludeUserIdPrefix) params.set('excludeUserIdPrefix', opts.excludeUserIdPrefix);
      if (opts?.excludeUserIdSuffix) params.set('excludeUserIdSuffix', opts.excludeUserIdSuffix);
      if (opts?.excludeUserIdContains) params.set('excludeUserIdContains', opts.excludeUserIdContains);
      if (opts?.userIdContains) params.set('userIdContains', opts.userIdContains);
      if (opts?.orderIdSuffix) params.set('orderIdSuffix', opts.orderIdSuffix);
      if (opts?.excludeOrderIdPrefix) params.set('excludeOrderIdPrefix', opts.excludeOrderIdPrefix);
      if (opts?.excludeOrderIdSuffix) params.set('excludeOrderIdSuffix', opts.excludeOrderIdSuffix);
      if (opts?.excludeOrderIdContains) params.set('excludeOrderIdContains', opts.excludeOrderIdContains);
      if (opts?.orderIdContains) params.set('orderIdContains', opts.orderIdContains);
      if (opts?.excludeStatus) params.set('excludeStatus', opts.excludeStatus);
      if (opts?.excludeStatusPrefix) params.set('excludeStatusPrefix', opts.excludeStatusPrefix);
      if (opts?.gatewayTxIdSuffix) params.set('gatewayTxIdSuffix', opts.gatewayTxIdSuffix);
      if (opts?.excludeGatewayTxIdPrefix) params.set('excludeGatewayTxIdPrefix', opts.excludeGatewayTxIdPrefix);
      if (opts?.excludeGatewayTxIdSuffix) params.set('excludeGatewayTxIdSuffix', opts.excludeGatewayTxIdSuffix);
      if (opts?.excludeGatewayTxIdContains) params.set('excludeGatewayTxIdContains', opts.excludeGatewayTxIdContains);
      if (opts?.gatewayTxIdContains) params.set('gatewayTxIdContains', opts.gatewayTxIdContains);
      if (opts?.statusContains) params.set('statusContains', opts.statusContains);
      if (opts?.excludeOrderId) params.set('excludeOrderId', opts.excludeOrderId);
      if (opts?.excludeStatusContains) params.set('excludeStatusContains', opts.excludeStatusContains);
      if (opts?.excludeStatusSuffix) params.set('excludeStatusSuffix', opts.excludeStatusSuffix);
      if (opts?.excludeProvider) params.set('excludeProvider', opts.excludeProvider);
      if (opts?.excludeProviderPrefix) params.set('excludeProviderPrefix', opts.excludeProviderPrefix);
      if (opts?.excludeProviderSuffix) params.set('excludeProviderSuffix', opts.excludeProviderSuffix);
      if (opts?.excludeProviderContains) params.set('excludeProviderContains', opts.excludeProviderContains);
      if (opts?.providerContains) params.set('providerContains', opts.providerContains);
      const q = params.toString() ? `?${params.toString()}` : '';
      return request<Payment[]>('GET', `/payments${q}`);
    },
    confirmPayment: (id, gatewayTxId) =>
      request<Payment>('POST', `/payments/${id}/confirm`, { gatewayTxId }),
    refundPayment: (id, opts) =>
      request<Payment>('POST', `/payments/${id}/refund`, opts?.caseId ? { caseId: opts.caseId } : undefined),
    getRefundAdvice: (id, reason) => {
      const q = reason ? `?reason=${encodeURIComponent(reason)}` : '';
      return request(`GET`, `/payments/${id}/refund-advice${q}`);
    },
    confirmPaymentWebhook: async (paymentId, gatewayTxId, webhookSecret) => {
      const headers: Record<string, string> = {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'x-webhook-secret': webhookSecret,
      };
      const res = await fetchImpl(`${baseUrl}/payments/webhook`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ paymentId, gatewayTxId }),
      });
      const text = await res.text();
      let data: unknown = null;
      if (text) {
        try {
          data = JSON.parse(text) as unknown;
        } catch {
          data = { raw: text };
        }
      }
      if (!res.ok) {
        const err = data as ApiErrorBody | null;
        throw new ApiError(
          res.status,
          err?.error?.code ?? 'HTTP_ERROR',
          err?.error?.message ?? res.statusText,
          err?.error?.details,
        );
      }
      return data as Payment;
    },
    getInventory: (storeId, productId) =>
      request<InventoryLevel>('GET', `/inventory/${storeId}/${productId}`),
    listStoreInventory: (storeId, opts) => {
      const params = new URLSearchParams();
      if (opts?.limit !== undefined) params.set('limit', String(opts.limit));
      if (opts?.productIds?.length) params.set('productIds', opts.productIds.join(','));
      const q = params.toString() ? `?${params.toString()}` : '';
      return request<InventoryLevel[]>('GET', `/inventory/${storeId}${q}`);
    },
    getStoreInventorySummary: (storeId, opts) => {
      const params = new URLSearchParams();
      if (opts?.lowThreshold !== undefined) params.set('lowThreshold', String(opts.lowThreshold));
      const q = params.toString() ? `?${params.toString()}` : '';
      return request<{ storeId: string; totalProducts: number; outCount: number; lowCount: number }>('GET', `/inventory/${storeId}/summary${q}`);
    },
    restockInventory: (storeId, productId, quantity, opts) =>
      request<InventoryLevel>('POST', `/inventory/${storeId}/${productId}/restock`, { quantity }, opts?.idempotencyKey ? { 'Idempotency-Key': opts.idempotencyKey } : undefined),
    postInventoryCount: (storeId, lines, opts) =>
      request<{ counted: number }>('POST', `/inventory/${storeId}/count`, { lines, ...(opts?.reason ? { reason: opts.reason } : {}) }, opts?.idempotencyKey ? { 'Idempotency-Key': opts.idempotencyKey } : undefined),
    listInventoryAdjustments: (storeId, opts) => {
      const params = new URLSearchParams();
      if (opts?.limit !== undefined) params.set('limit', String(opts.limit));
      const q = params.toString() ? `?${params.toString()}` : '';
      return request<InventoryAdjustment[]>('GET', `/inventory/${storeId}/adjustments${q}`);
    },
    reconcileStore: (storeId) =>
      request<ReconciliationReport>('GET', `/inventory/${storeId}/reconcile`),
    listStoreProducts: (storeId, opts) => {
      const params = new URLSearchParams();
      if (opts?.q) params.set('q', opts.q);
      if (opts?.includeUnlisted) params.set('includeUnlisted', 'true');
      if (opts?.category) params.set('category', opts.category);
      if (opts?.categoryPrefix) params.set('categoryPrefix', opts.categoryPrefix);
      if (opts?.categorySuffix) params.set('categorySuffix', opts.categorySuffix);
      if (opts?.namePrefix) params.set('namePrefix', opts.namePrefix);
      if (opts?.nameSuffix) params.set('nameSuffix', opts.nameSuffix);
      if (opts?.descriptionPrefix) params.set('descriptionPrefix', opts.descriptionPrefix);
      if (opts?.descriptionSuffix) params.set('descriptionSuffix', opts.descriptionSuffix);
      if (opts?.hasCategory !== undefined) {
        params.set('hasCategory', String(opts.hasCategory));
      }
      if (opts?.hasDescription !== undefined) {
        params.set('hasDescription', String(opts.hasDescription));
      }
      if (opts?.inStock) params.set('inStock', 'true');
      if (opts?.sort) params.set('sort', opts.sort);
      if (opts?.limit !== undefined) params.set('limit', String(opts.limit));
      if (opts?.offset !== undefined) params.set('offset', String(opts.offset));
      if (opts?.minPricePaisa !== undefined) {
        params.set('minPricePaisa', String(opts.minPricePaisa));
      }
      if (opts?.maxPricePaisa !== undefined) {
        params.set('maxPricePaisa', String(opts.maxPricePaisa));
      }
      if (opts?.excludeCategory) params.set('excludeCategory', opts.excludeCategory);
      if (opts?.excludeCategoryPrefix) params.set('excludeCategoryPrefix', opts.excludeCategoryPrefix);
      if (opts?.excludeCategorySuffix) params.set('excludeCategorySuffix', opts.excludeCategorySuffix);
      if (opts?.excludeCategoryContains) params.set('excludeCategoryContains', opts.excludeCategoryContains);
      if (opts?.nameContains) params.set('nameContains', opts.nameContains);
      if (opts?.categoryContains) params.set('categoryContains', opts.categoryContains);
      if (opts?.descriptionContains) params.set('descriptionContains', opts.descriptionContains);
      if (opts?.excludeNameContains) params.set('excludeNameContains', opts.excludeNameContains);
      if (opts?.excludeDescriptionContains) {
        params.set('excludeDescriptionContains', opts.excludeDescriptionContains);
      }
      if (opts?.description) params.set('description', opts.description);
      if (opts?.excludeDescription) params.set('excludeDescription', opts.excludeDescription);
      if (opts?.excludeDescriptionPrefix) params.set('excludeDescriptionPrefix', opts.excludeDescriptionPrefix);
      if (opts?.excludeDescriptionSuffix) params.set('excludeDescriptionSuffix', opts.excludeDescriptionSuffix);
      if (opts?.excludeNamePrefix) params.set('excludeNamePrefix', opts.excludeNamePrefix);
      if (opts?.excludeNameSuffix) params.set('excludeNameSuffix', opts.excludeNameSuffix);
      if (opts?.productId) params.set('productId', opts.productId);
      if (opts?.productIdPrefix) params.set('productIdPrefix', opts.productIdPrefix);
      if (opts?.productIdSuffix) params.set('productIdSuffix', opts.productIdSuffix);
      if (opts?.variantGroupId) params.set('variantGroupId', opts.variantGroupId);
      const q = params.toString() ? `?${params.toString()}` : '';
      return request<StoreProduct[]>('GET', `/stores/${storeId}/products${q}`);
    },
    getProduct: (productId) => request<StoreProduct>('GET', `/products/${productId}`),
    createStoreProduct: (storeId, input) =>
      request<StoreProduct>('POST', `/stores/${storeId}/products`, input),
    patchProduct: (productId, input) =>
      request<StoreProduct>('PATCH', `/products/${productId}`, input),
    listStoreRecommendations: (storeId, opts) => {
      const params = new URLSearchParams();
      if (opts?.productId) params.set('productId', opts.productId);
      if (opts?.limit !== undefined) params.set('limit', String(opts.limit));
      const q = params.toString() ? `?${params.toString()}` : '';
      return request<StoreProduct[]>('GET', `/stores/${storeId}/recommendations${q}`);
    },
    getHomeFeed: () => request('GET', '/feed/home'),
    listStores: (opts) => {
      const params = new URLSearchParams();
      if (opts?.q) params.set('q', opts.q);
      if (opts?.limit !== undefined) params.set('limit', String(opts.limit));
      if (opts?.offset !== undefined) params.set('offset', String(opts.offset));
      if (opts?.minRating !== undefined) params.set('minRating', String(opts.minRating));
      if (opts?.sort) params.set('sort', opts.sort);
      if (opts?.hasRating !== undefined) {
        params.set('hasRating', String(opts.hasRating));
      }
      if (opts?.hasLocation !== undefined) {
        params.set('hasLocation', String(opts.hasLocation));
      }
      if (opts?.namePrefix) params.set('namePrefix', opts.namePrefix);
      if (opts?.locationPrefix) params.set('locationPrefix', opts.locationPrefix);
      if (opts?.maxRating !== undefined) params.set('maxRating', String(opts.maxRating));
      if (opts?.locationSuffix) params.set('locationSuffix', opts.locationSuffix);
      if (opts?.name) params.set('name', opts.name);
      if (opts?.location) params.set('location', opts.location);
      if (opts?.excludeLocation) params.set('excludeLocation', opts.excludeLocation);
      if (opts?.excludeNamePrefix) params.set('excludeNamePrefix', opts.excludeNamePrefix);
      if (opts?.excludeNameSuffix) params.set('excludeNameSuffix', opts.excludeNameSuffix);
      if (opts?.excludeLocationPrefix) params.set('excludeLocationPrefix', opts.excludeLocationPrefix);
      if (opts?.excludeLocationSuffix) params.set('excludeLocationSuffix', opts.excludeLocationSuffix);
      if (opts?.excludeLocationContains) params.set('excludeLocationContains', opts.excludeLocationContains);
      if (opts?.nameContains) params.set('nameContains', opts.nameContains);
      if (opts?.locationContains) params.set('locationContains', opts.locationContains);
      if (opts?.excludeNameContains) params.set('excludeNameContains', opts.excludeNameContains);
      const q = params.toString() ? `?${params.toString()}` : '';
      return request<Store[]>('GET', `/stores${q}`);
    },
    getStore: (storeId) => request<Store>('GET', `/stores/${storeId}`),
    listStoreRatings: (storeId, limit, query) => {
      const params = new URLSearchParams();
      const q = query ?? (limit !== undefined ? { limit } : {});
      if (q.limit !== undefined) params.set('limit', String(q.limit));
      if (q.stars !== undefined) params.set('stars', String(q.stars));
      if (q.q) params.set('q', q.q);
      const qs = params.toString();
      return request<StoreRatingsResponse>(
        'GET',
        `/stores/${storeId}/ratings${qs ? `?${qs}` : ''}`,
      );
    },
    replyStoreRating: (storeId, orderId, reply) =>
      request<StoreOrderRating>(
        'PATCH',
        `/stores/${storeId}/ratings/${orderId}`,
        { reply },
      ),
    getStoreReport: (storeId, days = 7) =>
      request<StoreReport>('GET', `/stores/${storeId}/report?days=${days}`),
    /** Swiggy "All Outlets" business card: one report across the selected outlets. */
    getBusinessReport: (opts?: { days?: number; storeIds?: string[] }) => {
      const params = new URLSearchParams();
      if (opts?.days !== undefined) params.set('days', String(opts.days));
      if (opts?.storeIds && opts.storeIds.length > 0) params.set('storeIds', opts.storeIds.join(','));
      const q = params.toString() ? `?${params.toString()}` : '';
      return request<BusinessReport>('GET', `/business/report${q}`);
    },
    sparkAsk: (storeId, question) =>
      request<{ answer: string; source: string; facts?: Record<string, unknown> }>(
        'POST',
        '/spark/ask',
        { storeId, question },
      ),
    customerOrderCounts: (storeId, buyerIds) =>
      request<{ counts: Record<string, number> }>(
        'GET',
        `/stores/${storeId}/customer-counts?buyerIds=${encodeURIComponent(buyerIds.join(','))}`,
      ).then((r) => r.counts),
    setStoreOpen: (storeId, isOpen) => request<Store>('PATCH', `/stores/${storeId}/open`, { isOpen }),
    setStoreIntake: (storeId, mode, resumeAt = null) => request<Store>('PATCH', `/stores/${storeId}/intake`, { mode, resumeAt }),
    scanStoreBarcode: (storeId, barcode) => request<StoreProduct>('GET', `/stores/${storeId}/scan?barcode=${encodeURIComponent(barcode)}`),
    listMyStores: () =>
      request<{ stores: { id: string; name: string; isOpen: boolean; intakeMode: string; approvedAt: string | null; location: string | null }[] }>(
        'GET',
        '/me/stores',
      ),
    /** Partner onboarding: stage the restaurant + send the OTP (Swiggy owner app). */
    registerPartner: (input: {
      name: string;
      phone: string;
      restaurantName: string;
      location?: string;
      cuisine?: string;
    }) =>
      request<{ ok: boolean; otpLength: number; expiresIn: number; resendAfter: number; remainingAttempts: number }>(
        'POST',
        '/auth/partner/register',
        input,
      ),
    switchStore: (storeId) => request<{ token?: string; storeId: string; storeName: string }>('POST', '/me/switch-store', { storeId }),
    getOrderPicklist: (orderId) => request<OrderPicklistResponse>('GET', `/orders/${orderId}/picklist`),
    setPickItemPickedQty: (orderId, productId, pickedQty, reason?: 'DAMAGED' | 'EXPIRED' | 'NOT_STOCKED') => request<OrderPicklistResponse>('PATCH', `/orders/${orderId}/picklist/item`, { productId, pickedQty, ...(reason == null ? {} : { reason }) }),
    searchCatalog: (storeId, opts) => {
      const params = new URLSearchParams({ storeId });
      if (opts?.q) params.set('q', opts.q);
      if (opts?.category) params.set('category', opts.category);
      if (opts?.categoryPrefix) params.set('categoryPrefix', opts.categoryPrefix);
      if (opts?.categorySuffix) params.set('categorySuffix', opts.categorySuffix);
      if (opts?.namePrefix) params.set('namePrefix', opts.namePrefix);
      if (opts?.nameSuffix) params.set('nameSuffix', opts.nameSuffix);
      if (opts?.descriptionPrefix) params.set('descriptionPrefix', opts.descriptionPrefix);
      if (opts?.descriptionSuffix) params.set('descriptionSuffix', opts.descriptionSuffix);
      if (opts?.hasCategory !== undefined) {
        params.set('hasCategory', String(opts.hasCategory));
      }
      if (opts?.hasDescription !== undefined) {
        params.set('hasDescription', String(opts.hasDescription));
      }
      if (opts?.inStock) params.set('inStock', 'true');
      if (opts?.sort) params.set('sort', opts.sort);
      if (opts?.limit !== undefined) params.set('limit', String(opts.limit));
      if (opts?.offset !== undefined) params.set('offset', String(opts.offset));
      if (opts?.minPricePaisa !== undefined) {
        params.set('minPricePaisa', String(opts.minPricePaisa));
      }
      if (opts?.maxPricePaisa !== undefined) {
        params.set('maxPricePaisa', String(opts.maxPricePaisa));
      }
      if (opts?.excludeCategory) params.set('excludeCategory', opts.excludeCategory);
      if (opts?.excludeCategoryPrefix) params.set('excludeCategoryPrefix', opts.excludeCategoryPrefix);
      if (opts?.excludeCategorySuffix) params.set('excludeCategorySuffix', opts.excludeCategorySuffix);
      if (opts?.excludeCategoryContains) params.set('excludeCategoryContains', opts.excludeCategoryContains);
      if (opts?.nameContains) params.set('nameContains', opts.nameContains);
      if (opts?.categoryContains) params.set('categoryContains', opts.categoryContains);
      if (opts?.descriptionContains) params.set('descriptionContains', opts.descriptionContains);
      if (opts?.excludeNameContains) params.set('excludeNameContains', opts.excludeNameContains);
      if (opts?.excludeDescriptionContains) {
        params.set('excludeDescriptionContains', opts.excludeDescriptionContains);
      }
      if (opts?.description) params.set('description', opts.description);
      if (opts?.excludeNamePrefix) params.set('excludeNamePrefix', opts.excludeNamePrefix);
      if (opts?.excludeNameSuffix) params.set('excludeNameSuffix', opts.excludeNameSuffix);
      if (opts?.productIdPrefix) params.set('productIdPrefix', opts.productIdPrefix);
      if (opts?.productIdSuffix) params.set('productIdSuffix', opts.productIdSuffix);
      if (opts?.brand) params.set('brand', opts.brand);
      return request<CatalogSearchResult>('GET', `/catalog/search?${params.toString()}`);
    },
    searchGlobal: (opts) => {
      const params = new URLSearchParams();
      if (opts?.q) params.set('q', opts.q);
      if (opts?.mode) params.set('mode', opts.mode);
      if (opts?.category) params.set('category', opts.category);
      if (opts?.brand) params.set('brand', opts.brand);
      if (opts?.inStock) params.set('inStock', 'true');
      if (opts?.sort) params.set('sort', opts.sort);
      if (opts?.limit !== undefined) params.set('limit', String(opts.limit));
      if (opts?.offset !== undefined) params.set('offset', String(opts.offset));
      if (opts?.minPricePaisa !== undefined) {
        params.set('minPricePaisa', String(opts.minPricePaisa));
      }
      if (opts?.maxPricePaisa !== undefined) {
        params.set('maxPricePaisa', String(opts.maxPricePaisa));
      }
      const q = params.toString() ? `?${params.toString()}` : '';
      return request<CatalogGlobalSearchResult>('GET', `/catalog/search/global${q}`);
    },
    getCart: (opts) => {
      const params = new URLSearchParams();
      if (opts?.includeMeta) params.set('includeMeta', 'true');
      if (opts?.includeStock) params.set('includeStock', 'true');
      const q = params.toString() ? `?${params.toString()}` : '';
      return request<
        Cart & { lineCount?: number; itemCount?: number; stock?: unknown }
      >('GET', `/cart${q}`);
    },
    getDeliveryPin: () =>
      request<{
        userId: string;
        lat: number;
        lng: number;
        citySlug: string | null;
        label?: string | null;
        updatedAt: string;
      }>('GET', '/cart/pin'),
    setDeliveryPin: (input) =>
      request<{
        userId: string;
        lat: number;
        lng: number;
        citySlug: string | null;
        label?: string | null;
        updatedAt: string;
      }>('PUT', '/cart/pin', input),
    clearDeliveryPin: () => request<{ cleared: true }>('DELETE', '/cart/pin'),
    listDeliveryPins: (opts) => {
      const params = new URLSearchParams();
      if (opts?.sort) params.set('sort', opts.sort);
      if (opts?.citySlug) params.set('citySlug', opts.citySlug);
      if (opts?.limit !== undefined) params.set('limit', String(opts.limit));
      if (opts?.offset !== undefined) params.set('offset', String(opts.offset));
      if (opts?.labelPrefix) params.set('labelPrefix', opts.labelPrefix);
      if (opts?.hasLabel !== undefined) params.set('hasLabel', String(opts.hasLabel));
      if (opts?.citySlugPrefix) params.set('citySlugPrefix', opts.citySlugPrefix);
      if (opts?.labelSuffix) params.set('labelSuffix', opts.labelSuffix);
      if (opts?.citySlugSuffix) params.set('citySlugSuffix', opts.citySlugSuffix);
      if (opts?.hasCitySlug !== undefined) {
        params.set('hasCitySlug', String(opts.hasCitySlug));
      if (opts?.excludeCitySlug) params.set('excludeCitySlug', opts.excludeCitySlug);
      if (opts?.excludeCitySlugPrefix) params.set('excludeCitySlugPrefix', opts.excludeCitySlugPrefix);
      if (opts?.excludeCitySlugSuffix) params.set('excludeCitySlugSuffix', opts.excludeCitySlugSuffix);
      if (opts?.excludeLabelPrefix) params.set('excludeLabelPrefix', opts.excludeLabelPrefix);
      if (opts?.excludeLabelSuffix) params.set('excludeLabelSuffix', opts.excludeLabelSuffix);
      if (opts?.excludeLabelContains) params.set('excludeLabelContains', opts.excludeLabelContains);
      if (opts?.labelContains) params.set('labelContains', opts.labelContains);
      if (opts?.citySlugContains) params.set('citySlugContains', opts.citySlugContains);
      if (opts?.excludeCitySlugContains) params.set('excludeCitySlugContains', opts.excludeCitySlugContains);
      }
      const q = params.toString() ? `?${params.toString()}` : '';
      return request<{
        userId: string;
        items: {
          id: string;
          lat: number;
          lng: number;
          citySlug: string | null;
          label: string | null;
          updatedAt: string;
        }[];
        updatedAt: string;
      }>('GET', `/cart/pins${q}`);
    },
    addDeliveryPin: (input) =>
      request<{
        userId: string;
        items: {
          id: string;
          lat: number;
          lng: number;
          citySlug: string | null;
          label: string | null;
          updatedAt: string;
        }[];
        updatedAt: string;
      }>('POST', '/cart/pins', input),
    removeDeliveryPin: (addressId) =>
      request<{
        userId: string;
        items: {
          id: string;
          lat: number;
          lng: number;
          citySlug: string | null;
          label: string | null;
          updatedAt: string;
        }[];
        updatedAt: string;
      }>('DELETE', `/cart/pins/${addressId}`),
    clearDeliveryPins: () =>
      request<{
        userId: string;
        items: {
          id: string;
          lat: number;
          lng: number;
          citySlug: string | null;
          label: string | null;
          updatedAt: string;
        }[];
        updatedAt: string;
      }>('DELETE', '/cart/pins'),
    updateDeliveryPin: (
      addressId: string,
      input: {
        lat?: number;
        lng?: number;
        citySlug?: string | null;
        label?: string | null;
      },
    ) =>
      request<{
        userId: string;
        items: {
          id: string;
          lat: number;
          lng: number;
          citySlug: string | null;
          label: string | null;
          updatedAt: string;
        }[];
        updatedAt: string;
      }>('PATCH', `/cart/pins/${addressId}`, input),
    useDeliveryPin: (addressId) =>
      request<{
        pin: {
          userId: string;
          lat: number;
          lng: number;
          citySlug: string | null;
          label?: string | null;
          updatedAt: string;
        };
        book: {
          userId: string;
          items: {
            id: string;
            lat: number;
            lng: number;
            citySlug: string | null;
            label: string | null;
            updatedAt: string;
          }[];
          updatedAt: string;
        };
      }>('POST', `/cart/pins/${addressId}/use`),
    checkCartStock: (opts) => {
      const params = new URLSearchParams();
      if (opts?.shortOnly) params.set('shortOnly', 'true');
      const q = params.toString() ? `?${params.toString()}` : '';
      return request<{
        ok: boolean;
        storeId: string | null;
        lines: {
          productId: string;
          quantity: number;
          available: number;
          ok: boolean;
        }[];
      }>('GET', `/cart/stock-check${q}`);
    },
    trimCartStock: () =>
      request<{
        cart: Cart;
        trimmed: number;
        removed: number;
        stock: {
          ok: boolean;
          storeId: string | null;
          lines: {
            productId: string;
            quantity: number;
            available: number;
            ok: boolean;
          }[];
        };
      }>('POST', '/cart/trim-stock'),
    replaceCart: (storeId, items) => request<Cart>('PUT', '/cart', { storeId, items }),
    addCartItem: (storeId: string, productId: string, quantity = 1, customizations?: { name: string; value: string; pricePaisa?: number }[], idempotencyKey?: string) =>
      request<Cart>('POST', '/cart/items', { storeId, productId, quantity, customizations }, idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined),
    setCartItemQuantity: (productId, quantity) =>
      request<Cart>('PATCH', `/cart/items/${productId}`, { quantity }),
    setCartItemQuantities: (items) =>
      request<Cart>('PATCH', '/cart/items', { items }),
    removeCartItem: (productId) => request<Cart>('DELETE', `/cart/items/${productId}`),
    clearCart: () => request<Cart>('DELETE', '/cart'),
    applyPromo: (code) => request<PromoPreview>('POST', '/cart/apply-promo', { code }),
    listFavorites: (opts) => {
      const params = new URLSearchParams();
      if (opts?.storeId) params.set('storeId', opts.storeId);
      if (opts?.limit !== undefined) params.set('limit', String(opts.limit));
      if (opts?.offset !== undefined) params.set('offset', String(opts.offset));
      if (opts?.q) params.set('q', opts.q);
      if (opts?.sort) params.set('sort', opts.sort);
      if (opts?.productIdPrefix) params.set('productIdPrefix', opts.productIdPrefix);
      if (opts?.productId) params.set('productId', opts.productId);
      if (opts?.productIdSuffix) params.set('productIdSuffix', opts.productIdSuffix);
      if (opts?.excludeProductId) params.set('excludeProductId', opts.excludeProductId);
      if (opts?.excludeStoreId) params.set('excludeStoreId', opts.excludeStoreId);
      if (opts?.excludeStoreIdPrefix) params.set('excludeStoreIdPrefix', opts.excludeStoreIdPrefix);
      if (opts?.excludeStoreIdSuffix) params.set('excludeStoreIdSuffix', opts.excludeStoreIdSuffix);
      if (opts?.excludeStoreIdContains) params.set('excludeStoreIdContains', opts.excludeStoreIdContains);
      if (opts?.excludeProductIdContains) params.set('excludeProductIdContains', opts.excludeProductIdContains);
      if (opts?.productIdContains) params.set('productIdContains', opts.productIdContains);
      if (opts?.storeIdContains) params.set('storeIdContains', opts.storeIdContains);
      if (opts?.excludeProductIdPrefix) params.set('excludeProductIdPrefix', opts.excludeProductIdPrefix);
      if (opts?.excludeProductIdSuffix) params.set('excludeProductIdSuffix', opts.excludeProductIdSuffix);
      if (opts?.storeIdPrefix) params.set('storeIdPrefix', opts.storeIdPrefix);
      if (opts?.storeIdSuffix) params.set('storeIdSuffix', opts.storeIdSuffix);
      const q = params.toString() ? `?${params.toString()}` : '';
      return request<FavoritesList>('GET', `/favorites${q}`);
    },
    addFavorite: (storeId, productId) =>
      request<FavoritesList>('POST', '/favorites', { storeId, productId }),
    removeFavorite: (productId) =>
      request<FavoritesList>('DELETE', `/favorites/${productId}`),
    clearFavorites: () =>
      request<FavoritesList & { cleared: number }>('DELETE', '/favorites'),
    favoritesToCart: (productIdOrOpts) => {
      const opts =
        typeof productIdOrOpts === 'string'
          ? { productId: productIdOrOpts }
          : (productIdOrOpts ?? {});
      const body: {
        productId?: string;
        clear?: boolean;
        storeId?: string;
        quantity?: number;
      } = {};
      if (opts.productId) body.productId = opts.productId;
      if (opts.clear) body.clear = true;
      if (opts.storeId) body.storeId = opts.storeId;
      if (opts.quantity !== undefined) body.quantity = opts.quantity;
      return request<{
        cart: Cart;
        added: number;
        storeId: string;
        skipped: number;
        cleared?: number;
      }>('POST', '/favorites/to-cart', Object.keys(body).length ? body : {});
    },
    quoteCartCheckout: (opts) =>
      request<CheckoutQuote>('POST', '/cart/quote', opts ?? {}),
    checkoutCart: (opts) => {
      const body: {
        citySlug?: string;
        lat?: number;
        lng?: number;
        tipPaisa?: number;
        deliveryNoteCode?: string;
        cookingInstructions?: string;
        noCutlery?: boolean;
        promoCode?: string;
        deliveryNote?: string;
        paymentMethod?: 'PREPAID' | 'COD';
        quoteId: string;
        signal?: AbortSignal;
      } = { quoteId: opts.quoteId };
      if (opts.citySlug) body.citySlug = opts.citySlug;
      if (opts.lat !== undefined) body.lat = opts.lat;
      if (opts.lng !== undefined) body.lng = opts.lng;
      if (opts.tipPaisa !== undefined) body.tipPaisa = opts.tipPaisa;
      if (opts.promoCode) body.promoCode = opts.promoCode;
      if (opts.cookingInstructions) body.cookingInstructions = opts.cookingInstructions;
      if (opts.noCutlery) body.noCutlery = true;
      if (opts.deliveryNote) body.deliveryNote = opts.deliveryNote;
      if (opts.deliveryNoteCode) body.deliveryNoteCode = opts.deliveryNoteCode;
      if (opts.paymentMethod) body.paymentMethod = opts.paymentMethod;
      return request<{
        order: {
          id: string;
          status: string;
          totalPaisa: number;
          deliveryNote?: string | null;
          deliveryNoteCode?: string | null;
        };
        cart: Cart;
        pricing?: {
          citySlug: string | null;
          deliveryFeePaisa: number;
          freeDeliveryAbovePaisa: number;
          subtotalPaisa: number;
          appliedDeliveryFeePaisa: number;
          freeDeliveryApplied: boolean;
          tipPaisa?: number;
          promoCode?: string | null;
          discountPaisa?: number;
          stockTrimmed?: number;
          stockRemoved?: number;
          pinApplied?: boolean;
          lat?: number | null;
          lng?: number | null;
        };
      }>('POST', '/cart/checkout', Object.keys(body).length ? body : {}, undefined, opts.signal);
    },
    listPromos: (opts) => {
      const params = new URLSearchParams();
      if (opts?.includeDisabled) params.set('includeDisabled', 'true');
      if (opts?.q) params.set('q', opts.q);
      if (opts?.kind) params.set('kind', opts.kind);
      if (opts?.limit !== undefined) params.set('limit', String(opts.limit));
      if (opts?.offset !== undefined) params.set('offset', String(opts.offset));
      if (opts?.sort) params.set('sort', opts.sort);
      if (opts?.minDiscountPaisa !== undefined) {
        params.set('minDiscountPaisa', String(opts.minDiscountPaisa));
      }
      if (opts?.maxDiscountPaisa !== undefined) {
        params.set('maxDiscountPaisa', String(opts.maxDiscountPaisa));
      }
      if (opts?.minDiscountPercent !== undefined) {
        params.set('minDiscountPercent', String(opts.minDiscountPercent));
      }
      if (opts?.codePrefix) params.set('codePrefix', opts.codePrefix);
      if (opts?.maxDiscountPercent !== undefined) {
        params.set('maxDiscountPercent', String(opts.maxDiscountPercent));
      }
      if (opts?.codeSuffix) params.set('codeSuffix', opts.codeSuffix);
      if (opts?.hasPercentDiscount !== undefined) {
        params.set('hasPercentDiscount', String(opts.hasPercentDiscount));
      }
      if (opts?.hasFixedDiscount !== undefined) {
        params.set('hasFixedDiscount', String(opts.hasFixedDiscount));
      }
      if (opts?.excludeKind) params.set('excludeKind', opts.excludeKind);
      if (opts?.kindPrefix) params.set('kindPrefix', opts.kindPrefix);
      if (opts?.excludeKindPrefix) params.set('excludeKindPrefix', opts.excludeKindPrefix);
      if (opts?.excludeKindSuffix) params.set('excludeKindSuffix', opts.excludeKindSuffix);
      if (opts?.excludeCodeContains) params.set('excludeCodeContains', opts.excludeCodeContains);
      if (opts?.codeContains) params.set('codeContains', opts.codeContains);
      if (opts?.kindContains) params.set('kindContains', opts.kindContains);
      if (opts?.descriptionContains) params.set('descriptionContains', opts.descriptionContains);
      if (opts?.description) params.set('description', opts.description);
      if (opts?.excludeCodePrefix) params.set('excludeCodePrefix', opts.excludeCodePrefix);
      if (opts?.excludeCodeSuffix) params.set('excludeCodeSuffix', opts.excludeCodeSuffix);
      const q = params.toString() ? `?${params.toString()}` : '';
      return request<PromoCode[]>(`GET`, `/config/promos${q}`);
    },
    getPromo: (code) =>
      request<PromoCode>('GET', `/config/promos/${encodeURIComponent(code)}`),
    updatePromo: (code, patch) =>
      request<PromoCode>('PATCH', `/config/promos/${encodeURIComponent(code)}`, patch),
    reorderCart: (orderId) =>
      request<{ cart: Cart; sourceOrderId: string }>(
        'POST',
        '/cart/reorder',
        orderId ? { orderId } : {},
      ),
    reorderBest: () =>
      request<{
        cart: Cart;
        sourceOrderId: string;
        candidate: {
          orderId: string;
          storeId: string;
          status: string;
          createdAt?: string;
          items: { productId: string; quantity: number }[];
        };
      }>('POST', '/cart/reorder-ai', {}),
    listSessions: () => request('GET', '/auth/sessions'),
    revokeSession: (sessionId) => request('DELETE', `/auth/sessions/${encodeURIComponent(sessionId)}`),
    deleteAccount: () => request<{ ok: boolean }>('DELETE', '/auth/me'),
    listCredentials: () => request('GET', '/auth/passkey/credentials'),
    deleteCredential: (credentialId) =>
      request('DELETE', `/auth/passkey/credentials/${encodeURIComponent(credentialId)}`),
    loginHistory: () => request('GET', '/auth/history'),
    gourmetSection: () => request('GET', '/gourmet/section'),
    assistantPlan: (query, budgetPaisa, vegOnly, prior, storeId) =>
      request('POST', '/assistant/plan', {
        query,
        budgetPaisa,
        vegOnly,
        priorQuery: prior?.query,
        priorLines: prior?.lines,
        storeId,
      }),
    listSupplyOrders: () => request('GET', '/supplier/orders'),
    transitionSupplyOrder: (id, to) => request('POST', `/supplier/orders/${encodeURIComponent(id)}/transition`, { to }),
    listSupplierStatements: () => request('GET', '/supplier/statements'),
    listReplenishments: async (opts) => {
      const params = new URLSearchParams();
      if (opts?.storeId) params.set('storeId', opts.storeId);
      if (opts?.status) params.set('status', opts.status);
      const qs = params.toString();
      const response = await request<{ replenishments: ReplenishmentRecord[] }>(
        'GET',
        `/supplier/replenishments${qs ? `?${qs}` : ''}`,
      );
      return response.replenishments;
    },
    createReplenishment: (input) => request('POST', '/supplier/replenishments', input),
    receiveReplenishment: (input) => request('POST', '/supplier/receipts', input),
    drStatus: () => request('GET', '/dr/status'),
    drTick: () => request('POST', '/dr/tick'),
    curateProduct: (productId, rank, badge, pricePaisa) =>
      request('POST', '/gourmet/curate', { productId, rank, badge, pricePaisa }),
    runExperiment: (metric, baseline, variant, mdePct) =>
      request('POST', '/experiments/run', { metric, baseline, variant, mdePct }),
    listPharmacies: () => request('GET', '/pharmacy/pharmacies'),
    listPharmacyItems: (pharmacyId) => request('GET', `/pharmacy/pharmacies/${encodeURIComponent(pharmacyId)}/items`),
    submitPrescription: (issuedBy, expiresAt, coversItemIds) =>
      request('POST', '/pharmacy/prescriptions', { issuedBy, expiresAt, coversItemIds }),
    listAllPrescriptions: () => request('GET', '/pharmacy/prescriptions'),
    reviewPrescription: (id, status) => request('POST', `/pharmacy/prescriptions/${encodeURIComponent(id)}/review`, { status }),
    createPharmacyOrder: (pharmacyId, items) => request('POST', '/pharmacy/orders', { pharmacyId, items }),
    listCities: (opts) => {
      const params = new URLSearchParams();
      if (opts?.q) params.set('q', opts.q);
      if (opts?.limit !== undefined) params.set('limit', String(opts.limit));
      if (opts?.offset !== undefined) params.set('offset', String(opts.offset));
      if (opts?.maxSlaMinutes !== undefined) {
        params.set('maxSlaMinutes', String(opts.maxSlaMinutes));
      }
      if (opts?.minSlaMinutes !== undefined) {
        params.set('minSlaMinutes', String(opts.minSlaMinutes));
      }
      if (opts?.minRadiusKm !== undefined) {
        params.set('minRadiusKm', String(opts.minRadiusKm));
      }
      if (opts?.maxRadiusKm !== undefined) {
        params.set('maxRadiusKm', String(opts.maxRadiusKm));
      }
      if (opts?.sort) params.set('sort', opts.sort);
      if (opts?.hasDefaultStore !== undefined) {
        params.set('hasDefaultStore', String(opts.hasDefaultStore));
      }
      if (opts?.maxDeliveryFeePaisa !== undefined) {
        params.set('maxDeliveryFeePaisa', String(opts.maxDeliveryFeePaisa));
      }
      if (opts?.minDeliveryFeePaisa !== undefined) {
        params.set('minDeliveryFeePaisa', String(opts.minDeliveryFeePaisa));
      }
      if (opts?.maxFreeDeliveryAbovePaisa !== undefined) {
        params.set('maxFreeDeliveryAbovePaisa', String(opts.maxFreeDeliveryAbovePaisa));
      }
      if (opts?.minFreeDeliveryAbovePaisa !== undefined) {
        params.set('minFreeDeliveryAbovePaisa', String(opts.minFreeDeliveryAbovePaisa));
      }
      if (opts?.slugPrefix) params.set('slugPrefix', opts.slugPrefix);
      if (opts?.namePrefix) params.set('namePrefix', opts.namePrefix);
      if (opts?.slugSuffix) params.set('slugSuffix', opts.slugSuffix);
      if (opts?.nameSuffix) params.set('nameSuffix', opts.nameSuffix);
      if (opts?.hasFreeDelivery !== undefined) {
        params.set('hasFreeDelivery', String(opts.hasFreeDelivery));
      }
      if (opts?.timezone) params.set('timezone', opts.timezone);
      if (opts?.currency) params.set('currency', opts.currency);
      if (opts?.excludeTimezone) params.set('excludeTimezone', opts.excludeTimezone);
      if (opts?.excludeCurrency) params.set('excludeCurrency', opts.excludeCurrency);
      if (opts?.excludeSlugPrefix) params.set('excludeSlugPrefix', opts.excludeSlugPrefix);
      if (opts?.excludeSlug) params.set('excludeSlug', opts.excludeSlug);
      if (opts?.excludeSlugSuffix) params.set('excludeSlugSuffix', opts.excludeSlugSuffix);
      if (opts?.excludeTimezonePrefix) params.set('excludeTimezonePrefix', opts.excludeTimezonePrefix);
      if (opts?.excludeNamePrefix) params.set('excludeNamePrefix', opts.excludeNamePrefix);
      if (opts?.excludeNameSuffix) params.set('excludeNameSuffix', opts.excludeNameSuffix);
      if (opts?.excludeSlugContains) params.set('excludeSlugContains', opts.excludeSlugContains);
      if (opts?.excludeTimezoneSuffix) params.set('excludeTimezoneSuffix', opts.excludeTimezoneSuffix);
      if (opts?.excludeNameContains) params.set('excludeNameContains', opts.excludeNameContains);
      if (opts?.excludeCurrencyPrefix) params.set('excludeCurrencyPrefix', opts.excludeCurrencyPrefix);
      if (opts?.slugContains) params.set('slugContains', opts.slugContains);
      if (opts?.nameContains) params.set('nameContains', opts.nameContains);
      if (opts?.currencyContains) params.set('currencyContains', opts.currencyContains);
      if (opts?.timezoneContains) params.set('timezoneContains', opts.timezoneContains);
      if (opts?.excludeCurrencySuffix) params.set('excludeCurrencySuffix', opts.excludeCurrencySuffix);
      if (opts?.excludeTimezoneContains) params.set('excludeTimezoneContains', opts.excludeTimezoneContains);
      if (opts?.timezonePrefix) params.set('timezonePrefix', opts.timezonePrefix);
      if (opts?.timezoneSuffix) params.set('timezoneSuffix', opts.timezoneSuffix);
      if (opts?.currencyPrefix) params.set('currencyPrefix', opts.currencyPrefix);
      if (opts?.currencySuffix) params.set('currencySuffix', opts.currencySuffix);
      if (opts?.name) params.set('name', opts.name);
      if (opts?.exactSlaMinutes !== undefined) {
        params.set('exactSlaMinutes', String(opts.exactSlaMinutes));
      }
      if (opts?.exactRadiusKm !== undefined) {
        params.set('exactRadiusKm', String(opts.exactRadiusKm));
      }
      if (opts?.exactDeliveryFeePaisa !== undefined) {
        params.set('exactDeliveryFeePaisa', String(opts.exactDeliveryFeePaisa));
      }
      if (opts?.slug) params.set('slug', opts.slug);
      if (opts?.excludeName) params.set('excludeName', opts.excludeName);
      if (opts?.exactFreeDeliveryAbovePaisa !== undefined) {
        params.set(
          'exactFreeDeliveryAbovePaisa',
          String(opts.exactFreeDeliveryAbovePaisa),
        );
      }
      const q = params.toString() ? `?${params.toString()}` : '';
      return request<CityConfig[]>('GET', `/config/cities${q}`);
    },
    getCity: (slug) => request<CityConfig>('GET', `/config/cities/${encodeURIComponent(slug)}`),
    updateCity: (slug, patch) =>
      request<CityConfig>('PATCH', `/config/cities/${encodeURIComponent(slug)}`, patch),
    checkServiceability: (opts) => {
      const q = new URLSearchParams({
        lat: String(opts.lat),
        lng: String(opts.lng),
      });
      if (opts.citySlug) q.set('citySlug', opts.citySlug);
      if (opts.storeId) q.set('storeId', opts.storeId);
      return request<ServiceabilityResult>('GET', `/config/serviceability?${q}`);
    },
    listFlags: (opts) => {
      const params = new URLSearchParams();
      if (opts?.enabled !== undefined) params.set('enabled', String(opts.enabled));
      if (opts?.q) params.set('q', opts.q);
      if (opts?.limit !== undefined) params.set('limit', String(opts.limit));
      if (opts?.offset !== undefined) params.set('offset', String(opts.offset));
      if (opts?.killSwitch !== undefined) {
        params.set('killSwitch', String(opts.killSwitch));
      }
      if (opts?.sort) params.set('sort', opts.sort);
      if (opts?.keyPrefix) params.set('keyPrefix', opts.keyPrefix);
      if (opts?.keySuffix) params.set('keySuffix', opts.keySuffix);
      if (opts?.descriptionPrefix) params.set('descriptionPrefix', opts.descriptionPrefix);
      if (opts?.descriptionSuffix) params.set('descriptionSuffix', opts.descriptionSuffix);
      if (opts?.key) params.set('key', opts.key);
      if (opts?.excludeKey) params.set('excludeKey', opts.excludeKey);
      if (opts?.excludeKeyPrefix) params.set('excludeKeyPrefix', opts.excludeKeyPrefix);
      if (opts?.excludeKeySuffix) params.set('excludeKeySuffix', opts.excludeKeySuffix);
      if (opts?.excludeKeyContains) params.set('excludeKeyContains', opts.excludeKeyContains);
      if (opts?.excludeDescriptionContains) params.set('excludeDescriptionContains', opts.excludeDescriptionContains);
      if (opts?.excludeDescriptionPrefix) params.set('excludeDescriptionPrefix', opts.excludeDescriptionPrefix);
      if (opts?.excludeDescriptionSuffix) params.set('excludeDescriptionSuffix', opts.excludeDescriptionSuffix);
      if (opts?.keyContains) params.set('keyContains', opts.keyContains);
      if (opts?.descriptionContains) params.set('descriptionContains', opts.descriptionContains);
      if (opts?.description) params.set('description', opts.description);
      if (opts?.excludeDescription) params.set('excludeDescription', opts.excludeDescription);
      const q = params.toString() ? `?${params.toString()}` : '';
      return request<FeatureFlag[]>('GET', `/config/flags${q}`);
    },
    getFlag: (key) => request<FeatureFlag>('GET', `/config/flags/${encodeURIComponent(key)}`),
    updateFlag: (key, patch) =>
      request<FeatureFlag>('PATCH', `/config/flags/${encodeURIComponent(key)}`, patch),
    listNotifications: (opts) => {
      const params = new URLSearchParams();
      if (opts?.limit !== undefined) params.set('limit', String(opts.limit));
      if (opts?.unreadOnly) params.set('unreadOnly', 'true');
      if (opts?.type) params.set('type', opts.type);
      if (opts?.offset !== undefined) params.set('offset', String(opts.offset));
      if (opts?.since) params.set('since', opts.since);
      if (opts?.until) params.set('until', opts.until);
      if (opts?.typePrefix) params.set('typePrefix', opts.typePrefix);
      if (opts?.sort) params.set('sort', opts.sort);
      if (opts?.q) params.set('q', opts.q);
      if (opts?.readOnly) params.set('readOnly', 'true');
      if (opts?.typeSuffix) params.set('typeSuffix', opts.typeSuffix);
      if (opts?.titlePrefix) params.set('titlePrefix', opts.titlePrefix);
      if (opts?.bodyPrefix) params.set('bodyPrefix', opts.bodyPrefix);
      if (opts?.titleSuffix) params.set('titleSuffix', opts.titleSuffix);
      if (opts?.bodySuffix) params.set('bodySuffix', opts.bodySuffix);
      if (opts?.excludeType) params.set('excludeType', opts.excludeType);
      if (opts?.excludeTypePrefix) params.set('excludeTypePrefix', opts.excludeTypePrefix);
      if (opts?.excludeTypeSuffix) params.set('excludeTypeSuffix', opts.excludeTypeSuffix);
      if (opts?.excludeTitlePrefix) params.set('excludeTitlePrefix', opts.excludeTitlePrefix);
      if (opts?.excludeTitleSuffix) params.set('excludeTitleSuffix', opts.excludeTitleSuffix);
      if (opts?.excludeBodyPrefix) params.set('excludeBodyPrefix', opts.excludeBodyPrefix);
      if (opts?.excludeBodySuffix) params.set('excludeBodySuffix', opts.excludeBodySuffix);
      if (opts?.excludeTypeContains) params.set('excludeTypeContains', opts.excludeTypeContains);
      if (opts?.excludeTitleContains) params.set('excludeTitleContains', opts.excludeTitleContains);
      if (opts?.excludeBodyContains) params.set('excludeBodyContains', opts.excludeBodyContains);
      if (opts?.typeContains) params.set('typeContains', opts.typeContains);
      if (opts?.titleContains) params.set('titleContains', opts.titleContains);
      if (opts?.bodyContains) params.set('bodyContains', opts.bodyContains);
      if (opts?.status) params.set('status', opts.status);
      if (opts?.excludeStatus) params.set('excludeStatus', opts.excludeStatus);
      if (opts?.statusContains) params.set('statusContains', opts.statusContains);
      if (opts?.excludeStatusContains) params.set('excludeStatusContains', opts.excludeStatusContains);
      if (opts?.title) params.set('title', opts.title);
      if (opts?.body) params.set('body', opts.body);
      const q = params.toString() ? `?${params.toString()}` : '';
      return request<Notification[]>('GET', `/notifications${q}`);
    },
    getNotification: (id) => request<Notification>('GET', `/notifications/${id}`),
    markNotificationRead: (id) => request<Notification>('PATCH', `/notifications/${id}/read`),
    markNotificationUnread: (id) =>
      request<Notification>('PATCH', `/notifications/${id}/unread`),
    deleteNotification: (id) =>
      request<{ deleted: true; id: string }>('DELETE', `/notifications/${id}`),
    getNotificationUnreadCount: (opts) => {
      const params = new URLSearchParams();
      if (opts?.type) params.set('type', opts.type);
      if (opts?.typePrefix) params.set('typePrefix', opts.typePrefix);
      if (opts?.since) params.set('since', opts.since);
      if (opts?.until) params.set('until', opts.until);
      const q = params.toString() ? `?${params.toString()}` : '';
      return request<{ unread: number }>('GET', `/notifications/unread-count${q}`);
    },
    markAllNotificationsRead: () =>
      request<{ updated: number }>('POST', '/notifications/read-all'),
    clearAllNotifications: () =>
      request<{ deleted: number }>('DELETE', '/notifications'),
    getNotificationPreferences: () =>
      request<{ push: boolean; sms: boolean; email: boolean; quietStart: string | null; quietEnd: string | null }>('GET', '/notifications/preferences'),
    updateNotificationPreferences: (prefs) =>
      request<{ push: boolean; sms: boolean; email: boolean; quietStart: string | null; quietEnd: string | null }>('PUT', '/notifications/preferences', prefs),
    registerDeviceToken: (token, platform) =>
      request<unknown>('PUT', '/notifications/devices', { token, platform }),
    unregisterDeviceToken: (token) =>
      request<{ deleted: number }>('DELETE', '/notifications/devices', { token }),
    listDispatchQueue: (opts) => {
      const params = new URLSearchParams();
      if (opts?.limit !== undefined) params.set('limit', String(opts.limit));
      if (opts?.status) params.set('status', opts.status);
      if (opts?.offset !== undefined) params.set('offset', String(opts.offset));
      if (opts?.sort) params.set('sort', opts.sort);
      if (opts?.minTotalPaisa !== undefined) {
        params.set('minTotalPaisa', String(opts.minTotalPaisa));
      }
      if (opts?.maxTotalPaisa !== undefined) {
        params.set('maxTotalPaisa', String(opts.maxTotalPaisa));
      }
      if (opts?.storeIdPrefix) params.set('storeIdPrefix', opts.storeIdPrefix);
      if (opts?.statusSuffix) params.set('statusSuffix', opts.statusSuffix);
      if (opts?.storeIdSuffix) params.set('storeIdSuffix', opts.storeIdSuffix);
      if (opts?.statusPrefix) params.set('statusPrefix', opts.statusPrefix);
      if (opts?.buyerIdPrefix) params.set('buyerIdPrefix', opts.buyerIdPrefix);
      if (opts?.buyerIdSuffix) params.set('buyerIdSuffix', opts.buyerIdSuffix);
      if (opts?.excludeBuyerIdPrefix) params.set('excludeBuyerIdPrefix', opts.excludeBuyerIdPrefix);
      if (opts?.excludeBuyerIdSuffix) params.set('excludeBuyerIdSuffix', opts.excludeBuyerIdSuffix);
      if (opts?.excludeStoreIdPrefix) params.set('excludeStoreIdPrefix', opts.excludeStoreIdPrefix);
      if (opts?.excludeStoreIdSuffix) params.set('excludeStoreIdSuffix', opts.excludeStoreIdSuffix);
      if (opts?.excludeStoreIdContains) params.set('excludeStoreIdContains', opts.excludeStoreIdContains);
      if (opts?.excludeBuyerIdContains) params.set('excludeBuyerIdContains', opts.excludeBuyerIdContains);
      if (opts?.excludeStatusContains) params.set('excludeStatusContains', opts.excludeStatusContains);
      if (opts?.buyerIdContains) params.set('buyerIdContains', opts.buyerIdContains);
      if (opts?.storeIdContains) params.set('storeIdContains', opts.storeIdContains);
      if (opts?.statusContains) params.set('statusContains', opts.statusContains);
      if (opts?.excludeStoreId) params.set('excludeStoreId', opts.excludeStoreId);
      if (opts?.excludeStatusPrefix) params.set('excludeStatusPrefix', opts.excludeStatusPrefix);
      if (opts?.excludeStatusSuffix) params.set('excludeStatusSuffix', opts.excludeStatusSuffix);
      if (opts?.excludeStatus) params.set('excludeStatus', opts.excludeStatus);
      const q = params.toString() ? `?${params.toString()}` : '';
      return request<DispatchQueueItem[]>('GET', `/dispatch/queue${q}`);
    },
    listMyDispatchAssignments: (riderId, opts) => {
      const params = new URLSearchParams();
      if (riderId) params.set('riderId', riderId);
      if (opts?.limit !== undefined) params.set('limit', String(opts.limit));
      if (opts?.status) params.set('status', opts.status);
      if (opts?.offset !== undefined) params.set('offset', String(opts.offset));
      if (opts?.sort) params.set('sort', opts.sort);
      if (opts?.storeId) params.set('storeId', opts.storeId);
      if (opts?.minTotalPaisa !== undefined) {
        params.set('minTotalPaisa', String(opts.minTotalPaisa));
      }
      if (opts?.maxTotalPaisa !== undefined) {
        params.set('maxTotalPaisa', String(opts.maxTotalPaisa));
      }
      if (opts?.statusPrefix) params.set('statusPrefix', opts.statusPrefix);
      if (opts?.statusSuffix) params.set('statusSuffix', opts.statusSuffix);
      if (opts?.excludeStatus) params.set('excludeStatus', opts.excludeStatus);
      if (opts?.excludeStatusPrefix) params.set('excludeStatusPrefix', opts.excludeStatusPrefix);
      if (opts?.storeIdPrefix) params.set('storeIdPrefix', opts.storeIdPrefix);
      if (opts?.excludeStoreIdPrefix) params.set('excludeStoreIdPrefix', opts.excludeStoreIdPrefix);
      if (opts?.excludeStoreIdSuffix) params.set('excludeStoreIdSuffix', opts.excludeStoreIdSuffix);
      if (opts?.excludeStoreIdContains) params.set('excludeStoreIdContains', opts.excludeStoreIdContains);
      if (opts?.storeIdContains) params.set('storeIdContains', opts.storeIdContains);
      if (opts?.statusContains) params.set('statusContains', opts.statusContains);
      if (opts?.excludeStatusContains) params.set('excludeStatusContains', opts.excludeStatusContains);
      if (opts?.excludeBuyerId) params.set('excludeBuyerId', opts.excludeBuyerId);
      if (opts?.buyerIdPrefix) params.set('buyerIdPrefix', opts.buyerIdPrefix);
      if (opts?.buyerIdSuffix) params.set('buyerIdSuffix', opts.buyerIdSuffix);
      if (opts?.buyerIdContains) params.set('buyerIdContains', opts.buyerIdContains);
      const q = params.toString() ? `?${params.toString()}` : '';
      return request<DispatchQueueItem[]>('GET', `/dispatch/my-assignments${q}`);
    },
    listDispatchLoads: (opts) => {
      const params = new URLSearchParams();
      if (opts?.limit !== undefined) params.set('limit', String(opts.limit));
      if (opts?.minActive !== undefined) params.set('minActive', String(opts.minActive));
      if (opts?.maxActive !== undefined) params.set('maxActive', String(opts.maxActive));
      if (opts?.withGps) params.set('withGps', 'true');
      if (opts?.sort) params.set('sort', opts.sort);
      if (opts?.offset !== undefined) params.set('offset', String(opts.offset));
      if (opts?.maxDistanceKm !== undefined) {
        params.set('maxDistanceKm', String(opts.maxDistanceKm));
      }
      if (opts?.minDistanceKm !== undefined) {
        params.set('minDistanceKm', String(opts.minDistanceKm));
      }
      if (opts?.riderIdPrefix) params.set('riderIdPrefix', opts.riderIdPrefix);
      if (opts?.riderIdSuffix) params.set('riderIdSuffix', opts.riderIdSuffix);
      if (opts?.riderId) params.set('riderId', opts.riderId);
      if (opts?.excludeRiderIdPrefix) params.set('excludeRiderIdPrefix', opts.excludeRiderIdPrefix);
      if (opts?.excludeRiderIdSuffix) params.set('excludeRiderIdSuffix', opts.excludeRiderIdSuffix);
      if (opts?.zeroActive) params.set('zeroActive', 'true');
      if (opts?.hasActive) params.set('hasActive', 'true');
      if (opts?.withDistance) params.set('withDistance', 'true');
      if (opts?.withoutDistance) params.set('withoutDistance', 'true');
      if (opts?.zeroDistance) params.set('zeroDistance', 'true');
      if (opts?.exactActive !== undefined) params.set('exactActive', String(opts.exactActive));
      if (opts?.exactDistanceKm !== undefined) params.set('exactDistanceKm', String(opts.exactDistanceKm));
      const q = params.toString() ? `?${params.toString()}` : '';
      return request<RiderLoad[]>('GET', `/dispatch/loads${q}`);
    },
    listModerationQueue: (status) => {
      const query = status ? `?status=${encodeURIComponent(status)}` : '';
      return request<ModerationQueueItem[]>('GET', `/moderation/queue${query}`);
    },
    getOpsMetrics: () => request('GET', '/ops/metrics'),
    getOpsAlerts: () => request('GET', '/ops/alerts'),
    updateDispatchLocation: (lat: number, lng: number, vehicleType?: string, telemetry?) =>
      request<RiderLocation>('POST', '/dispatch/location', {
        lat,
        lng,
        ...(vehicleType !== undefined ? { vehicleType } : {}),
        ...(telemetry ?? {}),
      }),
    getDispatchLocation: (riderId) =>
      request<RiderLocation>('GET', `/dispatch/location/${riderId}`),
    listDispatchLocations: (opts) => {
      const params = new URLSearchParams();
      if (opts?.limit !== undefined) params.set('limit', String(opts.limit));
      if (opts?.withGps) params.set('withGps', 'true');
      if (opts?.withoutGps) params.set('withoutGps', 'true');
      if (opts?.offset !== undefined) params.set('offset', String(opts.offset));
      if (opts?.sort) params.set('sort', opts.sort);
      if (opts?.riderIdPrefix) params.set('riderIdPrefix', opts.riderIdPrefix);
      if (opts?.riderId) params.set('riderId', opts.riderId);
      if (opts?.riderIdSuffix) params.set('riderIdSuffix', opts.riderIdSuffix);
      if (opts?.excludeRiderId) params.set('excludeRiderId', opts.excludeRiderId);
      if (opts?.excludeRiderIdSuffix) params.set('excludeRiderIdSuffix', opts.excludeRiderIdSuffix);
      if (opts?.excludeRiderIdContains) params.set('excludeRiderIdContains', opts.excludeRiderIdContains);
      if (opts?.riderIdContains) params.set('riderIdContains', opts.riderIdContains);
      if (opts?.hasUpdatedAt) params.set('hasUpdatedAt', 'true');
      if (opts?.withoutUpdatedAt) params.set('withoutUpdatedAt', 'true');
      if (opts?.updatedSince) params.set('updatedSince', opts.updatedSince);
      if (opts?.updatedUntil) params.set('updatedUntil', opts.updatedUntil);
      const q = params.toString() ? `?${params.toString()}` : '';
      return request<RiderLocation[]>('GET', `/dispatch/locations${q}`);
    },
    getDispatchAssignment: (orderId) =>
      request<DispatchAssignment>('GET', `/dispatch/assignments/${orderId}`),
    assignDispatch: (orderId, riderId) =>
      request<DispatchAssignment>('POST', '/dispatch/assign', {
        orderId,
        ...(riderId ? { riderId } : {}),
      }),
    autoAssignDispatch: (riderId) =>
      request<{ count: number; assignments: DispatchAssignment[] }>(
        'POST',
        '/dispatch/auto-assign',
        riderId ? { riderId } : {},
      ),
    createDispatchOffers: (orderId, riderId) =>
      request<{ count: number; offers: DispatchOffer[] }>(
        'POST',
        '/dispatch/offers',
        riderId ? { orderId, riderId } : { orderId },
      ),
    listMyDispatchOffers: () => request<DispatchOffer[]>('GET', '/dispatch/my-offers'),
    acceptDispatchOffer: (orderId) =>
      request<DispatchOffer>('POST', `/dispatch/offers/${orderId}/accept`, {}),
    declineDispatchOffer: (orderId) =>
      request<DispatchOffer>('POST', `/dispatch/offers/${orderId}/decline`, {}),
    getWelfareSummary: (state, quarter) =>
      request<WelfareSummary>('GET', `/compliance/welfare/${state}/${quarter}`),
    getMyWelfare: () => request<MyWelfare>('GET', '/compliance/welfare/me'),
    listMyDispatchHistory: (opts) => {
      const q = opts?.limit !== undefined ? `?limit=${opts.limit}` : '';
      return request<DispatchHistoryItem[]>('GET', `/dispatch/my-history${q}`);
    },
    getRiderAvailability: () => request<RiderAvailability>('GET', '/dispatch/availability'),
    getRiderContactCapability: () => request<{ enabled: boolean }>('GET', '/dispatch/contact-capability'),
    createRiderContactSession: (orderId) =>
      request<{ maskedNumber: string; expiresAt: string }>(
        'POST',
        `/dispatch/orders/${encodeURIComponent(orderId)}/contact-session`,
      ),
    setRiderAvailability: (online, opts) =>
      request<RiderAvailability>('POST', '/dispatch/availability', {
        online,
        // Explicit by default; never emit the legacy bare-online shape.
        intent: opts?.intent ?? (opts?.heartbeat ? 'heartbeat' : 'explicit'),
      }),
    getMyEarnings: () => request<PayoutSummary>('GET', '/payouts/earnings/me'),
    listMySettlements: (limit) =>
      request<PayoutSettlement[]>('GET', `/payouts/settlements${limit !== undefined ? `?limit=${limit}` : ''}`),
    listStaleSettlements: (opts) => {
      const params = new URLSearchParams({ attention: 'stale' });
      if (opts?.staleDays !== undefined) params.set('staleDays', String(opts.staleDays));
      if (opts?.limit !== undefined) params.set('limit', String(opts.limit));
      return request<PayoutSettlement[]>('GET', `/payouts/settlements?${params}`);
    },
    listFinancialMismatches: (limit) =>
      request<FinancialMismatch[]>('GET', `/payouts/mismatches${limit !== undefined ? `?limit=${limit}` : ''}`),
    requestDeliveryOtp: (orderId) =>
      request<{ proof: DeliveryProof; delivered: boolean; devOtp?: string }>(
        'POST',
        `/orders/${orderId}/delivery-proof/otp`,
        {},
      ),
    submitDeliveryProof: (orderId, input) =>
      request<{ proof: DeliveryProof; orderStatus: string }>(
        'POST',
        `/orders/${orderId}/delivery-proof`,
        input,
      ),
    uploadDeliveryProofPhoto: (orderId, data, contentType) =>
      request<{ url: string; id: string }>(
        'POST',
        `/orders/${orderId}/delivery-proof/photo`,
        { data, ...(contentType ? { contentType } : {}) },
      ),
    getDeliveryProof: (orderId) => request<DeliveryProof>('GET', `/orders/${orderId}/delivery-proof`),
    getOrderCod: (orderId) => request<CodView>('GET', `/orders/${orderId}/cod`),
    getOrderCodCollectionAttempt: (orderId, idempotencyKey) =>
      request<CodCollectionAttempt>(
        'GET',
        `/orders/${orderId}/cod/collections/${encodeURIComponent(idempotencyKey)}`,
      ),
    collectOrderCod: (orderId, amountPaisa, opts) =>
      request<CodView>(
        'POST',
        `/orders/${orderId}/cod/collect`,
        {
          amountPaisa,
          ...(opts.method ? { method: opts.method } : {}),
        },
        { 'Idempotency-Key': opts.idempotencyKey },
      ),
    failOrderCod: (orderId) => request<CodView>('POST', `/orders/${orderId}/cod/fail`, {}),
    markWelfareFilingDeposited: (state, quarter, body) =>
      request<WelfareFiling>('POST', `/compliance/welfare/${state}/${quarter}/filing`, body),
    listWelfareAccruals: (opts) => {
      const params = new URLSearchParams();
      if (opts?.riderId) params.set('riderId', opts.riderId);
      if (opts?.state) params.set('state', opts.state);
      if (opts?.quarter) params.set('quarter', opts.quarter);
      if (opts?.limit !== undefined) params.set('limit', String(opts.limit));
      const q = params.toString() ? `?${params.toString()}` : '';
      return request<WelfareAccrual[]>('GET', `/compliance/accruals${q}`);
    },
    createReturnRequest: (body) =>
      request<ReturnRequest>('POST', '/returns', body),
    listReturnRequests: (opts) => {
      const params = new URLSearchParams();
      if (opts?.status) params.set('status', opts.status);
      if (opts?.limit !== undefined) params.set('limit', String(opts.limit));
      const q = params.toString() ? `?${params.toString()}` : '';
      return request<ReturnRequest[]>('GET', `/returns${q}`);
    },
    getReturnRequest: (id) => request<ReturnRequest>('GET', `/returns/${id}`),
    cancelReturnRequest: (id) =>
      request<ReturnRequest>('POST', `/returns/${id}/cancel`),
    inspectReturnRequest: (id, body) =>
      request<ReturnRequest>('POST', `/returns/${id}/inspect`, body),
    resolveReturnRequest: (id, body) =>
      request<ReturnRequest>('POST', `/returns/${id}/resolve`, body),
    createSupportCase: (body) => supportWrite<SupportCase>('/support', body),
    listSupportCases: (opts) => {
      const params = new URLSearchParams();
      if (opts?.status) params.set('status', opts.status);
      if (opts?.limit !== undefined) params.set('limit', String(opts.limit));
      if (opts?.orderId) params.set('orderId', opts.orderId);
      const q = params.toString() ? `?${params.toString()}` : '';
      return request<SupportCase[]>('GET', `/support${q}`);
    },
    getSupportCase: (id) => request<SupportCase>('GET', `/support/${id}`),
    getSupportCaseTimeline: (id) =>
      request<{ caseId: string; orderId: string | null; entries: SupportTimelineEntry[] }>(
        'GET',
        `/support/${id}/timeline`,
      ),
    replySupportCase: (id, body) =>
      supportWrite<SupportCaseMessage>(`/support/${id}/replies`, body),
    updateSupportCase: (id, body) =>
      request<SupportCase>('PATCH', `/support/${id}`, body),
    // === Zomato parity: Store management ===
    patchStoreRushHour: (storeId: string) =>
      request<Store>('PATCH', `/stores/${encodeURIComponent(storeId)}/rush-hour`),
    getStoreCategories: (storeId: string) =>
      request<CategoryConfig[]>('GET', `/stores/${encodeURIComponent(storeId)}/categories`),
    patchStoreCategoryListed: (storeId: string, categoryId: string) =>
      request<CategoryConfig>('PATCH', `/stores/${encodeURIComponent(storeId)}/categories/${encodeURIComponent(categoryId)}/listed`),
    getStoreStaff: (storeId: string) => request<Staff[]>('GET', `/stores/${encodeURIComponent(storeId)}/staff`),
    postStoreStaff: (storeId: string, input: { name: string; phone?: string; role?: string }) =>
      request<Staff>('POST', `/stores/${encodeURIComponent(storeId)}/staff`, input),
    patchStoreStaff: (storeId: string, staffId: string, input: { name?: string; phone?: string; role?: string; active?: boolean }) =>
      request<Staff>('PATCH', `/stores/${encodeURIComponent(storeId)}/staff/${encodeURIComponent(staffId)}`, input),
    deleteStoreStaff: (storeId: string, staffId: string) =>
      request<{ deleted: true }>('DELETE', `/stores/${encodeURIComponent(storeId)}/staff/${encodeURIComponent(staffId)}`),
    getStoreLeaves: (storeId: string) => request<LeaveSchedule[]>('GET', `/stores/${encodeURIComponent(storeId)}/leaves`),
    postStoreLeave: (storeId: string, input: { label: string; startDate: string; endDate: string; reason?: string }) =>
      request<LeaveSchedule>('POST', `/stores/${encodeURIComponent(storeId)}/leaves`, input),
    deleteStoreLeave: (storeId: string, leaveId: string) =>
      request<{ deleted: true }>('DELETE', `/stores/${encodeURIComponent(storeId)}/leaves/${encodeURIComponent(leaveId)}`),
    getStoreMetrics: (storeId: string, days?: number) => {
      const params = new URLSearchParams();
      if (days !== undefined) params.set('days', String(days));
      const qs = params.toString() ? `?${params.toString()}` : '';
      return request<MetricsResult>('GET', `/stores/${encodeURIComponent(storeId)}/metrics${qs}`);
    },
    patchStoreOutletInfo: (storeId: string, input: { fssaiNumber?: string; bankDetails?: unknown; name?: string; location?: string }) =>
      request<Store>('PATCH', `/stores/${encodeURIComponent(storeId)}/outlet-info`, input),
    /** Zomato parity: variants — sibling rows sharing variantGroupId. */
    createProductVariant: (
      storeId: string,
      productId: string,
      input: { name: string; pricePaisa: number; variantLabel?: string },
    ) =>
      request<StoreProduct>(
        'POST',
        `/stores/${encodeURIComponent(storeId)}/products/${encodeURIComponent(productId)}/variants`,
        input,
      ),
    /** Zomato parity: category timings — PUT upserts the CategoryConfig. */
    putStoreCategoryConfig: (
      storeId: string,
      categoryName: string,
      input: { listed?: boolean; sortOrder?: number; timings?: unknown },
    ) =>
      request<CategoryConfig>(
        'PUT',
        `/stores/${encodeURIComponent(storeId)}/categories/${encodeURIComponent(categoryName)}`,
        input,
      ),
    /** Store-level add-on groups (the menu screen's "Add-ons" tab). */
    listStoreAddons: (storeId: string) =>
      request<{ addons: { name: string; count: number; pricePaisa: number; products: number }[] }>(
        'GET',
        `/stores/${encodeURIComponent(storeId)}/addons`,
      ),
    getStoreSupportCases: (storeId: string) =>
      request<SupportCase[]>('GET', `/stores/${encodeURIComponent(storeId)}/support-cases`),
    createStoreSupportCase: (storeId, input) =>
      supportWrite<SupportCase>(`/stores/${encodeURIComponent(storeId)}/support-cases`, input),
    patchStoreSupportCase: (storeId: string, caseId: string, input: { status?: SupportCaseStatus; subject?: string }) =>
      request<SupportCase>('PATCH', `/stores/${encodeURIComponent(storeId)}/support-cases/${encodeURIComponent(caseId)}`, input),
    replyStoreSupportCase: (storeId, caseId, input) =>
      supportWrite<SupportCase>(`/stores/${encodeURIComponent(storeId)}/support-cases/${encodeURIComponent(caseId)}/messages`, input),
    /** Zomato parity: dish add-ons (Phase 3). */
    listProductAddons: (storeId: string, productId: string) =>
      request<Addon[]>(
        'GET',
        `/stores/${encodeURIComponent(storeId)}/products/${encodeURIComponent(productId)}/addons`,
      ),
    /** ETERNAL_SPLIT retail media: sponsored campaigns for the store's feed. */
    rankAds: (storeId: string) =>
      request<{
        ranked: {
          campaignId: string;
          productId: string;
          bidPaisa: number;
          relevance: number;
          score: number;
        }[];
      }>('GET', `/ads/rank?storeId=${encodeURIComponent(storeId)}`).then((r) => r.ranked),
    /** Retail media counter ingest (202 — fire-and-forget from the client). */
    trackAdEvent: (type: 'impression' | 'click', campaignId: string) =>
      request<{ accepted: boolean }>('POST', '/ads/events', {
        type,
        campaignId,
      }).catch(() => undefined),
    /** Zomato Grow (shot-5): partner-facing campaign list/manage (routes: `/ads/campaigns`). */
    listAdCampaigns: (storeId: string, status?: string) => {
      const params = new URLSearchParams({ storeId });
      if (status) params.set('status', status);
      return request<{ campaigns: AdCampaign[] }>('GET', `/ads/campaigns?${params}`).then((r) => r.campaigns);
    },
    /** Retail media campaign create — integer paisa bid (ADR-005). */
    createAdCampaign: (input: { storeId: string; productId: string; bidPaisa: number }) =>
      request<{ campaign: AdCampaign }>('POST', '/ads/campaigns', input).then((r) => r.campaign),
    /** Retail media campaign state — DRAFT|ACTIVE|PAUSED. */
    setAdCampaignStatus: (campaignId: string, status: string) =>
      request<{ campaign: AdCampaign }>('PATCH', `/ads/campaigns/${encodeURIComponent(campaignId)}`, {
        status,
      }).then((r) => r.campaign),
    /** Zomato feedback shot-6: per-dish drill — avg stars per dish over rated orders. */
    dishRatings: (storeId: string, limit = 10) =>
      request<{ dishes: { productId: string; name: string | null; avg: number; orders: number }[] }>(
        'GET',
        `/stores/${encodeURIComponent(storeId)}/dish-ratings?limit=${limit}`,
      ).then((r) => r.dishes),
    createProductAddon: (storeId: string, productId: string, input: { name: string; pricePaisa: number }) =>
      request<Addon>(
        'POST',
        `/stores/${encodeURIComponent(storeId)}/products/${encodeURIComponent(productId)}/addons`,
        input,
      ),
    patchAddon: (addonId: string, input: { name?: string; pricePaisa?: number; active?: boolean }) =>
      request<Addon>('PATCH', `/addons/${encodeURIComponent(addonId)}`, input),
    deleteAddon: (addonId: string) => request<{ deleted: true }>('DELETE', `/addons/${encodeURIComponent(addonId)}`),
  };
}

// Zomato parity types returned by new API routes.
export interface CategoryConfig {
  id: string;
  storeId: string;
  name: string;
  listed: boolean;
  sortOrder: number;
  timings: unknown | null;
  createdAt: string;
  updatedAt: string;
  store: Store;
}
export interface Staff {
  id: string;
  storeId: string;
  name: string;
  phone?: string | null;
  /** Null/omitted means this roster entry has no authenticated login account linked. */
  userId?: string | null;
  role: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  store: Store;
}
export interface LeaveSchedule {
  id: string;
  storeId: string;
  label: string;
  startDate: string;
  endDate: string;
  reason?: string | null;
  createdAt: string;
  updatedAt: string;
  store: Store;
}
export interface MetricsResult {
  days: number;
  totalOrders: number;
  deliveredOrders: number;
  cancelledOrders: number;
  totalSalesPaisa: number;
  aovPaisa: number;
  badOrders: number;
  dishTrends: { name: string; qty: number }[];
  customerFunnel: { uniqueBuyers: number; returningBuyers: number };
}

/** Dish add-on attached to one product (Zomato add-ons, Phase 3). */
export interface Addon {
  id: string;
  storeId: string;
  productId: string;
  name: string;
  pricePaisa: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

/** ETERNAL_SPLIT retail media campaign (bids in integer paisa — ADR-005). */
export interface AdCampaign {
  id: string;
  storeId: string;
  productId: string;
  bidPaisa: number;
  status: string;
  createdAt: string;
}
