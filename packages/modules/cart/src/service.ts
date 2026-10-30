import { badRequest, conflict, notFound } from '@faltu/utils/error';
import * as store from './store.js';
import * as favorites from './favorites.js';
import * as pin from './pin.js';
import type { Cart, CartLine } from './types.js';

/** Injected at composition root — creates order without cart→order package import. */
export type CreateOrderFromCart = (input: {
  buyerId: string;
  storeId: string;
  /** Cart lines; `customizations` (food modifiers) is forwarded to the order item. */
  items: { productId: string; quantity: number; customizations?: { name: string; value: string; pricePaisa?: number }[] }[];
  deliveryFeePaisa?: number;
  freeDeliveryAbovePaisa?: number;
  surgeMultiplier?: number;
  surgeFeePaisa?: number;
  citySlug?: string;
  tipPaisa?: number;
  discountPaisa?: number;
  discountPercent?: number;
  promoMinSubtotalPaisa?: number;
  promoCode?: string;
  /** Stage 20 lite */
  deliveryNote?: string;
  /** Stage 38 */
  deliveryNoteCode?: string;
  /** Zomato parity — buyer kitchen instructions persisted on the order. */
  cookingInstructions?: string;
  /** Zomato parity — "don't send cutlery". */
  noCutlery?: boolean;
  /** COD = pay at delivery; order confirms without a PSP capture. */
  paymentMethod?: 'PREPAID' | 'COD';
  /** Drop-off coordinates — travel-time scoring + live ETA input. */
  deliveryLat?: number;
  deliveryLng?: number;
  /** Server quote values verified against fresh catalog pricing before reserve. */
  expectedPricing?: CheckoutExpectedPricing;
}) => Promise<{
  id: string;
  status: string;
  totalPaisa: number;
  deliveryFeePaisa?: number;
  surgeMultiplier?: number;
  surgeFeePaisa?: number;
  subtotalPaisa?: number;
  appliedDeliveryFeePaisa?: number;
  tipPaisa?: number;
  discountPaisa?: number;
  promoCode?: string | null;
  deliveryNote?: string | null;
  deliveryNoteCode?: string | null;
}>;

/** Stage 15 — lookup promo without cart→config import. */
export type ResolvePromo = (input: {
  code: string;
}) => Promise<{
  code: string;
  freeDelivery: boolean;
  discountPaisa: number;
  /** Stage 16 percent (0 if fixed/free). */
  discountPercent?: number;
  minSubtotalPaisa: number;
  description?: string;
} | null>;

/** Load order lines for reorder without cart→order import. */
export type GetOrderLinesForReorder = (input: {
  buyerId: string;
  orderId?: string;
}) => Promise<{
  orderId: string;
  storeId: string;
  items: { productId: string; quantity: number }[];
} | null>;

export interface CityDeliveryFees {
  deliveryFeePaisa: number;
  freeDeliveryAbovePaisa: number;
}

export interface ReorderCandidate {
  orderId: string;
  storeId: string;
  status: string;
  createdAt?: string;
  items: { productId: string; quantity: number }[];
}

export type GetCityDeliveryFees = (citySlug: string) => Promise<CityDeliveryFees | null>;

/** Roadmap 2.5 — recent orders for AI-reorder candidate selection (composition root). */
export type ListRecentOrdersForReorder = (
  buyerId: string,
  limit: number,
) => Promise<ReorderCandidate[]>;

/** Roadmap 2.5 — LLM seam: injectable candidate picker (deterministic fallback below). */
export type PickReorderCandidate = (orders: ReorderCandidate[]) => ReorderCandidate | null;

/** Stage 8 lite — throw conflict if city closed / pin out of range. */
export type AssertCheckoutAllowed = (input: {
  citySlug: string;
  lat?: number;
  lng?: number;
}) => Promise<void>;

/** Stage 25: available qty map for cart lines (composition root → inventory). */
export type GetAvailableForCart = (
  storeId: string,
  productIds: string[],
) => Promise<Record<string, number>>;

export interface CheckoutExpectedPricing {
  subtotalPaisa: number;
  appliedDeliveryFeePaisa: number;
  tipPaisa: number;
  discountPaisa: number;
  totalPaisa: number;
  items?: {
    productId: string;
    quantity: number;
    unitPricePaisa: number;
    customizations?: { name: string; value: string; pricePaisa?: number }[];
  }[];
}

export type QuoteOrderFromCart = (
  input: Omit<Parameters<CreateOrderFromCart>[0], 'expectedPricing'>,
) => Promise<CheckoutExpectedPricing & {
  items: { productId: string; quantity: number; unitPricePaisa: number; customizations: { name: string; value: string; pricePaisa: number }[] }[];
}>;

