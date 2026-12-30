import { createHash, randomUUID } from 'node:crypto';
import { badRequest, conflict, notFound } from '@faltu/utils/error';
import * as store from './store.js';
import * as favorites from './favorites.js';
import * as pin from './pin.js';
import type { Cart, CartLine } from './types.js';

export interface CreateOrderFromCartInput {
  buyerId: string;
  storeId: string;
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
  deliveryNote?: string;
  deliveryNoteCode?: string;
  cookingInstructions?: string;
  noCutlery?: boolean;
  paymentMethod?: 'PREPAID' | 'COD';
  deliveryLat?: number;
  deliveryLng?: number;
}

export interface CartOrderPricingQuote {
  items: { productId: string; quantity: number; unitPricePaisa: number; customizations: { name: string; value: string; pricePaisa: number }[] }[];
  subtotalPaisa: number;
  appliedDeliveryFeePaisa: number;
  tipPaisa: number;
  discountPaisa: number;
  totalPaisa: number;
  pricingFingerprint: string;
  resumeScheduledStore: boolean;
}

export type CreateOrderFromCart = (
  input: CreateOrderFromCartInput,
  expectedPricingFingerprint?: string,
  /** Durable request identity, linked to the created Order in the same DB transaction. */
  creationIdempotency?: { key: string; payloadHash: string; claimId: string },
) => Promise<{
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

export type QuoteOrderPricing = (input: CreateOrderFromCartInput) => Promise<CartOrderPricingQuote>;

export interface CheckoutQuoteKv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSec: number): Promise<void>;
  del(key: string): Promise<void>;
}

export interface CheckoutQuotePricing {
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
}

export interface CheckoutQuote {
  quoteId: string;
  expiresAt: string;
  storeId: string;
  itemCount: number;
  pricing: CheckoutQuotePricing;
}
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
  storeId: string;
  lat?: number;
  lng?: number;
}) => Promise<void>;

/** Stock for the authenticated holder. Checkout can supply the entire basket. */
export type GetAvailableForCart = (
  storeId: string,
  productIds: string[],
  buyerId: string,
  checkoutLines?: readonly CartLine[],
) => Promise<Record<string, number>>;

export interface CartServiceDeps {
  createOrder?: CreateOrderFromCart;
  quoteOrderPricing?: QuoteOrderPricing;
  checkoutQuoteKv?: CheckoutQuoteKv;
  /** Durable idempotency seams (order module via composition root; optional — legacy paths skip). */
  claimCheckoutOrder?: (buyerId: string, key: string, payloadHash: string) => Promise<unknown>;
  commitCheckoutOrder?: (buyerId: string, key: string, orderId: string) => Promise<void>;
  releaseCheckoutOrder?: (buyerId: string, key: string, claimId: string) => Promise<void>;
  recoverCheckoutOrder?: (buyerId: string, key: string, payloadHash: string) => Promise<unknown>;
  /** Read-only lookup; used when a reply is lost and the cart was already cleared. */
  lookupCommittedCheckoutOrder?: (buyerId: string, key: string) => Promise<string | null>;
  getOrderLinesForReorder?: GetOrderLinesForReorder;
  /** Roadmap 2.5 — AI reorder candidate source + picker. */
  listRecentOrdersForReorder?: ListRecentOrdersForReorder;
  pickReorderCandidate?: PickReorderCandidate;
  /** Resolve the cart store's authoritative city when the buyer omits a city hint. */
  resolveStoreCity?: (storeId: string) => Promise<string>;
  /** Reject a client-selected city that does not own the durable cart store. */
  assertStoreCityMatches?: (storeId: string, citySlug: string) => Promise<void>;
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
  isMenuStore?: (storeId: string) => Promise<boolean>;
  /** Authoritative restaurant sellability: store intake/open and product visibility. */
  assertRestaurantSellable?: (storeId: string, productIds: string[]) => Promise<void>;
  /** Stage 15 lite — promo codes. */
  resolvePromo?: ResolvePromo;
  /** Grocery quantities available to the authenticated buyer. */
  getAvailableForCart?: GetAvailableForCart;
  hasCheckoutReservation?: (storeId: string, buyerId: string, quoteId: string) => Promise<boolean>;
  /** One snapshot gives both the cap and the quantity already held for this buyer. */
  getCartLineStock?: (storeId: string, productId: string, buyerId: string) =>
    Promise<{ available: number; held: number }>;
  /** Recheck and reserve only the missing quantity under the inventory transaction. */
  ensureBuyerHold?: (storeId: string, productId: string, buyerId: string, target: number) => Promise<boolean>;
  /** Incremental fallback for adapters that do not support a target quantity. */
  softReserveStock?: (storeId: string, lines: CartLine[], holderKey?: string) => Promise<boolean>;
  /** Capture the buyer's hold versions before a cart write, then release only if still current. */
  prepareBuyerHoldRelease?: (storeId: string, lines: CartLine[], buyerId: string) => Promise<() => Promise<boolean>>;
  /** Legacy adapters without target-based hold reuse. */
  releaseSoftStock?: (storeId: string, lines: CartLine[], holderKey?: string) => Promise<boolean>;
}