export interface CartServiceDeps {
  createOrder?: CreateOrderFromCart;
  quoteOrder?: QuoteOrderFromCart;
  getOrderLinesForReorder?: GetOrderLinesForReorder;
  /** Roadmap 2.5 — AI reorder candidate source + picker. */
  listRecentOrdersForReorder?: ListRecentOrdersForReorder;
  pickReorderCandidate?: PickReorderCandidate;
  /** Stage 3 lite — resolve city delivery fee for checkout. */
  getCityDeliveryFees?: GetCityDeliveryFees;
  /** DYNAMIC_PRICING.md — surge multiplier (≥1, capped 3) applied to the delivery fee. */
  getSurgeMultiplier?: () => Promise<number>;
  /** Default city when checkout omits citySlug. */
  defaultCitySlug?: string;
  /** Stage 5 lite — feature flag gate (missing = allow). */
  isFeatureEnabled?: (key: string) => Promise<boolean>;
  /** Stage 8 lite — serviceability / open-hours gate (composition root). */
  assertCheckoutAllowed?: AssertCheckoutAllowed;
  /** Stage 15 lite — promo codes. */
  resolvePromo?: ResolvePromo;
  /** Stage 25 lite — pre-checkout stock levels (AVAILABLE). */
  getAvailableForCart?: GetAvailableForCart;
  /** StockSlot SOFT hold on cart add (CONTEXT §4). Missing → no hold. holderKey = buyer identity. */
  softReserveStock?: (storeId: string, lines: CartLine[], holderKey?: string) => Promise<boolean>;
  /** Best-effort SOFT → AVAILABLE on cart remove/abandon (own holder only). */
  releaseSoftStock?: (storeId: string, lines: CartLine[], holderKey?: string) => Promise<boolean>;
}

export interface CartStockLine {
  productId: string;
  quantity: number;
  available: number;
  ok: boolean;
}

export interface CartStockCheck {
  ok: boolean;
  storeId: string | null;
  lines: CartStockLine[];
}

/** Pure Stage 25 stock evaluation (exported for unit tests). */
export function evaluateCartStock(
  items: { productId: string; quantity: number }[],
  available: Record<string, number>,
): { ok: boolean; lines: CartStockLine[] } {
  const lines: CartStockLine[] = items.map((i) => {
    const avail = available[i.productId] ?? 0;
    return {
      productId: i.productId,
      quantity: i.quantity,
      available: avail,
      ok: avail >= i.quantity,
    };
  });
  return { ok: lines.every((l) => l.ok), lines };
}

export async function getCart(userId: string): Promise<Cart> {
  return store.getCart(userId);
}

/**
 * Add/merge line into cart.
 * Stage 44: when stock hook + cart_stock_check on, reject if resulting qty > AVAILABLE.
 */
export async function addItem(
  userId: string,
  storeId: string,
  productId: string,
  quantity: number,
  deps: CartServiceDeps = {},
  customizations?: { name: string; value: string; pricePaisa?: number }[],
): Promise<Cart> {
  if (quantity < 1) throw badRequest('quantity must be positive');

  // Stage 44: stock cap on resulting line qty after merge
  if (deps.getAvailableForCart) {
    const stockOn =
      !deps.isFeatureEnabled || (await deps.isFeatureEnabled('cart_stock_check'));
    if (stockOn) {
      const current = await store.getCart(userId);
      // store switch clears cart first in store.addItem — approximate resulting qty:
      const sameStore = current.storeId === storeId;
      const existing = sameStore
        ? (current.items.find((i) => i.productId === productId)?.quantity ?? 0)
        : 0;
      const resulting = existing + quantity;
      const map = await deps.getAvailableForCart(storeId, [productId]);
      const available = map[productId] ?? 0;
      if (resulting > available) {
        throw conflict('Requested quantity exceeds available stock', {
          code: 'CART_INSUFFICIENT_STOCK',
          productId,
          quantity: resulting,
          available,
        });
      }
    }
  }

  // SOFT stock hold (CONTEXT §4): reserve before mutating cart; fail hard
  // when the hold cannot be placed (stock vanished between check and hold).
  if (deps.softReserveStock) {
    const holdOn =
      !deps.isFeatureEnabled || (await deps.isFeatureEnabled('soft_stock_hold'));
    if (holdOn) {
      const current = await store.getCart(userId);
      // store switch clears the old cart in store.addItem — free its holds
      if (current.storeId && current.storeId !== storeId && deps.releaseSoftStock) {
        try {
          await deps.releaseSoftStock(current.storeId, current.items, userId);
        } catch {
          // best-effort — expired holds are swept by TTL
        }
      }
      const ok = await deps.softReserveStock(storeId, [{ productId, quantity }], userId);
      if (!ok) {
        throw conflict('Requested quantity exceeds available stock', {
          code: 'CART_INSUFFICIENT_STOCK',
          productId,
          quantity,
        });
      }
    }
  }

  return store.addItem(userId, storeId, productId, quantity, customizations);
}

export async function removeItem(
  userId: string,
  productId: string,
  deps: CartServiceDeps = {},
): Promise<Cart> {
  const before = await store.getCart(userId);
  const cart = await store.removeItem(userId, productId);
  if (deps.releaseSoftStock && before.storeId) {
    const qty = before.items.find((i) => i.productId === productId)?.quantity;
    if (qty && qty > 0) {
      try {
        await deps.releaseSoftStock(before.storeId, [{ productId, quantity: qty }], userId);
      } catch {
        // best-effort — TTL sweeps any leaked hold
      }
    }
  }
  return cart;
}

/**
 * Stage 22 lite: set absolute cart line quantity (0 = remove).
 * Stage 41: when stock hook + cart_stock_check are on, reject qty > AVAILABLE.
 */
export async function setItemQuantity(
  userId: string,
  productId: string,
  quantity: number,
  deps: CartServiceDeps = {},
): Promise<Cart> {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 99) {
    throw badRequest('quantity must be an integer 0–99');
  }

  const before = await store.getCart(userId);

  const storeId = before.storeId;
  const oldQty = before.items.find((i) => i.productId === productId)?.quantity ?? 0;
  const delta = quantity - oldQty;

  // Stage 41: stock cap (qty 0 always allowed — remove line)
  if (quantity > 0 && deps.getAvailableForCart) {
    const stockOn =
      !deps.isFeatureEnabled || (await deps.isFeatureEnabled('cart_stock_check'));
    if (stockOn) {
      if (storeId) {
        const map = await deps.getAvailableForCart(storeId, [productId]);
        const available = map[productId] ?? 0;
        if (quantity > available) {
          throw conflict('Requested quantity exceeds available stock', {
            code: 'CART_INSUFFICIENT_STOCK',
            productId,
            quantity,
            available,
          });
        }
      }
    }
  }

  // Soft stock hold on increment (CONTEXT §4): atomically reserve the delta so
  // concurrent carts cannot oversell. Failures propagate as a conflict.
  if (delta > 0 && deps.softReserveStock && storeId) {
    const holdOn =
      !deps.isFeatureEnabled || (await deps.isFeatureEnabled('soft_stock_hold'));
    if (holdOn) {
      const ok = await deps.softReserveStock(storeId, [{ productId, quantity: delta }], userId);
      if (!ok) {
        const map = deps.getAvailableForCart ? await deps.getAvailableForCart(storeId, [productId]).catch(() => ({})) : {};
        const available = (map as Record<string, number>)[productId] ?? 0;
        throw conflict('Requested quantity exceeds available stock', {
          code: 'CART_INSUFFICIENT_STOCK',
          productId,
          quantity,
          available,
        });
      }
    }
  }

  const cart = await store.setItemQuantity(userId, productId, quantity);
  if (!cart) throw notFound('Cart item');
  if (deps.releaseSoftStock && before.storeId) {
    const releaseDelta = oldQty - quantity;
    if (releaseDelta > 0) {
      try {
        await deps.releaseSoftStock(before.storeId, [{ productId, quantity: releaseDelta }], userId);
      } catch {
        // best-effort — TTL sweeps any leaked hold
      }
    }
  }
  return cart;
}

export interface FavoritesToCartResult {
  cart: Cart;
  added: number;
  storeId: string;
  /** Favorites skipped when they belonged to a different store. */
  skipped: number;
  /** Stage 42: how many favorites removed when clear requested. */
  cleared: number;
}

export interface FavoritesToCartOpts {
  productId?: string;
  /** Stage 42: clear favorites after successful add (default false). */
  clear?: boolean;
  /**
   * Stage 45: which store's favorites to add when list spans stores.
   * Default = first favorite's storeId (legacy Stage 23 behavior).
   */
  storeId?: string;
  /**
   * Stage 48: quantity per favorite line when adding (default 1, max 99).
   */
  quantity?: number;
}

/**
 * Stage 23 lite: copy favorites into cart (qty +1 each via merge).
 * - productId set → that favorite only
 * - omitted → all favorites for the first favorite's storeId
 * Stage 42: optional `clear` empties favorites after add.
 * Stage 45: optional `storeId` picks which store bucket to add.
 * Stage 48: optional `quantity` per line (default 1).
 */