export interface CartStockLine {
  productId: string;
  quantity: number;
  /** A listed dish has no grocery stock count. */
  available: number | null;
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
) {
  // Replacement baskets can contain multiple lines for one pack.
  const remaining = { ...available };
  const lines = items.map((i) => {
    const avail = remaining[i.productId] ?? 0;
    remaining[i.productId] = Math.max(0, avail - i.quantity);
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

async function menuCart(
  storeId: string,
  deps: CartServiceDeps,
  validateProducts?: string[],
): Promise<boolean> {
  if (!(await deps.isMenuStore?.(storeId))) return false;
  if (validateProducts) {
    if (!deps.assertRestaurantSellable) {
      throw conflict('Menu availability cannot be verified', { code: 'PRODUCT_NOT_AVAILABLE' });
    }
    await deps.assertRestaurantSellable(storeId, validateProducts);
  }
  return true;
}

async function prepareCartHoldRelease(
  userId: string,
  storeId: string | null,
  lines: CartLine[],
  deps: CartServiceDeps,
): Promise<(() => Promise<boolean>) | undefined> {
  const { prepareBuyerHoldRelease, releaseSoftStock } = deps;
  if (!storeId || !lines.length || (!prepareBuyerHoldRelease && !releaseSoftStock)) return;
  try {
    if (await menuCart(storeId, deps)) return;
    if (prepareBuyerHoldRelease) return await prepareBuyerHoldRelease(storeId, lines, userId);
    if (!deps.ensureBuyerHold && releaseSoftStock) return () => releaseSoftStock(storeId, lines, userId);
  } catch {
    // Never fall back to an unguarded release if the version read failed.
    return;
  }
}

async function releaseCartHold(release?: () => Promise<boolean>): Promise<void> {
  try {
    await release?.();
  } catch {
    // Best effort after mutation. Expiry recovers any remaining grocery hold.
  }
}

function productQuantity(cart: Cart, productId: string): number {
  return cart.items.reduce((units, item) => units + (item.productId === productId ? item.quantity : 0), 0);
}

async function checkLineChange(
  buyerId: string,
  storeId: string,
  productId: string,
  current: number,
  target: number,
  deps: CartServiceDeps,
): Promise<void> {
  if (!target || await menuCart(storeId, deps, target > current ? [productId] : undefined)) return;
  const check = Boolean(deps.getCartLineStock || deps.getAvailableForCart) &&
    (!deps.isFeatureEnabled || await deps.isFeatureEnabled('cart_stock_check'));
  const hold = target > current && Boolean(deps.ensureBuyerHold || deps.softReserveStock) &&
    (!deps.isFeatureEnabled || await deps.isFeatureEnabled('soft_stock_hold'));
  if (!check && !hold) return;

  const level = await deps.getCartLineStock?.(storeId, productId, buyerId);
  if (check) {
    const available = level
      ? level.available + level.held
      : (await deps.getAvailableForCart?.(storeId, [productId], buyerId))?.[productId] ?? 0;
    if (target > available) {
      throw conflict('Requested quantity exceeds available stock', {
        code: 'CART_INSUFFICIENT_STOCK', productId, quantity: target, available,
      });
    }
  }
  if (!hold) return;

  // The projection can be stale by the time we reserve. Production rechecks
  // the buyer's hold inside the transaction, including retries after a lost save.
  let ok: boolean;
  if (deps.ensureBuyerHold) {
    ok = await deps.ensureBuyerHold(storeId, productId, buyerId, target);
  } else {
    const missing = target - (level?.held ?? current);
    if (missing <= 0 || !deps.softReserveStock) return;
    ok = await deps.softReserveStock(storeId, [{ productId, quantity: missing }], buyerId);
  }
  if (!ok) {
    throw conflict('Requested quantity exceeds available stock', {
      code: 'CART_INSUFFICIENT_STOCK', productId, quantity: target,
    });
  }
}

/**
 * Add/merge line into cart.
 * For groceries, check the total but reserve only the positive delta.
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

  // Never let an API add silently discard a buyer's existing basket. The buyer
  // must explicitly clear/replace the cart first (the mobile conflict dialog
  // does this); this guard also protects callers that bypass that UI.
  const snapshot = await store.readSnapshot(userId);
  const currentCart = snapshot.cart;
  if (currentCart.storeId && currentCart.storeId !== storeId && currentCart.items.length > 0) {
    throw conflict('Cart belongs to another store. Clear it before adding items from this store.', {
      code: 'CART_STORE_MISMATCH',
      currentStoreId: currentCart.storeId,
      requestedStoreId: storeId,
      currentItemCount: currentCart.items.reduce((count, line) => count + line.quantity, 0),
    });
  }

  const existing = productQuantity(currentCart, productId);
  await checkLineChange(userId, storeId, productId, existing, existing + quantity, deps);
  return store.addItem(snapshot, storeId, productId, quantity, customizations);
}

export async function removeItem(
  userId: string,
  productId: string,
  deps: CartServiceDeps = {},
): Promise<Cart> {
  const snapshot = await store.readSnapshot(userId);
  const before = snapshot.cart;
  const qty = productQuantity(before, productId);
  const release = qty
    ? await prepareCartHoldRelease(userId, before.storeId, [{ productId, quantity: qty }], deps)
    : undefined;
  const cart = await store.removeItem(snapshot, productId);
  if (release) await releaseCartHold(release);
  return cart;
}

/**
 * Stage 22 lite: set absolute cart line quantity (0 = remove).
 * With stock checks active, enforce the buyer-specific grocery cap.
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

  const snapshot = await store.readSnapshot(userId);
  const before = snapshot.cart;

  const storeId = before.storeId;
  const oldQty = before.items.find((i) => i.productId === productId)?.quantity ?? 0;
  if (!oldQty || !storeId) throw notFound('Cart item');
  const total = productQuantity(before, productId);
  // PATCH changes the first matching line. Zero removes all lines for this pack.
  const delta = quantity === 0 ? -total : quantity - oldQty;
  await checkLineChange(userId, storeId, productId, total, total + delta, deps);
  const release = delta < 0
    ? await prepareCartHoldRelease(userId, storeId, [{ productId, quantity: -delta }], deps)
    : undefined;
  const cart = await store.setItemQuantity(snapshot, productId, quantity);
  if (release) await releaseCartHold(release);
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
  items: CartLine[],
  deps: CartServiceDeps = {},
): Promise<Cart> {
  if (items.length) await menuCart(storeId, deps, items.map(line => line.productId));
  return store.setCart(userId, storeId, items);
}

export async function clearCart(
  userId: string,
  deps: CartServiceDeps = {},
): Promise<Cart> {
  const snapshot = await store.readSnapshot(userId);
  const before = snapshot.cart;
  const release = await prepareCartHoldRelease(userId, before.storeId, before.items, deps);
  const cart = await store.clearCart(snapshot);
  if (release) await releaseCartHold(release);
  return cart;
}

/**
 * Compare a single snapshot to this buyer’s stock or menu availability.
 * When inventory hook missing → ok:true with empty availability (null-safe pass).
 */
export async function checkCartStock(
  userId: string,
  deps: CartServiceDeps = {},
  opts: { shortOnly?: boolean } = {},
): Promise<CartStockCheck> {
  return checkCartSnapshot(await store.getCart(userId), deps, opts);
}

export async function checkCartSnapshot(
  cart: Cart,
  deps: CartServiceDeps,
  opts: { shortOnly?: boolean } = {},
): Promise<CartStockCheck> {
  const userId = cart.userId;
  if (!cart.storeId || cart.items.length === 0) {
    return { ok: true, storeId: cart.storeId, lines: [] };
  }
  const menu = await menuCart(cart.storeId, deps, cart.items.map(item => item.productId));
  if (menu || !deps.getAvailableForCart) {
    return {
      ok: true,
      storeId: cart.storeId,
      lines: opts.shortOnly ? [] : cart.items.map((i) => ({
        productId: i.productId,
        quantity: i.quantity,
        available: menu ? null : i.quantity,
        ok: true,
      })),
    };
  }
  const map = await deps.getAvailableForCart(
    cart.storeId,
    cart.items.map((i) => i.productId),
    userId,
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
 * Reduce grocery quantities to buyer-specific stock. Never trim menu items.
 * - available 0 → remove line
 * - available < qty → set qty = available
 * - already ok → unchanged
 * No inventory hook → no-op (returns current cart + stock check).
 */
export async function trimCartToStock(
  userId: string,
  deps: CartServiceDeps = {},
): Promise<TrimCartStockResult> {
  const { cart, raw } = await store.readSnapshot(userId);
  if (!cart.storeId || cart.items.length === 0) {
    return {
      cart,
      trimmed: 0,
      removed: 0,
      stock: { ok: true, storeId: cart.storeId, lines: [] },
    };
  }
  if (!deps.getAvailableForCart || await menuCart(cart.storeId, deps)) {
    const stock = await checkCartSnapshot(cart, deps);
    return { cart, trimmed: 0, removed: 0, stock };
  }
  const map = await deps.getAvailableForCart(
    cart.storeId,
    cart.items.map((i) => i.productId),
    userId,
  );
  let trimmed = 0;
  let removed = 0;
  const nextItems: CartLine[] = [];
  const { lines } = evaluateCartStock(cart.items, map);
  for (const [index, line] of cart.items.entries()) {
    const avail = lines[index]!.available;
    if (avail <= 0) {
      removed += 1;
      trimmed += 1;
      continue;
    }
    if (line.quantity > avail) {
      nextItems.push({ ...line, quantity: avail });
      trimmed += 1;
    } else {
      nextItems.push(line);
    }
  }
  const updated =
    trimmed > 0
      ? await store.setCart(userId, cart.storeId, nextItems, raw)
      : cart;
  const stock = await checkCartSnapshot(updated, deps);
  return { cart: updated, trimmed, removed, stock };
}

export interface CheckoutResult {
  order: {
    id: string;
    status: string;
    totalPaisa: number;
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

export interface CheckoutRequestOptions {
  citySlug?: string;
  lat?: number;
  lng?: number;
  tipPaisa?: number;
  promoCode?: string;
  deliveryNote?: string;
  deliveryNoteCode?: string;
  cookingInstructions?: string;
  noCutlery?: boolean;
  trimStock?: boolean;
  paymentMethod?: 'PREPAID' | 'COD';
  quoteId?: string;
}

interface PreparedCheckout {
  cart: Cart;
  orderInput: CreateOrderFromCartInput;
  cartFingerprint: string;
  optionsFingerprint: string;
  stockTrimmed: number;
  stockRemoved: number;
  pinApplied: boolean;
  configDeliveryFeePaisa: number;
  freeDeliveryAbovePaisa: number;
  freeDeliveryFromPromo: boolean;
  surgeMultiplier: number;
  surgeFeePaisa: number;
}

interface StoredCheckoutQuote {
  userId: string;
  storeId: string;
  cartFingerprint: string;
  optionsFingerprint: string;
  pricingFingerprint: string;
  quote: CheckoutQuote;
}

const CHECKOUT_QUOTE_TTL_SECONDS = 120;
const checkoutQuoteKey = (quoteId: string) => 'faltu:checkout:quote:' + quoteId;

function fingerprint(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function cartFingerprint(cart: Cart): string {
  return fingerprint({
    storeId: cart.storeId,
    items: cart.items.map((line) => ({
      productId: line.productId,
      quantity: line.quantity,
      customizations: line.customizations ?? [],
    })),
  });
}

function checkoutOptionsFingerprint(input: CreateOrderFromCartInput): string {
  return fingerprint({
    storeId: input.storeId,
    citySlug: input.citySlug ?? null,
    deliveryLat: input.deliveryLat ?? null,
    deliveryLng: input.deliveryLng ?? null,
    tipPaisa: input.tipPaisa ?? 0,
    promoCode: input.promoCode?.trim().toUpperCase() ?? null,
    deliveryNote: input.deliveryNote ?? null,
    deliveryNoteCode: input.deliveryNoteCode ?? null,
    cookingInstructions: input.cookingInstructions ?? null,
    noCutlery: input.noCutlery ?? false,
    paymentMethod: input.paymentMethod ?? 'PREPAID',
  });
}

/** Shared read-only checkout preparation. No order or HARD stock is reserved. */
async function prepareCheckout(
  userId: string,
  deps: CartServiceDeps,
  opts: CheckoutRequestOptions,
  allowStockTrim: boolean,
): Promise<PreparedCheckout> {
  let cart = await store.getCart(userId);
  if (!cart.storeId || cart.items.length === 0) {
    throw conflict('Cart is empty', { code: 'EMPTY_CART' });
  }
  const productIds = cart.items.map(item => item.productId);
  const menu = await menuCart(cart.storeId, deps, productIds);
  // This validator also checks product ownership and listing for grocery SKUs.
  if (!menu) await deps.assertRestaurantSellable?.(cart.storeId, productIds);

  let stockTrimmed = 0;
  let stockRemoved = 0;
  if (!menu && deps.getAvailableForCart) {
    const stockOn = !deps.isFeatureEnabled || (await deps.isFeatureEnabled('cart_stock_check'));
    if (stockOn) {
      const map = await deps.getAvailableForCart(cart.storeId, cart.items.map((item) => item.productId), userId, cart.items);
      const checked = evaluateCartStock(cart.items, map);
      // A prior attempt can commit HARD and lose the order insert. Defer the
      // stock precheck only for that intent. The claim and journal still have
      // to match under lock before reusing the effect.
      const reserved = !checked.ok && allowStockTrim && opts.quoteId && deps.claimCheckoutOrder &&
        await deps.hasCheckoutReservation?.(cart.storeId, userId, opts.quoteId);
      if (!checked.ok && allowStockTrim && opts.trimStock) {
        const trimmed = await trimCartToStock(userId, deps);
        stockTrimmed = trimmed.trimmed;
        stockRemoved = trimmed.removed;
        cart = trimmed.cart;
        if (!cart.storeId || cart.items.length === 0) {
          throw conflict('Cart empty after stock trim', {
            code: 'EMPTY_CART',
            trimmed: stockTrimmed,
            removed: stockRemoved,
          });
        }
        const afterTrim = await deps.getAvailableForCart(cart.storeId, cart.items.map((item) => item.productId), userId, cart.items);
        const checkedAfterTrim = evaluateCartStock(cart.items, afterTrim);
        if (!checkedAfterTrim.ok) {
          throw conflict('Insufficient stock for one or more cart lines', {
            code: 'CART_INSUFFICIENT_STOCK',
            lines: checkedAfterTrim.lines.filter((line) => !line.ok),
          });
        }
      } else if (!checked.ok && !reserved) {
        throw conflict('Insufficient stock for one or more cart lines', {
          code: 'CART_INSUFFICIENT_STOCK',
          lines: checked.lines.filter((line) => !line.ok),
        });
      }
    }
  }

  let lat = opts.lat;
  let lng = opts.lng;
  let citySlug = opts.citySlug?.trim() || '';
  let pinApplied = false;
  const needPin = lat === undefined || lng === undefined || !citySlug;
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
      // Serviceability below still decides whether checkout is allowed.
    }
  }
  // The cart's store may have changed after a stock trim. Its persisted
  // identity is the authority for choosing the city used for fees and hours.
  const serviceabilityStoreId = cart.storeId;
  if (!serviceabilityStoreId) {
    throw conflict('Cart is empty', { code: 'EMPTY_CART' });
  }
  // Production never books an order against a synthetic city-center pin,
  // even when a serviceability feature flag is disabled for rollout/testing.
  if (process.env['NODE_ENV'] === 'production' && (lat == null || lng == null)) {
    throw badRequest('A delivery pin is required for live checkout', { code: 'PIN_REQUIRED' });
  }
  if (!citySlug) {
    if (deps.resolveStoreCity) {
      const resolved = await deps.resolveStoreCity(serviceabilityStoreId);
      if (typeof resolved !== 'string' || !resolved.trim()) {
        throw conflict('Store city is not configured for checkout', {
          code: 'STORE_CITY_NOT_CONFIGURED',
        });
      }
      citySlug = resolved.trim();
    } else if (process.env['NODE_ENV'] === 'production') {
      // Never silently inherit Gurgaon when a new Bihar store's address
      // carries coordinates but no explicit city slug.
      throw conflict('Checkout store-city resolver is not configured', {
        code: 'STORE_CITY_GUARD_UNAVAILABLE',
      });
    } else {
      // Local fixtures retain the legacy demo default for compatibility.
      citySlug = deps.defaultCitySlug || 'gurgaon';
    }
  }
  // Do not price a Patna outlet with a cheaper client-selected city.
  // Check before serviceability, fee lookup, quote creation, or HARD stock reservation.
  if (deps.assertStoreCityMatches) {
    await deps.assertStoreCityMatches(serviceabilityStoreId, citySlug);
  } else if (process.env['NODE_ENV'] === 'production') {
    throw conflict('Checkout store-city guard is not configured', {
      code: 'STORE_CITY_GUARD_UNAVAILABLE',
    });
  }

  const enforce = process.env['NODE_ENV'] === 'production' ||
    !deps.isFeatureEnabled || (await deps.isFeatureEnabled('serviceability_enforcement'));
  if (enforce) {
    // A disabled/missing serviceability injection is not an authorization to
    // place live orders outside a store's delivery area or operating hours.
    // In non-production test/dev, preserve the legacy optional seam.
    if (!deps.assertCheckoutAllowed) {
      if (process.env['NODE_ENV'] === 'production') {
        throw conflict('Checkout serviceability guard is not configured', {
          code: 'SERVICEABILITY_GUARD_UNAVAILABLE',
        });
      }
    } else {
      await deps.assertCheckoutAllowed({ citySlug, storeId: serviceabilityStoreId, lat, lng });
    }
  }

  let deliveryFeePaisa = 0;
  let freeDeliveryAbovePaisa = 0;
  const feesEnabled = !deps.isFeatureEnabled || (await deps.isFeatureEnabled('city_delivery_fees'));
  if (feesEnabled) {
    if (!deps.getCityDeliveryFees && process.env['NODE_ENV'] === 'production') {
      throw conflict('City fee resolver is not configured', {
        code: 'CITY_PRICING_UNAVAILABLE',
        citySlug,
      });
    }
    if (deps.getCityDeliveryFees) {
      const fees = await deps.getCityDeliveryFees(citySlug);
      // A failed config lookup must never become a free-delivery promotion.
      if (!fees || ![fees.deliveryFeePaisa, fees.freeDeliveryAbovePaisa]
        .every((value) => Number.isSafeInteger(value) && value >= 0)) {
        throw conflict('City delivery pricing is unavailable', {
          code: 'CITY_PRICING_UNAVAILABLE',
          citySlug,
        });
      }
      deliveryFeePaisa = fees.deliveryFeePaisa;
      freeDeliveryAbovePaisa = fees.freeDeliveryAbovePaisa;
    }
  }
  const configDeliveryFeePaisa = deliveryFeePaisa;

  let tipPaisa = 0;
  const tipsOn = !deps.isFeatureEnabled || (await deps.isFeatureEnabled('tips_enabled'));
  if (tipsOn && opts.tipPaisa !== undefined) {
    if (!Number.isFinite(opts.tipPaisa) || !Number.isInteger(opts.tipPaisa) || opts.tipPaisa < 0 || opts.tipPaisa > 50_000) {
      throw badRequest('tipPaisa must be an integer 0–50000');
    }
    tipPaisa = opts.tipPaisa;
  }

  let discountPaisa = 0;
  let discountPercent = 0;
  let promoMinSubtotalPaisa = 0;
  let promoCode: string | undefined;
  let freeDeliveryFromPromo = false;
  const promosOn = !deps.isFeatureEnabled || (await deps.isFeatureEnabled('promos_enabled'));
  const rawPromo = opts.promoCode?.trim();
  if (promosOn && rawPromo && deps.resolvePromo) {
    const resolved = await deps.resolvePromo({ code: rawPromo });
    if (!resolved) {
      throw conflict('Unknown or disabled promo', { code: 'PROMO_INVALID', promoCode: rawPromo.toUpperCase() });
    }
    promoCode = resolved.code;
    promoMinSubtotalPaisa = resolved.minSubtotalPaisa;
    if (resolved.freeDelivery) {
      deliveryFeePaisa = 0;
      freeDeliveryAbovePaisa = 0;
      freeDeliveryFromPromo = true;
    }
    discountPercent = Math.max(0, resolved.discountPercent ?? 0);
    discountPaisa = discountPercent > 0 ? 0 : Math.max(0, resolved.discountPaisa);
  } else if (promosOn && rawPromo && !deps.resolvePromo) {
    throw conflict('Promo not configured', { code: 'PROMO_NOT_CONFIGURED' });
  }

  let surgeMultiplier = 1;
  let surgeFeePaisa = 0;
  if (deliveryFeePaisa > 0 && deps.getSurgeMultiplier) {
    surgeMultiplier = Math.min(Math.max(await deps.getSurgeMultiplier(), 1), 3);
    surgeFeePaisa = Math.round(deliveryFeePaisa * (surgeMultiplier - 1));
    deliveryFeePaisa += surgeFeePaisa;
  }

  let deliveryNote: string | undefined;
  if (opts.deliveryNote !== undefined && opts.deliveryNote !== null) {
    const normalized = String(opts.deliveryNote).trim();
    if (normalized.length > 200) throw badRequest('deliveryNote must be ≤ 200 characters');
    if (normalized) deliveryNote = normalized;
  }
  const deliveryNoteCode = opts.deliveryNoteCode?.trim().toUpperCase() || undefined;
  const orderInput: CreateOrderFromCartInput = {
    buyerId: userId,
    storeId: cart.storeId,
    items: cart.items,
    deliveryFeePaisa,
    freeDeliveryAbovePaisa,
    surgeMultiplier,
    surgeFeePaisa,
    citySlug,
    tipPaisa,
    discountPaisa,
    ...(discountPercent > 0 ? { discountPercent } : {}),
    promoMinSubtotalPaisa,
    ...(promoCode ? { promoCode } : {}),
    ...(deliveryNote ? { deliveryNote } : {}),
    ...(deliveryNoteCode ? { deliveryNoteCode } : {}),
    ...(opts.cookingInstructions?.trim() ? { cookingInstructions: opts.cookingInstructions.trim() } : {}),
    ...(opts.noCutlery ? { noCutlery: true } : {}),
    paymentMethod: opts.paymentMethod,
    ...(lat !== undefined && lng !== undefined ? { deliveryLat: lat, deliveryLng: lng } : {}),
  };

  return {
    cart,
    orderInput,
    cartFingerprint: cartFingerprint(cart),
    optionsFingerprint: checkoutOptionsFingerprint(orderInput),
    stockTrimmed,
    stockRemoved,
    pinApplied,
    configDeliveryFeePaisa,
    freeDeliveryAbovePaisa,
    freeDeliveryFromPromo,
    surgeMultiplier,
    surgeFeePaisa,
  };
}

function toCheckoutQuotePricing(prepared: PreparedCheckout, pricing: CartOrderPricingQuote): CheckoutQuotePricing {
  return {
    subtotalPaisa: pricing.subtotalPaisa,
    deliveryFeePaisa: prepared.configDeliveryFeePaisa,
    appliedDeliveryFeePaisa: pricing.appliedDeliveryFeePaisa,
    freeDeliveryAbovePaisa: prepared.freeDeliveryAbovePaisa,
    freeDeliveryApplied:
      (prepared.configDeliveryFeePaisa > 0 && pricing.appliedDeliveryFeePaisa === 0) ||
      prepared.freeDeliveryFromPromo,
    tipPaisa: pricing.tipPaisa,
    promoCode: prepared.orderInput.promoCode ?? null,
    discountPaisa: pricing.discountPaisa,
    surgeMultiplier: prepared.surgeMultiplier,
    // A free-delivery threshold waives the full fee, including surge. Match
    // the amount persisted on the order rather than displaying an uncharged uplift.
    surgeFeePaisa: pricing.appliedDeliveryFeePaisa > 0
      ? Math.max(0, Math.min(prepared.surgeFeePaisa, pricing.appliedDeliveryFeePaisa))
      : 0,
    totalPaisa: pricing.totalPaisa,
    lines: pricing.items.map((item) => ({
      productId: item.productId,
      quantity: item.quantity,
      unitPricePaisa: item.unitPricePaisa,
      lineTotalPaisa: item.unitPricePaisa * item.quantity,
    })),
  };
}

async function cartAfterCommit(userId: string, orderId: string): Promise<Cart> {
  try {
    return await store.getCart(userId);
  } catch {
    // A shared-store outage after commit must not invite another order.
    throw conflict('Checkout was already placed. Open the existing order.', {
      code: 'CHECKOUT_ALREADY_PLACED',
      orderId,
    });
  }
}

export async function quoteCheckout(
  userId: string,
  deps: CartServiceDeps = {},
  opts: CheckoutRequestOptions = {},
): Promise<CheckoutQuote> {
  if (!deps.quoteOrderPricing || !deps.checkoutQuoteKv) {
    throw conflict('Checkout quote is not configured', { code: 'CHECKOUT_QUOTE_NOT_CONFIGURED' });
  }
  if (opts.trimStock) throw badRequest('Stock trim must be completed before requesting a checkout quote');
  const prepared = await prepareCheckout(userId, deps, opts, false);
  const priced = await deps.quoteOrderPricing(prepared.orderInput);
  const quoteId = randomUUID();
  const expiresAt = new Date(Date.now() + CHECKOUT_QUOTE_TTL_SECONDS * 1000).toISOString();
  const quote: CheckoutQuote = {
    quoteId,
    expiresAt,
    storeId: prepared.cart.storeId!,
    itemCount: prepared.cart.items.reduce((count, item) => count + item.quantity, 0),
    pricing: toCheckoutQuotePricing(prepared, priced),
  };
  const stored: StoredCheckoutQuote = {
    userId,
    storeId: prepared.cart.storeId!,
    cartFingerprint: prepared.cartFingerprint,
    optionsFingerprint: prepared.optionsFingerprint,
    pricingFingerprint: priced.pricingFingerprint,
    quote,
  };
  await deps.checkoutQuoteKv.set(checkoutQuoteKey(quoteId), JSON.stringify(stored), CHECKOUT_QUOTE_TTL_SECONDS);
  return quote;
}

export async function checkout(
  userId: string,
  deps: CartServiceDeps = {},
  opts: CheckoutRequestOptions = {},
): Promise<CheckoutResult> {
  if (!deps.createOrder) throw conflict('Checkout not wired', { code: 'CHECKOUT_NOT_CONFIGURED' });
  if (opts.quoteId && opts.trimStock) {
    throw badRequest('A quoted checkout cannot auto-trim stock; review the updated cart and request a new quote');
  }
  let prepared: PreparedCheckout;
  try {
    prepared = await prepareCheckout(userId, deps, opts, true);
  } catch (err) {
    // The first request may have already committed and cleared the buyer's
    // basket. A retry must identify the existing order, not tell the buyer
    // to place another order or fabricate a fresh quote from an empty cart.
    if (opts.quoteId && deps.lookupCommittedCheckoutOrder) {
      const orderId = await deps.lookupCommittedCheckoutOrder(userId, opts.quoteId);
      if (orderId) {
        throw conflict('Checkout was already placed; open the existing order', {
          code: 'CHECKOUT_ALREADY_PLACED',
          orderId,
        });
      }
    }
    throw err;
  }
  let expectedPricingFingerprint: string | undefined;
  let quoteKey: string | undefined;
  let durableClaimed = false;
  let claimedPayloadHash: string | undefined;
  let claimId: string | undefined;
  if (opts.quoteId) {
    if (!deps.checkoutQuoteKv || !deps.quoteOrderPricing) {
      throw conflict('Checkout quote is not configured', { code: 'CHECKOUT_QUOTE_NOT_CONFIGURED' });
    }
    quoteKey = checkoutQuoteKey(opts.quoteId);
    const raw = await deps.checkoutQuoteKv.get(quoteKey);
    let stored: StoredCheckoutQuote | null = null;
    try {
      stored = raw ? (JSON.parse(raw) as StoredCheckoutQuote) : null;
    } catch {
      // Malformed record: fall through as absent (never trust the payload).
    }
    if (stored && stored.quote && stored.quote.quoteId !== opts.quoteId) {
      stored = null; // malformed record: do not trust the payload shape
    }
    if (stored && stored.userId !== userId) {
      // Ownership before anything else; never leak/act on another buyer's quote.
      throw conflict('Checkout quote expired. Review the latest total and try again.', {
        code: 'CHECKOUT_QUOTE_EXPIRED',
      });
    }
    const qid = opts.quoteId;
    // Durable claim before the TTL'd Redis copy: a crash after ORDER_COMMIT
    // replays the already-created order instead of re-creating a duplicate.
    if (deps.claimCheckoutOrder) {
      const payloadHash = fingerprint({ c: prepared.cartFingerprint, o: prepared.optionsFingerprint });
      const claim = (await deps.claimCheckoutOrder(userId, qid, payloadHash)) as
        | { claimed: true; claimId: string }
        | { claimed: false; orderId: string; payloadHashMismatch: boolean };
      if (!claim.claimed && claim.orderId) {
        // A quote belongs to its original immutable buyer intent. Replaying a
        // different cart/pin/tender must not return the old order or clear the
        // buyer's newly edited cart.
        if (claim.payloadHashMismatch) {
          throw conflict('Checkout quote was already used with different checkout details', {
            code: 'CHECKOUT_QUOTE_USED',
          });
        }
        const placedOrder = await deps.recoverCheckoutOrder?.(userId, qid, payloadHash) as
          | { id: string; status: string; totalPaisa: number; deliveryFeePaisa?: number; surgeMultiplier?: number; surgeFeePaisa?: number; subtotalPaisa?: number; appliedDeliveryFeePaisa?: number; tipPaisa?: number; discountPaisa?: number; promoCode?: string | null; deliveryNote?: string | null; deliveryNoteCode?: string | null }
          | undefined;
        if (!placedOrder) {
          throw conflict('Recovered order is unavailable. Contact support quote the order id or retry checkout.', {
            code: 'CHECKOUT_RECOVERY_UNAVAILABLE',
          });
        }
        await store.clearCartIfUnchanged(userId, prepared.cart).catch(() => undefined);
        const liveCart = await cartAfterCommit(userId, placedOrder.id);
        // Durable pricing snapshot: prefer the persisted order fields, then the
        // (still-TTL'd) quote pricing, then the current prepared values. Never
        // zero out tip/discount/promo on recovery — that would hand the buyer a
        // wrong breakdown and diverge from the original checkout response.
        const quotePricing = stored?.quote?.pricing;
        const recoveredDeliveryFeePaisa = placedOrder.deliveryFeePaisa ?? quotePricing?.appliedDeliveryFeePaisa ?? 0;
        const recoveredTipPaisa = placedOrder.tipPaisa ?? quotePricing?.tipPaisa ?? prepared.orderInput.tipPaisa ?? 0;
        const recoveredDiscountPaisa = placedOrder.discountPaisa ?? quotePricing?.discountPaisa ?? prepared.orderInput.discountPaisa ?? 0;
        const recoveredPromoCode = placedOrder.promoCode ?? quotePricing?.promoCode ?? prepared.orderInput.promoCode ?? null;
        const recoveredSubtotalPaisa = placedOrder.subtotalPaisa ?? quotePricing?.subtotalPaisa ?? Math.max(0, placedOrder.totalPaisa - recoveredDeliveryFeePaisa - recoveredTipPaisa + recoveredDiscountPaisa);
        return {
          order: {
            id: placedOrder.id,
            status: placedOrder.status,
            totalPaisa: placedOrder.totalPaisa,
            deliveryFeePaisa: recoveredDeliveryFeePaisa,
            surgeMultiplier: placedOrder.surgeMultiplier ?? quotePricing?.surgeMultiplier,
            surgeFeePaisa: placedOrder.surgeFeePaisa ?? quotePricing?.surgeFeePaisa,
            deliveryNote: placedOrder.deliveryNote ?? prepared.orderInput.deliveryNote ?? null,
            deliveryNoteCode: placedOrder.deliveryNoteCode ?? prepared.orderInput.deliveryNoteCode ?? null,
          },
          cart: liveCart,
          pricing: {
            citySlug: prepared.orderInput.citySlug ?? null,
            deliveryFeePaisa: quotePricing?.deliveryFeePaisa ?? recoveredDeliveryFeePaisa,
            freeDeliveryAbovePaisa: quotePricing?.freeDeliveryAbovePaisa ?? prepared.freeDeliveryAbovePaisa,
            subtotalPaisa: recoveredSubtotalPaisa,
            appliedDeliveryFeePaisa: placedOrder.appliedDeliveryFeePaisa ?? quotePricing?.appliedDeliveryFeePaisa ?? recoveredDeliveryFeePaisa,
            freeDeliveryApplied: (placedOrder.appliedDeliveryFeePaisa ?? quotePricing?.appliedDeliveryFeePaisa ?? recoveredDeliveryFeePaisa) === 0,
            tipPaisa: recoveredTipPaisa,
            promoCode: recoveredPromoCode,
            discountPaisa: recoveredDiscountPaisa,
            pinApplied: prepared.pinApplied,
            lat: prepared.orderInput.deliveryLat ?? null,
            lng: prepared.orderInput.deliveryLng ?? null,
          },
        };
      }
      if (!claim.claimed || typeof claim.claimId !== 'string' || !claim.claimId) {
        throw conflict('Checkout claim unavailable', { code: 'CHECKOUT_IDEMPOTENCY_UNAVAILABLE' });
      }
      claimId = claim.claimId;
      durableClaimed = true;
      claimedPayloadHash = payloadHash;
    }
    if (!stored || !stored.quote ||
        !Number.isFinite(Date.parse(stored.quote.expiresAt)) ||
        Date.parse(stored.quote.expiresAt) <= Date.now()) {
      // Claim is freshly created: release it so a later re-quote is not
      // blocked by a pending row for a quote that never proceeds.
      if (durableClaimed && claimId) await deps.releaseCheckoutOrder?.(userId, qid, claimId).catch(() => undefined);
      // Only delete malformed/expired data. A different buyer presenting a
      // quote ID must not be able to invalidate the owner's still-live quote.
      if (raw && (!stored || stored.userId === userId)) {
        await deps.checkoutQuoteKv.del(quoteKey).catch(() => undefined);
      }
      throw conflict('Checkout quote expired. Review the latest total and try again.', {
        code: 'CHECKOUT_QUOTE_EXPIRED',
      });
    }
    durableClaimed = !!deps.claimCheckoutOrder;
    try {
      if (
        stored.storeId !== prepared.cart.storeId ||
        stored.cartFingerprint !== prepared.cartFingerprint ||
        stored.optionsFingerprint !== prepared.optionsFingerprint
      ) {
        throw conflict('Cart or checkout details changed. Review the latest total and request a new quote.', {
          code: 'CHECKOUT_QUOTE_CHANGED',
        });
      }
      const currentPricing = await deps.quoteOrderPricing(prepared.orderInput);
      if (currentPricing.pricingFingerprint !== stored.pricingFingerprint) {
        throw conflict('Prices, fees, stock or promotion changed. Review the updated total and request a new quote.', {
          code: 'CHECKOUT_QUOTE_CHANGED',
          pricing: toCheckoutQuotePricing(prepared, currentPricing),
        });
      }
      expectedPricingFingerprint = stored.pricingFingerprint;
    } catch (e) {
      if (durableClaimed && claimId) await deps.releaseCheckoutOrder?.(userId, qid, claimId).catch(() => undefined);
      throw e;
    }
  }

  // Re-read immediately before order creation. If a second device or tab
  // changed the cart since the quote snapshot, do not place the stale basket.
  try {
    const latestCart = await store.getCart(userId);
    if (cartFingerprint(latestCart) !== prepared.cartFingerprint) {
      throw conflict('Cart changed during checkout. Review your basket and request a new total.', {
        code: 'CHECKOUT_QUOTE_CHANGED',
      });
    }
  } catch (error) {
    if (durableClaimed && opts.quoteId && claimId) {
      await deps.releaseCheckoutOrder?.(userId, opts.quoteId, claimId).catch(() => undefined);
    }
    throw error;
  }
  // The quote/order key is durable only if the Order INSERT and claim linkage
  // happen together. Never fall back to the old commit-after-insert contract.
  if (opts.quoteId && (!durableClaimed || !claimedPayloadHash || !claimId)) {
    throw conflict('Durable quoted checkout is unavailable', {
      code: 'CHECKOUT_IDEMPOTENCY_UNAVAILABLE',
    });
  }
  // Once order insertion has started, a network/COMMIT ambiguity means
  // the request key MUST remain recoverable. Do not release it on error.
  // Non-quote callers retain the legacy one-argument shape.
  const order = expectedPricingFingerprint === undefined
    ? await deps.createOrder(prepared.orderInput)
    : await deps.createOrder(prepared.orderInput, expectedPricingFingerprint, {
        key: opts.quoteId!,
        payloadHash: claimedPayloadHash!,
        claimId: claimId!,
      });
  if (quoteKey && deps.checkoutQuoteKv) {
    await deps.checkoutQuoteKv.del(quoteKey).catch(() => undefined);
  }
  const tipApplied = order.tipPaisa ?? prepared.orderInput.tipPaisa ?? 0;
  const discountApplied = order.discountPaisa ?? prepared.orderInput.discountPaisa ?? 0;
  const subtotalPaisa = order.subtotalPaisa ?? Math.max(
    0,
    order.totalPaisa - (order.appliedDeliveryFeePaisa ?? 0) - tipApplied + discountApplied,
  );
  const appliedDeliveryFeePaisa = order.appliedDeliveryFeePaisa ??
    Math.max(0, order.totalPaisa - subtotalPaisa - tipApplied + discountApplied);
  // Only clear the ordered snapshot. A concurrent add may also reuse its hold.
  const release = await prepareCartHoldRelease(userId, prepared.cart.storeId, prepared.cart.items, deps);
  if (await store.clearCartIfUnchanged(userId, prepared.cart)) await releaseCartHold(release);
  const cleared = await cartAfterCommit(userId, order.id);
  return {
    order: {
      id: order.id,
      status: order.status,
      totalPaisa: order.totalPaisa,
      deliveryFeePaisa: order.deliveryFeePaisa ?? 0,
      surgeMultiplier: order.surgeMultiplier ?? 1,
      surgeFeePaisa: order.surgeFeePaisa ?? 0,
      deliveryNote: order.deliveryNote ?? prepared.orderInput.deliveryNote ?? null,
      deliveryNoteCode: order.deliveryNoteCode ?? prepared.orderInput.deliveryNoteCode ?? null,
    },
    cart: cleared,
    pricing: {
      citySlug: prepared.orderInput.citySlug ?? null,
      deliveryFeePaisa: prepared.configDeliveryFeePaisa,
      freeDeliveryAbovePaisa: prepared.freeDeliveryAbovePaisa,
      subtotalPaisa,
      appliedDeliveryFeePaisa,
      freeDeliveryApplied:
        (prepared.configDeliveryFeePaisa > 0 && appliedDeliveryFeePaisa === 0) ||
        prepared.freeDeliveryFromPromo,
      tipPaisa: tipApplied,
      promoCode: order.promoCode ?? prepared.orderInput.promoCode ?? null,
      discountPaisa: discountApplied,
      pinApplied: prepared.pinApplied,
      lat: prepared.orderInput.deliveryLat ?? null,
      lng: prepared.orderInput.deliveryLng ?? null,
      ...(prepared.stockTrimmed > 0 || prepared.stockRemoved > 0
        ? { stockTrimmed: prepared.stockTrimmed, stockRemoved: prepared.stockRemoved }
        : {}),
    },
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
  const cart = await replaceCart(userId, candidate.storeId, candidate.items, deps);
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
  const cart = await replaceCart(userId, lines.storeId, lines.items, deps);
  return { cart, sourceOrderId: lines.orderId };
}