export async function favoritesToCart(
  userId: string,
  productIdOrOpts?: string | FavoritesToCartOpts,
  deps: CartServiceDeps = {},
): Promise<FavoritesToCartResult> {
  const opts: FavoritesToCartOpts =
    typeof productIdOrOpts === 'string'
      ? { productId: productIdOrOpts }
      : (productIdOrOpts ?? {});
  const productId = opts.productId;
  const qty =
    opts.quantity === undefined || opts.quantity === null
      ? 1
      : Math.floor(Number(opts.quantity));
  if (!Number.isInteger(qty) || qty < 1 || qty > 99) {
    throw badRequest('quantity must be an integer 1–99');
  }
  const list = await favorites.listFavorites(userId);
  if (list.items.length === 0) {
    throw conflict('No favorites to add', { code: 'EMPTY_FAVORITES' });
  }
  let lines = list.items;
  if (productId) {
    lines = lines.filter((i) => i.productId === productId);
    if (lines.length === 0) {
      throw notFound('Favorite');
    }
  }
  // Stage 45: explicit store, else first line's store
  const storeId = opts.storeId?.trim() || lines[0]!.storeId;
  if (opts.storeId) {
    const forStore = lines.filter((i) => i.storeId === storeId);
    if (forStore.length === 0) {
      throw conflict('No favorites for requested store', {
        code: 'FAVORITES_STORE_EMPTY',
        storeId,
      });
    }
    lines = forStore;
  }
  const matching = lines.filter((i) => i.storeId === storeId);
  // When storeId selected, "skipped" = other stores in full list (not product filter)
  const skipped = productId
    ? 0
    : list.items.filter((i) => i.storeId !== storeId).length;
  for (const line of matching) {
    // Stage 48: qty per favorite; stock-capped via addItem when deps wired
    await addItem(userId, storeId, line.productId, qty, deps);
  }
  let cleared = 0;
  if (opts.clear) {
    // Stage 42: remove only the lines we added when single product; else clear all
    if (productId) {
      await favorites.removeFavorite(userId, productId);
      cleared = 1;
    } else {
      const r = await favorites.clearFavorites(userId);
      cleared = r.cleared;
    }
  }
  const cart = await store.getCart(userId);
  return { cart, added: matching.length, storeId, skipped, cleared };
}

/**
 * Stage 50 lite: set multiple cart line quantities in one call.
 * Missing productIds are ignored (not 404). qty 0 removes.
 * Stock cap applied per line when hook on (Stage 41).
 */
export async function setItemQuantities(
  userId: string,
  items: { productId: string; quantity: number }[],
  deps: CartServiceDeps = {},
): Promise<Cart> {
  if (!Array.isArray(items) || items.length === 0) {
    throw badRequest('items must be a non-empty array');
  }
  if (items.length > 50) {
    throw badRequest('items max 50');
  }
  let cart = await store.getCart(userId);
  for (const row of items) {
    const productId = String(row.productId ?? '');
    const quantity = Math.floor(Number(row.quantity));
    if (!productId) continue;
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > 99) {
      throw badRequest('quantity must be an integer 0–99');
    }
    // Only update lines already in cart (same as single PATCH 404 semantics → skip)
    if (!cart.items.some((i) => i.productId === productId)) continue;
    cart = await setItemQuantity(userId, productId, quantity, deps);
  }
  return cart;
}

export async function replaceCart(
  userId: string,
  storeId: string,
  items: { productId: string; quantity: number; customizations?: { name: string; value: string; pricePaisa?: number }[] }[],
): Promise<Cart> {
  return store.setCart(userId, storeId, items);
}

export async function clearCart(
  userId: string,
  deps: CartServiceDeps = {},
): Promise<Cart> {
  const before = await store.getCart(userId);
  const cart = await store.clearCart(userId);
  if (deps.releaseSoftStock && before.storeId && before.items.length > 0) {
    try {
      await deps.releaseSoftStock(before.storeId, before.items, userId);
    } catch {
      // best-effort — TTL sweeps any leaked hold
    }
  }
  return cart;
}

/**
 * Stage 25 lite: compare cart lines to AVAILABLE stock.
 * When inventory hook missing → ok:true with empty availability (null-safe pass).
 */
export async function checkCartStock(
  userId: string,
  deps: CartServiceDeps = {},
  opts: { shortOnly?: boolean } = {},
): Promise<CartStockCheck> {
  const cart = await store.getCart(userId);
  if (!cart.storeId || cart.items.length === 0) {
    return { ok: true, storeId: cart.storeId, lines: [] };
  }
  if (!deps.getAvailableForCart) {
    return {
      ok: true,
      storeId: cart.storeId,
      lines: cart.items.map((i) => ({
        productId: i.productId,
        quantity: i.quantity,
        available: i.quantity,
        ok: true,
      })),
    };
  }
  const map = await deps.getAvailableForCart(
    cart.storeId,
    cart.items.map((i) => i.productId),
  );
  let { ok, lines } = evaluateCartStock(cart.items, map);
  // Stage 101: only short lines (ok: false)
  if (opts.shortOnly) {
    lines = lines.filter((l) => !l.ok);
    ok = lines.length === 0;
  }
  return { ok, storeId: cart.storeId, lines };
}

export interface TrimCartStockResult {
  cart: Cart;
  /** Lines whose qty changed or were removed. */
  trimmed: number;
  /** Lines removed entirely (available was 0). */
  removed: number;
  stock: CartStockCheck;
}

/**
 * Stage 26 lite: reduce cart line qtys to AVAILABLE stock.
 * - available 0 → remove line
 * - available < qty → set qty = available
 * - already ok → unchanged
 * No inventory hook → no-op (returns current cart + stock check).
 */
export async function trimCartToStock(
  userId: string,
  deps: CartServiceDeps = {},
): Promise<TrimCartStockResult> {
  const cart = await store.getCart(userId);
  if (!cart.storeId || cart.items.length === 0) {
    return {
      cart,
      trimmed: 0,
      removed: 0,
      stock: { ok: true, storeId: cart.storeId, lines: [] },
    };
  }
  if (!deps.getAvailableForCart) {
    const stock = await checkCartStock(userId, deps);
    return { cart, trimmed: 0, removed: 0, stock };
  }
  const map = await deps.getAvailableForCart(
    cart.storeId,
    cart.items.map((i) => i.productId),
  );
  let trimmed = 0;
  let removed = 0;
  const nextItems: { productId: string; quantity: number }[] = [];
  for (const line of cart.items) {
    const avail = map[line.productId] ?? 0;
    if (avail <= 0) {
      removed += 1;
      trimmed += 1;
      continue;
    }
    if (line.quantity > avail) {
      nextItems.push({ productId: line.productId, quantity: avail });
      trimmed += 1;
    } else {
      nextItems.push({ productId: line.productId, quantity: line.quantity });
    }
  }
  const updated =
    trimmed > 0
      ? await store.setCart(userId, cart.storeId, nextItems)
      : cart;
  const stock = await checkCartStock(userId, deps);
  return { cart: updated, trimmed, removed, stock };
}

export interface CheckoutResult {
  order: {
    id: string;
    status: string;
    totalPaisa: number;
    items?: {
      productId: string;
      quantity: number;
      unitPricePaisa: number;
      customizations?: { name: string; value: string; pricePaisa?: number }[];
    }[];
    /** DYNAMIC_PRICING.md fee itemization — persisted at order creation. */
    deliveryFeePaisa?: number;
    surgeMultiplier?: number;
    surgeFeePaisa?: number;
    /** Stage 20 */
    deliveryNote?: string | null;
    /** Stage 38 */
    deliveryNoteCode?: string | null;
  };
  cart: Cart;
  pricing: {
    citySlug: string | null;
    /** Config base fee before free-delivery rule. */
    deliveryFeePaisa: number;
    freeDeliveryAbovePaisa: number;
    subtotalPaisa: number;
    /** Fee actually charged on this order. */
    appliedDeliveryFeePaisa: number;
    freeDeliveryApplied: boolean;
    surgeMultiplier?: number;
    surgeFeePaisa?: number;
    /** Stage 14 rider tip (paisa). */
    tipPaisa: number;
    /** Stage 15 promo. */
    promoCode: string | null;
    discountPaisa: number;
    /**
     * Stage 28: true when lat/lng (and optionally city) came from saved pin
     * because checkout body omitted them.
     */
    pinApplied?: boolean;
    /** Stage 28: coordinates used for serviceability (after pin fallback). */
    lat?: number | null;
    lng?: number | null;
    /** Stage 46: lines auto-trimmed before checkout when trimStock requested. */
    stockTrimmed?: number;
    stockRemoved?: number;
  };
}

export async function checkout(
  userId: string,
  deps: CartServiceDeps = {},
  opts: {
    citySlug?: string;
    lat?: number;
    lng?: number;
    tipPaisa?: number;
    promoCode?: string;
    /** Stage 20 lite */
    deliveryNote?: string;
    /** Stage 38 */
    deliveryNoteCode?: string;
    /** Zomato parity — buyer kitchen instructions (≤500, persisted on order). */
    cookingInstructions?: string;
    /** Zomato parity — "don't send cutlery". */
    noCutlery?: boolean;
    /**
     * Stage 46: if stock short, auto-trim to AVAILABLE then proceed
     * (empty cart after trim → still EMPTY_CART / insufficient).
     */
    trimStock?: boolean;
    /** COD = pay at delivery (default PREPAID). */
    paymentMethod?: 'PREPAID' | 'COD';
    /** Internal only: run the checkout preflight without reserving stock or clearing cart. */
    preview?: boolean;
    expectedPricing?: CheckoutExpectedPricing;
    expectedCart?: { storeId: string; items: CartLine[] };
  } = {},
): Promise<CheckoutResult> {
  let cart = await store.getCart(userId);
  if (!cart.storeId || cart.items.length === 0) {
    throw conflict('Cart is empty', { code: 'EMPTY_CART' });
  }
  if (opts.expectedCart) {
    const expectedLines = opts.expectedCart.items.map((line) => ({
      productId: line.productId,
      quantity: line.quantity,
      customizations: line.customizations ?? [],
    }));
    const currentLines = cart.items.map((line) => ({
      productId: line.productId,
      quantity: line.quantity,
      customizations: line.customizations ?? [],
    }));
    if (cart.storeId !== opts.expectedCart.storeId || JSON.stringify(currentLines) !== JSON.stringify(expectedLines)) {
      throw conflict('Cart changed after the checkout quote. Review the cart and quote again.', {
        code: 'CHECKOUT_CART_CHANGED',
      });
    }
  }
  if (opts.preview ? !deps.quoteOrder : !deps.createOrder) {
    throw conflict('Checkout quote/order is not wired', { code: 'CHECKOUT_NOT_CONFIGURED' });
  }

  let stockTrimmed = 0;
  let stockRemoved = 0;

  // Stage 25 lite — fail fast if AVAILABLE stock cannot cover cart lines
  // Stage 46: optional auto-trim first
  if (deps.getAvailableForCart) {
    const stockOn =
      !deps.isFeatureEnabled || (await deps.isFeatureEnabled('cart_stock_check'));
    if (stockOn) {
      let map = await deps.getAvailableForCart(
        cart.storeId,
        cart.items.map((i) => i.productId),
      );
      let evalResult = evaluateCartStock(cart.items, map);
      if (!evalResult.ok && opts.trimStock) {
        const trim = await trimCartToStock(userId, deps);
        stockTrimmed = trim.trimmed;
        stockRemoved = trim.removed;
        cart = trim.cart;
        if (!cart.storeId || cart.items.length === 0) {
          throw conflict('Cart empty after stock trim', {
            code: 'EMPTY_CART',
            trimmed: stockTrimmed,
            removed: stockRemoved,
          });
        }
        map = await deps.getAvailableForCart(
          cart.storeId,
          cart.items.map((i) => i.productId),
        );
        evalResult = evaluateCartStock(cart.items, map);
      }
      if (!evalResult.ok) {
        throw conflict('Insufficient stock for one or more cart lines', {
          code: 'CART_INSUFFICIENT_STOCK',
          lines: evalResult.lines.filter((l) => !l.ok),
        });
      }
    }
  }

  // Stage 28: fill missing pin/city from saved delivery pin
  let lat = opts.lat;
  let lng = opts.lng;
  let citySlug = opts.citySlug?.trim() || '';
  let pinApplied = false;
  const needPin =
    (lat === undefined || lng === undefined) || !citySlug;
  if (needPin) {
    try {
      const saved = await pin.getDeliveryPin(userId);
      if (saved) {
        if (lat === undefined || lng === undefined) {
          if (lat === undefined) lat = saved.lat;
          if (lng === undefined) lng = saved.lng;
          pinApplied = true;
        }
        if (!citySlug && saved.citySlug) {
          citySlug = saved.citySlug;
          pinApplied = true;
        }
      }
    } catch {
      /* pin store unavailable — continue without */
    }
  }
  if (!citySlug) citySlug = deps.defaultCitySlug || 'gurgaon';

  // Stage 8 lite — open hours (+ optional pin range) when flag on and hook wired
  const enforce =
    !deps.isFeatureEnabled ||
    (await deps.isFeatureEnabled('serviceability_enforcement'));
  if (enforce && deps.assertCheckoutAllowed) {
    await deps.assertCheckoutAllowed({
      citySlug,
      lat,
      lng,
    });
  }

  let deliveryFeePaisa = 0;
  let freeDeliveryAbovePaisa = 0;
  const feesEnabled =
    !deps.isFeatureEnabled || (await deps.isFeatureEnabled('city_delivery_fees'));
  if (feesEnabled && deps.getCityDeliveryFees) {
    const fees = await deps.getCityDeliveryFees(citySlug);
    if (fees) {
      deliveryFeePaisa = fees.deliveryFeePaisa;
      freeDeliveryAbovePaisa = fees.freeDeliveryAbovePaisa;
    }
  }
  /** Config fee before promo (for pricing display). */
  const configDeliveryFeePaisa = deliveryFeePaisa;

  // Stage 14 lite — tip (flag tips_enabled; missing = allow)
  let tipPaisa = 0;  const tipsOn =
    !deps.isFeatureEnabled || (await deps.isFeatureEnabled('tips_enabled'));
  if (tipsOn && opts.tipPaisa !== undefined) {
    if (
      !Number.isFinite(opts.tipPaisa) ||
      !Number.isInteger(opts.tipPaisa) ||
      opts.tipPaisa < 0 ||
      opts.tipPaisa > 50_000
    ) {
      throw badRequest('tipPaisa must be an integer 0–50000');
    }
    tipPaisa = opts.tipPaisa;
  }

  // Stage 15–16 lite — promo (flag promos_enabled)
  let discountPaisa = 0;
  let discountPercent = 0;
  let promoMinSubtotalPaisa = 0;
  let promoCode: string | null = null;
  let freeDeliveryFromPromo = false;
  const promosOn =
    !deps.isFeatureEnabled || (await deps.isFeatureEnabled('promos_enabled'));
  const rawPromo = opts.promoCode?.trim();
  if (promosOn && rawPromo && deps.resolvePromo) {
    const resolved = await deps.resolvePromo({ code: rawPromo });
    if (!resolved) {
      throw conflict(`Unknown or disabled promo: ${rawPromo}`, {
        code: 'PROMO_INVALID',
        promoCode: rawPromo.toUpperCase(),
      });
    }
    promoCode = resolved.code;
    promoMinSubtotalPaisa = resolved.minSubtotalPaisa;
    if (resolved.freeDelivery) {
      deliveryFeePaisa = 0;
      freeDeliveryAbovePaisa = 0;
      freeDeliveryFromPromo = true;
    }
    discountPercent = Math.max(0, resolved.discountPercent ?? 0);
    // fixed discount; percent computed in createOrder from subtotal
    discountPaisa = discountPercent > 0 ? 0 : Math.max(0, resolved.discountPaisa);
  } else if (promosOn && rawPromo && !deps.resolvePromo) {
    throw conflict('Promo not configured', { code: 'PROMO_NOT_CONFIGURED' });
  }

  // DYNAMIC_PRICING.md — surge multiplier applied to the charged fee (post-promo).
  let surgeMultiplier = 1;
  let surgeFeePaisa = 0;
  if (deliveryFeePaisa > 0 && deps.getSurgeMultiplier) {
    surgeMultiplier = Math.min(Math.max(await deps.getSurgeMultiplier(), 1), 3);
    surgeFeePaisa = Math.round(deliveryFeePaisa * (surgeMultiplier - 1));
    deliveryFeePaisa += surgeFeePaisa;
  }

  // Stage 20 — optional delivery note (max 200; createOrder normalizes)
  let deliveryNote: string | undefined;
  if (opts.deliveryNote !== undefined && opts.deliveryNote !== null) {
    const n = String(opts.deliveryNote).trim();
    if (n.length > 200) {
      throw badRequest('deliveryNote must be ≤ 200 characters');
    }
    if (n) deliveryNote = n;
  }
  // Stage 38 — structured note type (validated in createOrder)
  let deliveryNoteCode: string | undefined;
  if (opts.deliveryNoteCode !== undefined && opts.deliveryNoteCode !== null) {
    const c = String(opts.deliveryNoteCode).trim().toUpperCase();
    if (c) deliveryNoteCode = c;
  }

  const orderInput = {
    buyerId: userId,
    storeId: cart.storeId!,
    items: cart.items,
    deliveryFeePaisa,
    freeDeliveryAbovePaisa,
    surgeMultiplier,
    surgeFeePaisa,
    citySlug,
    tipPaisa,
    discountPaisa,
    discountPercent: discountPercent > 0 ? discountPercent : undefined,
    promoMinSubtotalPaisa,
    promoCode: promoCode ?? undefined,
    deliveryNote,
    deliveryNoteCode,
    cookingInstructions: opts.cookingInstructions,
    noCutlery: opts.noCutlery,
    paymentMethod: opts.paymentMethod,
    ...(lat !== undefined && lng !== undefined ? { deliveryLat: lat, deliveryLng: lng } : {}),
  };
  const order = opts.preview
    ? {
        id: '',
        status: 'QUOTE',
        ...(await deps.quoteOrder!(orderInput)),
        deliveryFeePaisa,
        surgeMultiplier,
        surgeFeePaisa,
        deliveryNote: deliveryNote ?? null,
        deliveryNoteCode: deliveryNoteCode ?? null,
      }
    : await deps.createOrder!({
        ...orderInput,
        ...(opts.expectedPricing ? { expectedPricing: opts.expectedPricing } : {}),
      });
  const tipApplied = order.tipPaisa ?? tipPaisa;
  const discountApplied = order.discountPaisa ?? discountPaisa;
  const subtotalPaisa =
    order.subtotalPaisa ??
    Math.max(
      0,
      order.totalPaisa -
        (order.appliedDeliveryFeePaisa ?? 0) -
        tipApplied +
        discountApplied,
    );
  const appliedDeliveryFeePaisa =
    order.appliedDeliveryFeePaisa ??
    Math.max(0, order.totalPaisa - subtotalPaisa - tipApplied + discountApplied);
  // Order now owns HARD stock for every line (promote-or-reserve at the root).
  // Free any SOFT holds the cart still carries — including lines that fell
  // back to a fresh AVAILABLE reserve (their holds would otherwise linger
  // until TTL). Best-effort: nothing left to release is a no-op.
  if (!opts.preview && deps.releaseSoftStock && cart.storeId) {
    try {
      await deps.releaseSoftStock(cart.storeId, cart.items, userId);
    } catch {
      // TTL sweeps leaks
    }
  }
  const cleared = opts.preview ? cart : await store.clearCart(userId);
  return {
    order: {
      id: order.id,
      status: order.status,
      totalPaisa: order.totalPaisa,
      ...('items' in order ? { items: (order as typeof order & { items?: CheckoutQuoteResult['items'] }).items } : {}),
      // DYNAMIC_PRICING.md fee itemization (persisted at order creation)
      deliveryFeePaisa: order.deliveryFeePaisa ?? 0,
      surgeMultiplier: order.surgeMultiplier ?? 1,
      surgeFeePaisa: order.surgeFeePaisa ?? 0,
      deliveryNote: order.deliveryNote ?? deliveryNote ?? null,
      deliveryNoteCode: order.deliveryNoteCode ?? deliveryNoteCode ?? null,
    },
    cart: cleared,
    pricing: {
      citySlug,
      deliveryFeePaisa: configDeliveryFeePaisa,
      freeDeliveryAbovePaisa,
      subtotalPaisa,
      appliedDeliveryFeePaisa,
      surgeMultiplier: order.surgeMultiplier ?? (appliedDeliveryFeePaisa > 0 ? surgeMultiplier : 1),
      surgeFeePaisa: order.surgeFeePaisa ?? Math.min(surgeFeePaisa, appliedDeliveryFeePaisa),
      freeDeliveryApplied:
        (configDeliveryFeePaisa > 0 && appliedDeliveryFeePaisa === 0) ||
        freeDeliveryFromPromo,
      tipPaisa: tipApplied,
      promoCode: order.promoCode ?? promoCode,
      discountPaisa: discountApplied,
      pinApplied,
      lat: lat ?? null,
      lng: lng ?? null,
      ...(stockTrimmed > 0 || stockRemoved > 0
        ? { stockTrimmed, stockRemoved }
        : {}),
    },
  };
}


export interface CheckoutQuoteResult {
  cart: Cart;
  items: {
    productId: string;
    quantity: number;
    unitPricePaisa: number;
    customizations?: { name: string; value: string; pricePaisa?: number }[];
  }[];
  totalPaisa: number;
  pricing: CheckoutResult['pricing'];
}

/** Build a short-lived checkout preview from server catalog and fee data. */
export async function quoteCheckout(
  userId: string,
  deps: CartServiceDeps = {},
  opts: {
    citySlug?: string;
    lat?: number;
    lng?: number;
    tipPaisa?: number;
    promoCode?: string;
  } = {},
): Promise<CheckoutQuoteResult> {
  const result = await checkout(userId, deps, { ...opts, preview: true });
  return {
    cart: result.cart,
    items: (result.order as CheckoutResult['order'] & { items?: CheckoutQuoteResult['items'] }).items ?? [],
    totalPaisa: result.order.totalPaisa,
    pricing: result.pricing,
  };
}

/**
 * Stage 3 lite: fill cart from a past order (default = last DELIVERED, else newest with lines).
 * Replaces current cart contents for that store.
 */
/**
 * Roadmap 2.5 — deterministic fallback candidate picker (LLM seam in deps).
 * Scores successful orders by status weight × recency; most items breaks ties.
 */
export function pickBestReorderCandidate(
  orders: ReorderCandidate[],
): ReorderCandidate | null {
  const withItems = orders.filter((o) => o.items.length > 0);
  if (withItems.length === 0) return null;
  const STATUS_WEIGHT: Record<string, number> = {
    DELIVERED: 100,
    SETTLED: 100,
    RETURNED: 60,
    SETTLEMENT_PENDING: 60,
  };
  const scored = withItems.map((o) => {
    const weight = STATUS_WEIGHT[String(o.status)] ?? 20;
    const recency = Math.max(0, 30 - (Date.now() - Date.parse(String(o.createdAt ?? ''))) / 86_400_000);
    return { o, score: weight + recency + Math.min(o.items.length, 10) };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored[0]!.o;
}

/**
 * Roadmap 2.5 — AI Reorder: pick best candidate among recent orders and fill
 * cart. Deterministic fallback (pickBestReorderCandidate) when no LLM wired.
 */
export async function reorderBest(
  userId: string,
  deps: CartServiceDeps = {},
): Promise<{ cart: Cart; sourceOrderId: string; candidate: ReorderCandidate }> {
  if (deps.isFeatureEnabled && !(await deps.isFeatureEnabled('reorder'))) {
    throw conflict('Feature disabled: reorder', {
      code: 'FEATURE_DISABLED',
      flag: 'reorder',
    });
  }
  if (!deps.listRecentOrdersForReorder) {
    throw conflict('AI reorder not wired', { code: 'REORDER_NOT_CONFIGURED' });
  }
  const recent = await deps.listRecentOrdersForReorder(userId, 5);
  const pick = deps.pickReorderCandidate ?? pickBestReorderCandidate;
  const candidate = pick(recent);
  if (!candidate) {
    throw notFound('No reorderable orders');
  }
  if (candidate.items.length === 0) {
    throw conflict('Order has no items to reorder', { code: 'EMPTY_ORDER' });
  }
  const cart = await store.setCart(userId, candidate.storeId, candidate.items);
  return { cart, sourceOrderId: candidate.orderId, candidate };
}

export async function reorderFromOrder(
  userId: string,
  orderId: string | undefined,
  deps: CartServiceDeps = {},
): Promise<{ cart: Cart; sourceOrderId: string }> {
  if (deps.isFeatureEnabled && !(await deps.isFeatureEnabled('reorder'))) {
    throw conflict('Feature disabled: reorder', {
      code: 'FEATURE_DISABLED',
      flag: 'reorder',
    });
  }
  if (!deps.getOrderLinesForReorder) {
    throw conflict('Reorder not wired', { code: 'REORDER_NOT_CONFIGURED' });
  }
  const lines = await deps.getOrderLinesForReorder({ buyerId: userId, orderId });
  if (!lines) throw notFound('Order');
  if (lines.items.length === 0) {
    throw conflict('Order has no items to reorder', { code: 'EMPTY_ORDER' });
  }
  const cart = await store.setCart(userId, lines.storeId, lines.items);
  return { cart, sourceOrderId: lines.orderId };
}
