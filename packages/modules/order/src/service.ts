import { createHash, randomUUID } from 'node:crypto';
import * as repo from './repository.js';
import { canTransition } from './state-machine.js';
import { canAccessOrder, canRequestTransition } from './access.js';
import { badRequest, conflict, forbidden, notFound } from '@faltu/utils/error';
import { haversineKm } from '@faltu/utils/geo';
import type { AuthPayload } from '@faltu/utils/auth';
import type { Order, CreateOrderInput } from './types.js';
import { rankCandidates } from './acceptance.js';
import type { PairStatsKv, SubstitutionCandidate } from './acceptance.js';
import {
  applyStoreRating,
  deleteRating,
  isRateableStatus,
  readRating,
  readStoreRating,
  reverseStoreRating,
  saveRating,
  type OrderRating,
  type RatingKv,
  type StoreRatingSummary,
} from './rating.js';
import {
  MAX_CANCEL_REASON_LEN,
  MAX_DELIVERY_NOTE_LEN,
  MAX_RETURN_REASON_LEN,
  formatCancelReason,
  formatReturnReason,
  normalizeCancelMeta,
  normalizeDeliveryNote,
  normalizeReturnMeta,
  clearDeliveryNote,
  formatDeliveryNote,
  isNoteEditableStatus,
  normalizeDeliveryNoteMeta,
  readCancelMeta,
  readDeliveryNoteMeta,
  readReturnMeta,
  readMacPending,
  saveMacPending,
  clearMacPending,
  isMerchantRejectCode,
  merchantRejectLabel,
  clearTipExtra,
  readTipExtra,
  saveCancelMeta,
  saveDeliveryNoteMeta,
  saveReturnMeta,
  saveTipExtra,
  type CancelReasonCode,
  type CancelReasonMeta,
  type DeliveryNoteCode,
  type DeliveryNoteMeta,
  type MerchantRejectCode,
  type NoteKv,
  type ReturnReasonCode,
  type ReturnReasonMeta,
} from './note.js';

export type { OrderRating, RatingKv, StoreRatingSummary } from './rating.js';
export type {
  NoteKv,
  CancelReasonCode,
  CancelReasonMeta,
  ReturnReasonCode,
  ReturnReasonMeta,
} from './note.js';
export {
  MAX_DELIVERY_NOTE_LEN,
  MAX_CANCEL_REASON_LEN,
  MAX_RETURN_REASON_LEN,
  CANCEL_REASON_CODES,
  RETURN_REASON_CODES,
  MERCHANT_REJECT_CODES,
  DELIVERY_NOTE_CODES,
  NOTE_EDITABLE_STATUSES,
  normalizeDeliveryNote,
  normalizeDeliveryNoteMeta,
  normalizeCancelReason,
  normalizeCancelMeta,
  normalizeReturnMeta,
  formatCancelReason,
  formatReturnReason,
  formatDeliveryNote,
  cancelReasonLabel,
  returnReasonLabel,
  merchantRejectLabel,
  deliveryNoteLabel,
  isCancelReasonCode,
  isReturnReasonCode,
  isMerchantRejectCode,
  isDeliveryNoteCode,
  isNoteEditableStatus,
  clearDeliveryNote,
  readMacPending,
} from './note.js';

/** Buyer cancel stops waiting on the merchant once the kitchen has started. */
export const MAC_PENDING_STATUSES = ['STORE_ACCEPTED', 'PICKING', 'PACKING', 'PACKED'] as const;

/** Terminal states where a delivery note is history, not a live instruction. */
const TERMINAL_NOTE_STATUSES = new Set([
  'DELIVERED',
  'SETTLED',
  'COMPLETED',
  'CANCELLED',
  'REFUNDED',
  'FAILED_DELIVERY',
  'RETURNED',
  'REJECTED',
]);

/** Faltu's own acceptance SLA (ORDER_STATE_MACHINE.md) — not a Zomato number. */
export const ACCEPT_TIMEOUT_MS = 90_000;
/** Orders scanned per sweep tick — keeps one tick bounded during a backlog. */
const ACCEPT_SWEEP_BATCH = 50;
/** Sees no cancel reason text — the machine already records the note. */
const SYSTEM_ACCEPT_TIMEOUT_ACTOR = 'system:accept-timeout';
/**
 * Mode Q (Blinkit shape): a dark store has no human accept step, so payment
 * accepts on the store's behalf. Menu stores keep the human accept + SLA sweep.
 */
const SYSTEM_AUTO_ACCEPT_ACTOR = 'system:auto-accept';

/** Injected at composition root (monolith) — keeps order free of inventory package dep. */
export type StockLines = (
  storeId: string,
  lines: { productId: string; quantity: number }[],
  /** SOFT-hold owner for promote targeting (buyer userId); unused on release/consume. */
  holderKey?: string,
  /** Durable operation key for idempotent replay (Phase 2). */
  operationKey?: string,
) => Promise<boolean>;

/** @deprecated use StockLines */
export type ReserveLines = StockLines;

export interface OrderServiceDeps {
  /** Composition injects stock work into Order's own transaction. */
  swapOrderStockInTransaction?: repo.SubstitutionStockSwap;
  reserveLines?: StockLines;
  /** Keyed checkout reservation: ownership and both stock paths share a transaction. */
  reserveCheckoutLines?: (storeId: string, lines: { productId: string; quantity: number }[], claim: { buyerId: string; key: string; payloadHash: string; claimId: string }) => Promise<boolean>;
  releaseLines?: StockLines;
  consumeLines?: StockLines;
  /**
   * Stage 6 lite: post-delivery return complete → put sellable stock back
   * (CONSUMED path already closed HARD; restock increments AVAILABLE).
   */
  restockLines?: StockLines;
  /**
   * ETERNAL_SPLIT fulfilment fork: true when the store is a restaurant
   * (`Store.cuisine` set). A menu store has no floor — the order skips the
   * picklist and no `pickerId` is claimed on prep. Missing → stocked store.
   * Injected at the composition root (order must not import Prisma Store).
   */
  isMenuStore?: (storeId: string) => Promise<boolean>;
  /**
   * Merchant reject → IOOS: hide these menu items from the catalog. Injected at
   * the composition root (order must not import the catalog package). Missing =
   * reject still cancels the order, the items just stay listed.
   */
  markProductsUnlisted?: (storeId: string, productIds: string[]) => Promise<void>;
  /** Clock seam for the acceptance sweep. Missing = Date.now. */
  now?: () => Date;
  /** Fired after a successful status transition (stock hooks already applied). */
  onStatusChange?: (order: Order, fromStatus: string) => void | Promise<void>;
  /**
   * Fired when the state machine rejects a transition (illegal edge). The app
   * counts it; only status names travel — no order or customer ids.
   */
  onInvalidTransition?: (fromStatus: string, toStatus: string) => void | Promise<void>;
  /**
   * FRAUD_DETECTION.md: Tier-1 fraud scoring runs after the durable order row
   * exists (best-effort — must never break order creation).
   */
  recordFraudScore?: (input: {
    orderId: string;
    buyerId: string;
    totalPaisa: number;
    deviceId?: string;
    deliveryAddress?: string;
  }) => Promise<void>;
  /**
   * Fired after a successful substitution (best-effort — must not fail the swap).
   * Receives the updated order + swap details.
   */
  onSubstituted?: (
    order: Order,
    swap: {
      fromProductId: string;
      toProductId: string;
      quantity: number;
      deltaPaisa: number;
    },
  ) => void | Promise<void>;
  /**
   * Stage 4 lite: after add-items increases total, sync payment ledger amount.
   * Returns new payment amount when updated.
   */
  onOrderTotalIncreased?: (
    orderId: string,
    totalPaisa: number,
  ) => Promise<{ amountPaisa: number; status: string } | null>;
  /** Stage 5 lite — add-items feature gate (missing provider must fail closed). */
  isFeatureEnabled?: (key: string) => Promise<boolean>;
  /**
   * Stage 13 lite: city/store SLA minutes for ETA estimate on timeline.
   * Missing → default 10.
   */
  getSlaMinutes?: (storeId: string) => Promise<number | null>;
  /**
   * Stage 9 lite: after post-delivery RETURN_REQUESTED → RETURNED, refund payment ledger.
   * Best-effort — must not roll back order/stock if refund fails.
   */
  onReturnCompleted?: (
    orderId: string,
    actorId: string,
    /** Partial-line return: refund only this amount; omitted = full refund. */
    refundAmountPaisa?: number,
  ) => Promise<{
    paymentId: string;
    paymentStatus: string;
    amountPaisa: number;
  } | null>;
  /**
   * Stage 10 lite: after CANCELLED (pre-ship), refund CONFIRMED payment ledger.
   * Best-effort — order/stock already committed. May advance order to REFUNDED.
   */
  onOrderCancelled?: (
    orderId: string,
    actorId: string,
    authorization?: { actorRole: string; caseId?: string },
  ) => Promise<{
    paymentId: string;
    paymentStatus: string;
    amountPaisa: number;
  } | null>;
  /** Stage 17 lite: Redis (or memory) for order ratings (+ Stage 18 store agg). */
  ratingKv?: RatingKv;
  /**
   * Stage 20 lite: delivery notes KV. Falls back to `ratingKv` when omitted
   * (same Redis adapter at composition root).
   */
  noteKv?: NoteKv;
  /** V2: cohort acceptance stats for substitution suggestion ranking. */
  pairStatsKv?: PairStatsKv;
  /** V2: optional LLM rerank seam (AI Gateway). Applied after deterministic rank. */
  rerankCandidates?: (
    ranked: (SubstitutionCandidate & { acceptanceRate: number; score: number })[],
    orig: { pricePaisa: number; name?: string | null },
  ) => Promise<(SubstitutionCandidate & { acceptanceRate: number; score: number })[]>;
  /** B.5: optional LLM seam for the CX chat reply (rules reply when absent). */
  cxLlm?: (query: string, context: string) => Promise<string>;
  /** D.1: optional LLM-vision seam for return photo forensics (unverifiable when absent). */
  returnVision?: (prompt: string, imageUrl: string) => Promise<string>;
  /**
   * Live rider GPS fix for the order timeline. Called only when status is
   * ASSIGNED | PICKED_UP | IN_TRANSIT. Missing seam / no assignment / no ping → null.
   * Injected at the composition root (order must not import dispatch).
   */
  getRiderFix?: (orderId: string) => Promise<{ lat: number; lng: number; updatedAt: string } | null>;
  /**
   * Live customer ETA seam (composition root): travel minutes from the rider's
   * fix to the drop-off, plus how it was computed. Missing → the SLA estimate
   * with basis 'sla' (the order module must not import a sibling module).
   */
  etaProvider?: (
    from: { lat: number; lng: number },
    to: { lat: number; lng: number },
  ) => Promise<{ minutes: number; mode: 'road' | 'straight-line' }>;
}

/** Shared refund meta on cancel / return complete. */
export interface OrderRefundMeta {
  paymentId: string;
  /** Canonical persisted payment-row status. */
  paymentStatus: string;
  amountPaisa: number;
  /** Persisted Refund ledger status when one was written (PENDING/FAILED/PROCESSED). */
  ledgerStatus?: 'PENDING' | 'FAILED' | 'PROCESSED' | null;
}

export type CreateOrderDeps = OrderServiceDeps;

/** Stage 3 lite: free delivery when subtotal ≥ threshold (threshold 0 disables free). */
export function applyDeliveryFee(
  subtotalPaisa: number,
  feeBasePaisa: number,
  freeDeliveryAbovePaisa: number,
): { subtotalPaisa: number; appliedDeliveryFeePaisa: number; totalPaisa: number } {
  const feeBase = Math.max(0, feeBasePaisa);
  const freeAbove = Math.max(0, freeDeliveryAbovePaisa);
  const appliedDeliveryFeePaisa =
    feeBase > 0 && freeAbove > 0 && subtotalPaisa >= freeAbove ? 0 : feeBase;
  return {
    subtotalPaisa,
    appliedDeliveryFeePaisa,
    totalPaisa: subtotalPaisa + appliedDeliveryFeePaisa,
  };
}

/** Stage 14: max tip ₹500. */
export const MAX_TIP_PAISA = 50_000;

export type CreatedOrder = Order & {
  subtotalPaisa: number;
  appliedDeliveryFeePaisa: number;
  tipPaisa: number;
  discountPaisa: number;
  promoCode: string | null;
  /** Stage 20/38: delivery instruction display when set. */
  deliveryNote: string | null;
  /** Stage 38: structured note code when set. */
  deliveryNoteCode: DeliveryNoteCode | null;
};

export function normalizeTipPaisa(raw: number | undefined): number {
  if (raw === undefined || raw === null) return 0;
  if (!Number.isFinite(raw) || !Number.isInteger(raw) || raw < 0) {
    throw badRequest('tipPaisa must be a non-negative integer');
  }
  if (raw > MAX_TIP_PAISA) {
    throw badRequest(`tipPaisa must be ≤ ${MAX_TIP_PAISA}`, { maxTipPaisa: MAX_TIP_PAISA });
  }
  return raw;
}

export function noteStore(deps: OrderServiceDeps): NoteKv | RatingKv | undefined {
  return deps.noteKv ?? deps.ratingKv;
}

/** Where an ETA number came from — the customer sees this, never a mystery number. */
export type EtaBasis = 'rider-position' | 'sla';
/** How the travel time was computed. null when no travel computation happened. */
export type EtaMode = 'road' | 'straight-line';

/** Live customer ETA for one order. */
export interface OrderEta {
  orderId: string;
  status: string;
  /** Arrival window in minutes. */
  etaMin: number;
  etaMax: number;
  /** 'rider-position' = computed from the rider's live fix; 'sla' = status estimate. */
  basis: EtaBasis;
  /** null when the number came from the SLA (no travel time was computed). */
  mode: EtaMode | null;
  /** Straight-line rider→dropoff distance (km), null when unknown. */
  distanceKm: number | null;
  /** When the rider's position was captured, null when there was no fix. */
  lastFixAt: string | null;
  /** The rider's last fix, when we have one. */
  riderFix: { lat: number; lng: number; updatedAt: string } | null;
}

/** A fix older than this is not a position — the ETA falls back to the SLA. */
export const MAX_ETA_FIX_AGE_MIN = 10;

/**
 * The customer's live ETA.
 *
 * Preferred basis is the rider's live position: travel time from the rider's
 * last fix to the order's drop-off. When either side is missing — or the fix
 * is stale — the SLA estimate stands, and `basis` says so. Never a fabricated
 * number and never a silent fallback.
 */
export async function getOrderEta(
  orderId: string,
  user: AuthPayload,
  deps: OrderServiceDeps = {},
): Promise<OrderEta> {
  const order = await repo.findOrderById(orderId);
  if (!order) throw notFound('Order');
  if (!canAccessOrder(user, order)) throw forbidden('Not allowed');
  const fix = await riderFixFor(order, deps);
  return computeOrderEta(order, fix, deps);
}

/** The rider's live fix, only while the order is on the move. */
async function riderFixFor(
  order: { id: string; status: string },
  deps: OrderServiceDeps,
): Promise<{ lat: number; lng: number; updatedAt: string } | null> {
  const TRACKING_STATUSES = ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'];
  if (!TRACKING_STATUSES.includes(order.status) || !deps.getRiderFix) return null;
  return deps.getRiderFix(order.id).catch(() => null);
}

/**
 * The ETA number itself, given the order and (optionally) the rider's fix.
 * Shared by the timeline and GET /orders/:id/eta so both say the same thing.
 */
async function computeOrderEta(
  order: Order,
  fix: { lat: number; lng: number; updatedAt: string } | null,
  deps: OrderServiceDeps,
): Promise<OrderEta> {
  const sla = (await deps.getSlaMinutes?.(order.storeId).catch(() => null)) ?? DEFAULT_SLA_MINUTES;
  const point = estimateEtaMinutes(order.status, sla);
  const window = estimateEtaWindowMinutes(order.status, sla) ?? {
    etaMin: point ?? 0,
    etaMax: point ?? 0,
  };
  const dropoff =
    order.deliveryLat != null && order.deliveryLng != null
      ? { lat: order.deliveryLat, lng: order.deliveryLng }
      : null;
  const fixAgeMin = fix ? (Date.now() - Date.parse(fix.updatedAt)) / 60_000 : null;
  const fixFresh = fix != null && fixAgeMin != null && fixAgeMin <= MAX_ETA_FIX_AGE_MIN;
  const slaAnswer: OrderEta = {
    orderId: order.id,
    status: order.status,
    etaMin: window.etaMin,
    etaMax: window.etaMax,
    basis: 'sla',
    mode: null,
    distanceKm: null,
    lastFixAt: fix?.updatedAt ?? null,
    riderFix: fix ?? null,
  };
  if (!fix || !dropoff || !fixFresh || !deps.etaProvider) return slaAnswer;
  try {
    const { minutes, mode } = await deps.etaProvider(fix, dropoff);
    const etaMin = Math.max(1, Math.round(minutes));
    return {
      orderId: order.id,
      status: order.status,
      etaMin,
      etaMax: etaMin + 1,
      basis: 'rider-position',
      mode,
      distanceKm: roundKm(haversineKm(fix, dropoff)),
      lastFixAt: fix.updatedAt,
      riderFix: fix,
    };
  } catch {
    // Travel time unavailable → the SLA estimate, and the basis says so.
    return slaAnswer;
  }
}

/** Two decimals is enough for a customer-facing distance. */
function roundKm(km: number): number {
  return Math.round(km * 100) / 100;
}

/**
 * Drop-off coordinates for the order. Both or neither — a half-specified
 * destination is a bug, not a partial answer. Range-checked here as well as
 * at the route: the service is exported and called from other packages.
 */
export function normalizeDropoff(
  lat: number | undefined,
  lng: number | undefined,
): { lat: number; lng: number } | null {
  if (lat === undefined || lat === null) {
    if (lng !== undefined && lng !== null) {
      throw badRequest('deliveryLng requires deliveryLat');
    }
    return null;
  }
  if (lng === undefined || lng === null) {
    throw badRequest('deliveryLat requires deliveryLng');
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    throw badRequest('deliveryLat and deliveryLng must be finite numbers');
  }
  if (lat < -90 || lat > 90) throw badRequest('deliveryLat must be −90…90');
  if (lng < -180 || lng > 180) throw badRequest('deliveryLng must be −180…180');
  return { lat, lng };
}

export async function setStoreIntake(storeId: string, mode: string, resumeAt?: string | null): Promise<boolean> {
  const normalized = String(mode).toUpperCase();
  if (!['OPEN', 'BUSY', 'PAUSED', 'CLOSED', 'SCHEDULED'].includes(normalized)) {
    throw badRequest('intake mode must be OPEN, BUSY, PAUSED, CLOSED, or SCHEDULED');
  }
  return repo.setStoreIntake(storeId, normalized, resumeAt);
}

export interface OrderPricingQuote {
  items: { productId: string; quantity: number; customizations: { name: string; value: string; pricePaisa: number }[]; unitPricePaisa: number }[];
  subtotalPaisa: number;
  appliedDeliveryFeePaisa: number;
  tipPaisa: number;
  discountPaisa: number;
  totalPaisa: number;
  pricingFingerprint: string;
  resumeScheduledStore: boolean;
  menuStore: boolean;
}

/**
 * Read-only pricing preview. It resolves the same catalog/add-on prices and
 * integer-paisa arithmetic used by order creation, but never reserves stock
 * or writes an order. A later createOrder call can require this fingerprint.
 */
export async function quoteOrderPricing(input: CreateOrderInput): Promise<OrderPricingQuote> {
  const tipPaisa = normalizeTipPaisa(input.tipPaisa);
  const items = await Promise.all(
    input.items.map(async (item) => {
      const price = await repo.lookupProductPrice(item.productId, input.storeId);
      if (price === null) throw badRequest(`Product not found in store: ${item.productId}`);
      // Client add-on prices are never trusted. Resolve active add-ons from DB.
      const addonPrices = item.customizations?.length
        ? await repo.lookupAddonPrices(input.storeId, item.productId)
        : new Map<string, number>();
      const customizations = (item.customizations ?? []).map((c) => {
        const pricePaisa = addonPrices.get(c.name);
        // Unknown/inactive add-ons are not free kitchen requests. Use the
        // separate cookingInstructions field for unpriced free text.
        if (pricePaisa === undefined) {
          throw badRequest('Unknown or unavailable add-on', {
            code: 'ADDON_NOT_AVAILABLE',
            productId: item.productId,
            name: c.name,
          });
        }
        return { name: c.name, value: c.value, pricePaisa };
      });
      const addonPaisa = customizations.reduce((sum, c) => sum + Math.round(c.pricePaisa), 0);
      return { ...item, customizations, unitPricePaisa: price + addonPaisa };
    }),
  );

  const storeIntake = await repo.getStoreIntake(input.storeId);
  if (!storeIntake) throw badRequest(`Store not found: ${input.storeId}`);
  const intakeMode = storeIntake.intakeMode ?? 'OPEN';
  let resumeScheduledStore = false;
  if (intakeMode === 'SCHEDULED') {
    const resumeAt = storeIntake.intakeResumeAt ? Date.parse(String(storeIntake.intakeResumeAt)) : NaN;
    if (Number.isFinite(resumeAt) && resumeAt <= Date.now()) {
      resumeScheduledStore = true;
    } else {
      throw conflict(
        `Store is scheduled to reopen at ${storeIntake.intakeResumeAt ?? 'unknown'}`,
        { code: 'STORE_NOT_ACCEPTING', storeId: input.storeId, intakeMode },
      );
    }
  } else if (!storeIntake.isOpen || intakeMode !== 'OPEN') {
    throw conflict(
      intakeMode === 'OPEN'
        ? 'Store is closed'
        : `Store is ${intakeMode.toLowerCase()} — new orders paused`,
      { code: 'STORE_NOT_ACCEPTING', storeId: input.storeId, intakeMode },
    );
  }

  const subtotalPaisa = items.reduce((sum, item) => sum + item.unitPricePaisa * item.quantity, 0);
  const minPromo = input.promoMinSubtotalPaisa ?? 0;
  if (minPromo > 0 && subtotalPaisa < minPromo) {
    throw conflict(
      `Promo requires minimum subtotal ${minPromo} paisa (got ${subtotalPaisa})`,
      { code: 'PROMO_MIN_SUBTOTAL', minSubtotalPaisa: minPromo, subtotalPaisa, promoCode: input.promoCode ?? null },
    );
  }
  const priced = applyDeliveryFee(
    subtotalPaisa,
    input.deliveryFeePaisa ?? 0,
    input.freeDeliveryAbovePaisa ?? 0,
  );
  const rawDiscount = input.discountPaisa ?? 0;
  if (rawDiscount !== 0 && (!Number.isFinite(rawDiscount) || !Number.isInteger(rawDiscount) || rawDiscount < 0)) {
    throw badRequest('discountPaisa must be a non-negative integer');
  }
  const rawPercent = input.discountPercent ?? 0;
  if (rawPercent !== 0 && (!Number.isFinite(rawPercent) || !Number.isInteger(rawPercent) || rawPercent < 0 || rawPercent > 100)) {
    throw badRequest('discountPercent must be integer 0–100');
  }
  const percentDiscount = rawPercent > 0 ? Math.floor((subtotalPaisa * rawPercent) / 100) : 0;
  const discountPaisa = Math.min(Math.max(0, rawDiscount > 0 ? rawDiscount : percentDiscount), subtotalPaisa);
  const totalPaisa = Math.max(0, priced.totalPaisa - discountPaisa) + tipPaisa;
  const fingerprintPayload = {
    storeId: input.storeId,
    items: items.map((item) => ({
      productId: item.productId,
      quantity: item.quantity,
      unitPricePaisa: item.unitPricePaisa,
      customizations: item.customizations,
    })),
    subtotalPaisa,
    deliveryFeePaisa: input.deliveryFeePaisa ?? 0,
    freeDeliveryAbovePaisa: input.freeDeliveryAbovePaisa ?? 0,
    appliedDeliveryFeePaisa: priced.appliedDeliveryFeePaisa,
    surgeMultiplier: input.surgeMultiplier ?? 1,
    surgeFeePaisa: input.surgeFeePaisa ?? 0,
    discountPaisa,
    discountPercent: rawPercent,
    promoMinSubtotalPaisa: minPromo,
    promoCode: input.promoCode?.trim().toUpperCase() ?? null,
    tipPaisa,
    totalPaisa,
  };
  const pricingFingerprint = createHash('sha256').update(JSON.stringify(fingerprintPayload)).digest('hex');
  return {
    items,
    subtotalPaisa,
    appliedDeliveryFeePaisa: priced.appliedDeliveryFeePaisa,
    tipPaisa,
    discountPaisa,
    totalPaisa,
    pricingFingerprint,
    resumeScheduledStore,
    menuStore: Boolean(storeIntake.cuisine),
  };
}

export async function createOrder(
  input: CreateOrderInput,
  deps: CreateOrderDeps = {},
  expectedPricingFingerprint?: string,
  creationIdempotency?: { key: string; payloadHash: string; claimId: string },
): Promise<CreatedOrder> {
  const pricing = await quoteOrderPricing(input);
  if (expectedPricingFingerprint && pricing.pricingFingerprint !== expectedPricingFingerprint) {
    throw conflict('Checkout pricing changed after the quote was issued', {
      code: 'CHECKOUT_QUOTE_CHANGED',
      expectedFingerprint: expectedPricingFingerprint,
      currentFingerprint: pricing.pricingFingerprint,
      subtotalPaisa: pricing.subtotalPaisa,
      appliedDeliveryFeePaisa: pricing.appliedDeliveryFeePaisa,
      discountPaisa: pricing.discountPaisa,
      tipPaisa: pricing.tipPaisa,
      totalPaisa: pricing.totalPaisa,
    });
  }
  if (pricing.resumeScheduledStore) {
    await repo.setStoreIntake(input.storeId, 'OPEN');
  }
  let noteMeta: DeliveryNoteMeta | null;
  try {
    noteMeta = normalizeDeliveryNoteMeta({
      note: input.deliveryNote,
      code: input.deliveryNoteCode,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'invalid delivery note';
    if (msg.includes('code')) throw badRequest(msg);
    throw badRequest(`deliveryNote must be ≤ ${MAX_DELIVERY_NOTE_LEN} characters`, {
      maxLength: MAX_DELIVERY_NOTE_LEN,
    });
  }
  const deliveryNote = formatDeliveryNote(noteMeta);
  const deliveryNoteCode = noteMeta?.code ?? null;
  const dropoff = normalizeDropoff(input.deliveryLat, input.deliveryLng);
  const lines = input.items.map((i) => ({ productId: i.productId, quantity: i.quantity }));
  let reserved = false;
  // A retry must never decrement stock twice after an ambiguous timeout.
  // The same buyer/key is already bound to the same canonical payload hash.
  const reservationOperationKey = creationIdempotency
    ? `order:create:reserve:${createHash('sha256').update(JSON.stringify({
        buyerId: input.buyerId,
        key: creationIdempotency.key,
      })).digest('hex')}`
    : undefined;
  if (creationIdempotency && deps.reserveCheckoutLines) {
    const ok = await deps.reserveCheckoutLines(input.storeId, lines, { buyerId: input.buyerId, ...creationIdempotency });
    if (!ok) throw conflict('Insufficient stock', { code: 'INSUFFICIENT_STOCK', storeId: input.storeId });
    reserved = true;
  } else if (deps.reserveLines) {
    const ok = reservationOperationKey
      ? await deps.reserveLines(input.storeId, lines, input.buyerId, reservationOperationKey)
      : await deps.reserveLines(input.storeId, lines, input.buyerId);
    if (!ok) throw conflict('Insufficient stock', { code: 'INSUFFICIENT_STOCK', storeId: input.storeId });
    reserved = true;
  }

  let orderPersisted = false;
  try {
    const { subtotalPaisa, appliedDeliveryFeePaisa, tipPaisa, discountPaisa, totalPaisa, items } = pricing;
    const order = await repo.createOrder(
      {
        ...input,
        deliveryLat: dropoff?.lat,
        deliveryLng: dropoff?.lng,
      },
      items,
      totalPaisa,
      appliedDeliveryFeePaisa,
      creationIdempotency,
      pricing.menuStore,
    );
    orderPersisted = true;
    if (deps.recordFraudScore) {
      try {
        await deps.recordFraudScore({
          orderId: order.id,
          buyerId: input.buyerId,
          totalPaisa,
          deviceId: input.deviceId,
          deliveryAddress: input.deliveryAddress,
        });
      } catch {
        /* fraud audit must never break order creation */
      }
    }
    // Stage 20/38: best-effort note after durable order row exists
    if (noteMeta) {
      try {
        await saveDeliveryNoteMeta(order.id, noteMeta, noteStore(deps));
      } catch {
        /* order still created */
      }
    }
    // COD: no PSP capture happens later — confirm at creation, otherwise the
    // order is stuck at CREATED and the store can never accept it
    // (state machine allows STORE_ACCEPTED only from PAYMENT_CONFIRMED).
    const confirmed =
      input.paymentMethod === 'COD'
        ? (await advanceToPaymentConfirmed(order.id, input.buyerId, deps)) ?? order
        : order;
    return {
      ...confirmed,
      subtotalPaisa,
      appliedDeliveryFeePaisa,
      tipPaisa,
      discountPaisa,
      promoCode: input.promoCode?.trim() ? input.promoCode.trim().toUpperCase() : null,
      deliveryNote,
      deliveryNoteCode,
    };
  } catch (err) {
    // A failed COD transition after a committed INSERT must not unreserve
    // inventory from an existing order. For durable keyed attempts, an unknown
    // commit outcome is recovered via the original key/journal, not a blind
    // stock release that could leave a paid or valid order unreserved.
    if (reserved && !orderPersisted && !creationIdempotency && deps.releaseLines) {
      try {
        await deps.releaseLines(input.storeId, lines);
      } catch {
        // best-effort; surface original create error
      }
    }
    throw err;
  }
}

export type OrderWithReturnWindow = Order & {
  /** Stage 6: live return window (DELIVERED only). */
  returnWindowMsRemaining?: number;
  returnExpiresAt?: string;
};

/** Attach live return window for DELIVERED orders (0 when expired). */
async function withReturnWindow<T extends Order>(
  order: T,
  now: Date = new Date(),
): Promise<T & { returnWindowMsRemaining?: number; returnExpiresAt?: string }> {
  if (order.status !== 'DELIVERED') return order;
  const deliveredAt = (await repo.findDeliveredAt(order.id)) ?? new Date(order.updatedAt);
  const elapsed = now.getTime() - deliveredAt.getTime();
  const windowMsRemaining = Math.max(0, RETURN_WINDOW_MS - elapsed);
  return {
    ...order,
    returnWindowMsRemaining: windowMsRemaining,
    returnExpiresAt: new Date(deliveredAt.getTime() + RETURN_WINDOW_MS).toISOString(),
  };
}

export async function getOrder(id: string): Promise<OrderWithReturnWindow | null> {
  const order = await repo.findOrderById(id);
  if (!order) return null;
  return withReturnWindow(order);
}

/** Max substitute price vs the original item (platform absorbs deltas up to this). */
export const SUBSTITUTE_PRICE_MULTIPLIER = 1.3;

export type SubstituteResult = Order & {
  /** New − old unit price × quantity (negative = buyer paid less). */
  substitutionDeltaPaisa: number;
};

/**
 * Stage V1 substitution: picker swaps an out-of-stock item during PICKING.
 * Order total stays as paid — platform absorbs the price delta.
 */
export async function substituteOrderItem(
  orderId: string,
  fromProductId: string,
  toProductId: string,
  actor: { storeId?: string; sub?: string },
  deps: OrderServiceDeps = {},
): Promise<SubstituteResult> {
  const order = await repo.findOrderById(orderId);
  if (!order) throw notFound('Order');
  // Audit M1: picker must belong to the order's store — otherwise any picker
  // can substitute items on any store's orders.
  if (!actor.storeId || actor.storeId !== order.storeId) {
    throw forbidden('Picker must belong to the order store');
  }
  if (order.status !== 'PICKING') {
    throw conflict('Substitution allowed only while PICKING', {
      code: 'NOT_PICKING',
      status: order.status,
    });
  }
  if (!actor.sub || order.pickerId !== actor.sub) {
    throw conflict('Order locked by another picker', {
      code: 'ORDER_LOCKED',
      pickerId: order.pickerId ?? null,
    });
  }
  // The picker submits a product ID, while an order may contain several
  // commercial lines for that product (for example, different customizations).
  // The repository substitution updates every matching source-product line, so
  // stock reserve/release and the reported delta must cover the same aggregate.
  const items = order.items.filter((item) => item.productId === fromProductId);
  const existingSubstitutionConflict = (snapshot: Order) => {
    const replacements = snapshot.items.filter(item => item.substituteOfProductId === fromProductId);
    if (!replacements.length) return null;
    const sameTarget = replacements.every(item => item.productId === toProductId);
    // OrderItem proves the commercial line, not historical stock ownership
    // or the original price delta. Never synthesize a successful replay.
    return conflict(sameTarget
      ? 'Replacement is already on the order. Refresh before continuing.'
      : 'A different replacement is already on the order. Refresh before continuing.', {
      code: 'ALREADY_SUBSTITUTED', refreshRequired: true, sameTarget,
    });
  };
  if (deps.swapOrderStockInTransaction) {
    const existing = existingSubstitutionConflict(order);
    if (existing) throw existing;
  }
  if (items.length === 0) throw notFound('Order item');
  if (items.some((item) => item.substituteOfProductId)) {
    throw conflict('Item already substituted', { code: 'ALREADY_SUBSTITUTED' });
  }
  if (fromProductId === toProductId) throw badRequest('Replacement product must differ from source');
  const sourceQuantity = items.reduce((total, item) => total + item.quantity, 0);
  const orig = await repo.lookupProductForSubstitute(fromProductId, order.storeId);
  const sub = await repo.lookupProductForSubstitute(toProductId, order.storeId);
  if (!orig || !sub) throw notFound('Product');
  if (orig.category !== sub.category) {
    throw conflict('Substitute must be in the same category', {
      code: 'CATEGORY_MISMATCH',
      fromCategory: orig.category,
      toCategory: sub.category,
    });
  }
  if (sub.pricePaisa > orig.pricePaisa * SUBSTITUTE_PRICE_MULTIPLIER) {
    throw conflict('Substitute too expensive', {
      code: 'SUBSTITUTE_TOO_EXPENSIVE',
      maxPaisa: Math.floor(orig.pricePaisa * SUBSTITUTE_PRICE_MULTIPLIER),
      actualPaisa: sub.pricePaisa,
    });
  }
  if (!deps.swapOrderStockInTransaction && deps.reserveLines) {
    const ok = await deps.reserveLines(
      order.storeId,
      [{ productId: toProductId, quantity: sourceQuantity }],
      order.buyerId,
      `${orderId}:SUBSTITUTE:${fromProductId}`,
    );
    if (!ok) {
      throw conflict('Substitute out of stock', { code: 'SUBSTITUTE_OUT_OF_STOCK' });
    }
  }
  try {
    await repo.applySubstitution(orderId, fromProductId, toProductId, sub.pricePaisa, {
      storeId: order.storeId, buyerId: order.buyerId, pickerId: actor.sub, items,
    }, deps.swapOrderStockInTransaction ? {
      swap: deps.swapOrderStockInTransaction, originalPricePaisa: orig.pricePaisa, category: orig.category,
    } : undefined);
  } catch (err) {
    // The atomic path has no separately committed stock leg to compensate.
    // Read only after an uncertain result. Even a matching commercial line
    // is not evidence of a safe historical stock effect or original delta.
    if (deps.swapOrderStockInTransaction) {
      const fresh = await repo.findOrderById(orderId).catch(() => null);
      if (fresh && fresh.storeId === order.storeId && fresh.buyerId === order.buyerId &&
          fresh.pickerId === actor.sub && fresh.status === 'PICKING') {
        const existing = existingSubstitutionConflict(fresh);
        if (existing) throw existing;
      }
      throw err;
    }
    // A failed acknowledgement is not proof that the order-item write rolled
    // back. Releasing the replacement here can undo a committed substitution,
    // and the durable reservation key cannot safely be reused after rollback.
    // Keep the reservation on unknown/uncommitted outcomes for same-intent retry.
    const fresh = await repo.findOrderById(orderId).catch(() => null);
    const replacements = fresh?.items.filter((item) => item.substituteOfProductId === fromProductId) ?? [];
    const committed = fresh !== null && fresh.storeId === order.storeId && fresh.buyerId === order.buyerId &&
      fresh.status === 'PICKING' && fresh.pickerId === actor.sub &&
      !fresh.items.some((item) => item.productId === fromProductId) &&
      replacements.length === items.length &&
      replacements.every((item) => item.productId === toProductId && item.unitPricePaisa === sub.pricePaisa) &&
      replacements.reduce((total, item) => total + item.quantity, 0) === sourceQuantity;
    if (!committed) throw err;
    // The persisted replacement agrees with this intent. Finish only the
    // original-stock release using its existing idempotent journal identity.
  }
  if (!deps.swapOrderStockInTransaction && deps.releaseLines) {
    const released = await deps.releaseLines(order.storeId, [{ productId: fromProductId, quantity: sourceQuantity }], undefined, `${orderId}:SUBSTITUTE:${fromProductId}:release`);
    if (!released) {
      throw conflict('Committed substitution still has the original product reserved', {
        code: 'STOCK_SUBSTITUTION_RELEASE_RECOVERY_FAILED',
        orderId, storeId: order.storeId, fromProductId, toProductId, quantity: sourceQuantity,
      });
    }
  }
  const deltaPaisa = items.reduce(
    (total, item) => total + (sub.pricePaisa - item.unitPricePaisa) * item.quantity,
    0,
  );
  if (!deps.swapOrderStockInTransaction) try {
    await repo.recordOrderEvent(
      orderId,
      order.status,
      order.buyerId,
      `Substituted ${fromProductId.slice(0, 8)} → ${toProductId.slice(0, 8)} (${deltaPaisa >= 0 ? '+' : ''}${deltaPaisa}p)`,
    );
  } catch {
    // timeline annotation is best-effort
  }
  const updated = await repo.findOrderById(orderId);
  if (!updated) throw notFound('Order');
  if (deps.onSubstituted) {
    try {
      await deps.onSubstituted(updated, {
        fromProductId,
        toProductId,
        quantity: sourceQuantity,
        deltaPaisa,
      });
    } catch {
      // notification must not fail the substitution
    }
  }
  try {
    await deps.pairStatsKv?.bump(fromProductId, toProductId, 'accepted');
  } catch {
    // acceptance learning is best-effort
  }
  return { ...updated, substitutionDeltaPaisa: deltaPaisa };
}

/**
 * V2: suggest ranked substitute candidates for a PICKING order item.
 * Same-category + price-capped candidates, ranked by price proximity ×
 * cohort acceptance rate; optional LLM rerank seam applied last.
 * Bumps `offered` stats so acceptance rates can learn.
 */
export async function suggestSubstituteCandidates(
  orderId: string,
  fromProductId: string,
  actor: { storeId?: string; sub?: string },
  deps: OrderServiceDeps = {},
): Promise<(SubstitutionCandidate & { acceptanceRate: number; score: number })[]> {
  const order = await repo.findOrderById(orderId);
  if (!order) throw notFound('Order');
  // Audit M1: same store guard as substitute — candidates leak store pricing.
  if (!actor.storeId || actor.storeId !== order.storeId) {
    throw forbidden('Picker must belong to the order store');
  }
  if (order.status !== 'PICKING') {
    throw conflict('Substitution allowed only while PICKING', {
      code: 'NOT_PICKING',
      status: order.status,
    });
  }
  if (!actor.sub || order.pickerId !== actor.sub) {
    throw conflict('Order locked by another picker', {
      code: 'ORDER_LOCKED',
      pickerId: order.pickerId ?? null,
    });
  }
  const item = order.items.find((i) => i.productId === fromProductId);
  if (!item) throw notFound('Order item');
  const orig = await repo.lookupProductForSubstitute(fromProductId, order.storeId);
  if (!orig) throw notFound('Product');
  const maxPaisa = Math.floor(orig.pricePaisa * SUBSTITUTE_PRICE_MULTIPLIER);
  const candidates = await repo.listSubstituteCandidates(
    order.storeId,
    orig.category,
    maxPaisa,
    fromProductId,
  );
  const stats = (await deps.pairStatsKv?.getPairStats(fromProductId)) ?? {};
  let ranked = rankCandidates(candidates, orig.pricePaisa, stats);
  if (deps.rerankCandidates) {
    try {
      ranked = await deps.rerankCandidates(ranked, { pricePaisa: orig.pricePaisa, name: orig.name });
    } catch {
      // LLM unavailable → deterministic rank stands
    }
  }
  try {
    for (const c of ranked) {
      await deps.pairStatsKv?.bump(fromProductId, c.productId, 'offered');
    }
  } catch {
    // learning best-effort
  }
  return ranked;
}

/** Stage 4 lite — minutes after PAYMENT_CONFIRMED to allow add-items. */
export const ADD_ITEMS_WINDOW_MS = 5 * 60 * 1000;

/** Stage 6 lite — hours after DELIVERED to request a return. */
export const RETURN_WINDOW_MS = 24 * 60 * 60 * 1000;

export type AddItemsResult = Order & {
  addItemsWindowMsRemaining: number;
  addItemsExpiresAt: string;
  /** Payment ledger amount after sync (null if no payment row). */
  paymentAmountPaisa: number | null;
  addedPaisa: number;
};

/**
 * Add items to a paid order within ADD_ITEMS_WINDOW_MS of PAYMENT_CONFIRMED.
 * Reserves stock; bumps payment.amountPaisa via onOrderTotalIncreased when wired.
 */
const ADD_ITEMS_IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/;
const ADD_ITEMS_MUTATION_LEASE_MS = 120_000;

function addItemsMutationResult(
  order: Order,
  mutation: repo.AddItemsMutationRecord,
): AddItemsResult {
  return {
    ...order,
    addItemsWindowMsRemaining: mutation.windowMsRemaining,
    addItemsExpiresAt: mutation.expiresAt.toISOString(),
    paymentAmountPaisa: mutation.paymentAmountPaisa,
    addedPaisa: mutation.addTotalPaisa,
  };
}

function addItemsMutationHash(
  orderId: string,
  buyerId: string,
  lines: {
    productId: string;
    quantity: number;
    customizations?: { name: string; value: string; pricePaisa?: number }[];
  }[],
): string {
  const canonicalLines = lines.map((line) => ({
    productId: line.productId,
    quantity: line.quantity,
    customizations: line.customizations ?? [],
  }));
  return createHash('sha256')
    .update(JSON.stringify({ operation: 'ADD_ITEMS', orderId, buyerId, lines: canonicalLines }))
    .digest('hex');
}

/**
 * Add items to a paid order with durable request-scoped idempotency.
 *
 * Stock reserve, payment amount sync and order-line append are separate writes.
 * The mutation row records progress; an order lease serializes different keys;
 * inventory keys are request-scoped; and the final order append + COMPLETED
 * marker commit atomically. Retry the same key after an ambiguous response.
 */
export async function addItemsToPaidOrder(
  orderId: string,
  lines: {
    productId: string;
    quantity: number;
    customizations?: { name: string; value: string; pricePaisa?: number }[];
  }[],
  actorId: string,
  idempotencyKey: string,
  deps: OrderServiceDeps = {},
  now: Date = new Date(),
): Promise<AddItemsResult> {
  if (!ADD_ITEMS_IDEMPOTENCY_KEY_RE.test(idempotencyKey)) {
    throw badRequest('Idempotency-Key must be 8–128 chars of [A-Za-z0-9._:-]', {
      code: 'INVALID_IDEMPOTENCY_KEY',
    });
  }

  // Feature gating controls admission of new durable mutations, not recovery.
  // An already-created same-key saga must still complete or compensate after
  // an operator disables the feature; otherwise a kill switch can strand stock.
  const assertNewMutationAllowed = async () => {
    if (!deps.isFeatureEnabled) {
      throw conflict('Feature gate unavailable: add_items_after_checkout', {
        code: 'FEATURE_FLAG_UNAVAILABLE',
        flag: 'add_items_after_checkout',
      });
    }
    if (!(await deps.isFeatureEnabled('add_items_after_checkout'))) {
      throw conflict('Feature disabled: add_items_after_checkout', {
        code: 'FEATURE_DISABLED',
        flag: 'add_items_after_checkout',
      });
    }
  };

  const requestOrder = await repo.findOrderById(orderId);
  if (!requestOrder || requestOrder.buyerId !== actorId) throw notFound('Order');

  const payloadHash = addItemsMutationHash(orderId, actorId, lines);
  const existing = await repo.findAddItemsMutation(orderId, actorId, idempotencyKey);
  if (existing && existing.payloadHash !== payloadHash) {
    throw conflict('Idempotency-Key reused with a different add-items payload', {
      code: 'IDEMPOTENCY_KEY_CONFLICT',
    });
  }
  if (existing?.state === 'COMPLETED') {
    const completedOrder = await repo.findOrderById(orderId);
    if (!completedOrder || completedOrder.buyerId !== actorId) throw notFound('Order');
    return addItemsMutationResult(completedOrder, existing);
  }
  if (existing?.state === 'FAILED') {
    throw conflict('This add-items request was rejected and compensated; use a new key for a new attempt', {
      code: existing.lastErrorCode ?? 'ADD_ITEMS_PREVIOUSLY_FAILED',
      terminal: true,
      retryWithSameIdempotencyKey: false,
    });
  }

  const pendingBeforeLease = await repo.findPendingAddItemsMutation(orderId);
  if (pendingBeforeLease && pendingBeforeLease.buyerId !== actorId) throw notFound('Order');
  if (pendingBeforeLease && pendingBeforeLease.key !== idempotencyKey) {
    throw conflict('A previous add-items request must be recovered with its original Idempotency-Key before starting another add', {
      code: 'ADD_ITEMS_RECOVERY_REQUIRED',
      retryWithSameIdempotencyKey: true,
      pendingMutationState: pendingBeforeLease.state,
    });
  }

  // A new key may start only while the flag is enabled. Existing in-flight
  // mutations are deliberately allowed through to their idempotent recovery.
  if (!existing) await assertNewMutationAllowed();

  const leaseToken = randomUUID();
  const acquired = await repo.acquireOrderMutationLease(
    orderId,
    leaseToken,
    now,
    ADD_ITEMS_MUTATION_LEASE_MS,
  );
  if (!acquired) {
    throw conflict('Another add-items request is being processed for this order; retry with the same key', {
      code: 'ADD_ITEMS_IN_PROGRESS',
      retryWithSameIdempotencyKey: true,
    });
  }

  try {
    let mutation = await repo.findAddItemsMutation(orderId, actorId, idempotencyKey);
    const pendingUnderLease = await repo.findPendingAddItemsMutation(orderId);
    if (pendingUnderLease && pendingUnderLease.buyerId !== actorId) throw notFound('Order');
    if (pendingUnderLease && pendingUnderLease.key !== idempotencyKey) {
      throw conflict('A previous add-items request must be recovered with its original Idempotency-Key before starting another add', {
        code: 'ADD_ITEMS_RECOVERY_REQUIRED',
        retryWithSameIdempotencyKey: true,
        pendingMutationState: pendingUnderLease.state,
      });
    }
    if (mutation && mutation.payloadHash !== payloadHash) {
      throw conflict('Idempotency-Key reused with a different add-items payload', {
        code: 'IDEMPOTENCY_KEY_CONFLICT',
      });
    }
    if (mutation && mutation.state === 'COMPLETED') {
      const completedOrder = await repo.findOrderById(orderId);
      if (!completedOrder || completedOrder.buyerId !== actorId) throw notFound('Order');
      return addItemsMutationResult(completedOrder, mutation);
    }
    if (mutation && mutation.state === 'FAILED') {
      throw conflict('This add-items request was rejected and compensated; use a new key for a new attempt', {
        code: mutation.lastErrorCode ?? 'ADD_ITEMS_PREVIOUSLY_FAILED',
        terminal: true,
        retryWithSameIdempotencyKey: false,
      });
    }

    if (!mutation) {
      // Re-read under the per-order lease. The pre-lease snapshot can be stale
      // if another add-items request or order transition completed meanwhile.
      const order = await repo.findOrderById(orderId);
      if (!order || order.buyerId !== actorId) throw notFound('Order');
      if (order.status !== 'PAYMENT_CONFIRMED' && order.status !== 'STORE_ACCEPTED') {
        throw conflict(`Can only add items when PAYMENT_CONFIRMED or STORE_ACCEPTED (got ${order.status})`, {
          code: 'ADD_ITEMS_INVALID_STATUS',
          status: order.status,
        });
      }

      const paidAt = await repo.findPaymentConfirmedAt(orderId);
      const anchor = paidAt ?? new Date(order.updatedAt);
      const elapsed = now.getTime() - anchor.getTime();
      if (elapsed > ADD_ITEMS_WINDOW_MS) {
        throw conflict('Add-items window expired (5 minutes after payment confirmed)', {
          code: 'ADD_ITEMS_WINDOW_EXPIRED',
          windowMs: ADD_ITEMS_WINDOW_MS,
        });
      }
      const priced = await Promise.all(
        lines.map(async (item) => {
          const price = await repo.lookupProductPrice(item.productId, order.storeId);
          if (price === null) throw badRequest(`Product not found in store: ${item.productId}`);
          // Match checkout: client-supplied add-on prices are never authoritative.
          const addonPrices = (item.customizations ?? []).length > 0
            ? await repo.lookupAddonPrices(order.storeId, item.productId)
            : new Map<string, number>();
          const customizations = (item.customizations ?? []).map((choice) => {
            const pricePaisa = addonPrices.get(choice.name);
            if (pricePaisa === undefined) {
              throw badRequest('Unknown or unavailable add-on', {
                code: 'ADDON_NOT_AVAILABLE',
                productId: item.productId,
                name: choice.name,
              });
            }
            return { name: choice.name, value: choice.value, pricePaisa };
          });
          const addonPaisa = customizations.reduce((sum, choice) => sum + choice.pricePaisa, 0);
          return { ...item, customizations, unitPricePaisa: price + addonPaisa };
        }),
      );
      const addTotalPaisa = priced.reduce((sum, item) => sum + item.unitPricePaisa * item.quantity, 0);
      // Reject unpersistable money before a mutation is created or stock held.
      // This also rejects non-safe arithmetic from multiple costly lines.
      repo.assertAddItemsMoneyWithinBounds(order.totalPaisa, addTotalPaisa);
      // Check again immediately before committing the durable intent. A kill
      // switch may change while this request waits for the lease or catalog.
      await assertNewMutationAllowed();
      mutation = await repo.createAddItemsMutation({
        orderId,
        leaseToken,
        buyerId: actorId,
        key: idempotencyKey,
        payloadHash,
        stockOperationKey: `${orderId}:ADD_ITEMS:${idempotencyKey}`,
        pricedLines: priced,
        baseTotalPaisa: order.totalPaisa,
        addTotalPaisa,
        windowMsRemaining: Math.max(0, ADD_ITEMS_WINDOW_MS - elapsed),
        expiresAt: new Date(anchor.getTime() + ADD_ITEMS_WINDOW_MS),
      });
    }

    // From this point onward a mutation must exist: it was either replayed or
    // created while holding the per-order lease. Keep a non-null local record
    // so TypeScript and the saga callbacks share the same invariant.
    if (!mutation) {
      throw conflict('Add-items mutation was not created; retry with the same key', {
        code: 'ADD_ITEMS_RECOVERY_REQUIRED',
        retryWithSameIdempotencyKey: true,
      });
    }
    let activeMutation: repo.AddItemsMutationRecord = mutation;

    const renewLease = async () => {
      const renewed = await repo.renewOrderMutationLease(
        orderId,
        leaseToken,
        new Date(),
        ADD_ITEMS_MUTATION_LEASE_MS,
      );
      if (!renewed) {
        throw conflict('Add-items worker lost its order mutation lease; retry with the same key', {
          code: 'ADD_ITEMS_LEASE_LOST',
          retryWithSameIdempotencyKey: true,
        });
      }
    };

    const priced = activeMutation.pricedLines as {
      productId: string;
      quantity: number;
      unitPricePaisa: number;
      customizations?: { name: string; value: string; pricePaisa?: number }[];
    }[];
    const stockLines = priced.map((item) => ({ productId: item.productId, quantity: item.quantity }));

    if (activeMutation.state === 'COMPENSATING') {
      await renewLease();
      if (!deps.releaseLines) {
        throw conflict('Stock compensation provider is unavailable; mutation remains recoverable', {
          code: 'ADD_ITEMS_COMPENSATION_UNAVAILABLE',
          retryWithSameIdempotencyKey: true,
        });
      }
      const rollbackOrder = await repo.findOrderById(orderId);
      if (!rollbackOrder || rollbackOrder.buyerId !== actorId) throw notFound('Order');
      const released = await deps.releaseLines(
        rollbackOrder.storeId,
        stockLines,
        undefined,
        `${activeMutation.stockOperationKey}:rollback`,
      );
      if (!released) {
        throw conflict('Reserved stock compensation has not completed; retry with the same key', {
          code: 'ADD_ITEMS_COMPENSATION_FAILED',
          retryWithSameIdempotencyKey: true,
        });
      }
      await repo.updateAddItemsMutationState(
        activeMutation.id,
        'FAILED',
        { lastErrorCode: activeMutation.lastErrorCode ?? 'AMOUNT_SYNC_REQUIRES_NEW_CHARGE' },
        { orderId, leaseToken, expectedState: 'COMPENSATING' },
      );
      throw conflict('Payment validation failed for this add-items request; reserved stock was safely released', {
        code: activeMutation.lastErrorCode ?? 'ADD_ITEMS_PAYMENT_REJECTED',
        terminal: true,
        retryWithSameIdempotencyKey: false,
      });
    }

    const currentOrder = await repo.findOrderById(orderId);
    if (!currentOrder || currentOrder.buyerId !== actorId) throw notFound('Order');
    const failBeforeStockEffect = async (code: string) => {
      if (activeMutation.state !== 'PREPARED') return;
      const failed = await repo.failPreparedAddItemsMutation(activeMutation.id, code, { orderId, leaseToken });
      if (!failed) {
        // Another worker may have advanced the saga after this worker's read.
        // Never overwrite that worker's durable progress.
        throw conflict('Add-items mutation advanced during validation; retry with the same key', {
          code: 'ADD_ITEMS_RECOVERY_REQUIRED',
          retryWithSameIdempotencyKey: true,
        });
      }
    };
    if (currentOrder.totalPaisa !== activeMutation.baseTotalPaisa) {
      await failBeforeStockEffect('ADD_ITEMS_BASE_TOTAL_CHANGED');
      throw conflict('Order total changed while add-items was pending; manual recovery is required', {
        code: 'ADD_ITEMS_BASE_TOTAL_CHANGED',
        expectedTotalPaisa: activeMutation.baseTotalPaisa,
        actualTotalPaisa: currentOrder.totalPaisa,
        terminal: true,
        retryWithSameIdempotencyKey: false,
      });
    }
    if (currentOrder.status !== 'PAYMENT_CONFIRMED' && currentOrder.status !== 'STORE_ACCEPTED') {
      await failBeforeStockEffect('ADD_ITEMS_INVALID_STATUS');
      throw conflict('Order left the add-items window while mutation was pending', {
        code: 'ADD_ITEMS_INVALID_STATUS',
        status: currentOrder.status,
        terminal: true,
        retryWithSameIdempotencyKey: false,
      });
    }

    if (activeMutation.state === 'PREPARED') {
      await renewLease();
      if (!deps.reserveLines) {
        throw conflict('Inventory reservation provider is unavailable', {
          code: 'ADD_ITEMS_STOCK_PROVIDER_UNAVAILABLE',
          retryWithSameIdempotencyKey: true,
        });
      }
      const reserved = await deps.reserveLines(
        currentOrder.storeId,
        stockLines,
        actorId,
        activeMutation.stockOperationKey,
      );
      if (!reserved) {
        // Inventory returns false only after its atomic reservation transaction
        // and idempotency-journal replay both confirm that no reservation exists.
        // Persist this deterministic rejection so a later retry cannot turn a
        // previously rejected key into a new purchase after stock is replenished.
        await failBeforeStockEffect('INSUFFICIENT_STOCK');
        throw conflict('Insufficient stock', {
          code: 'INSUFFICIENT_STOCK',
          terminal: true,
          retryWithSameIdempotencyKey: false,
        });
      }
      activeMutation = await repo.updateAddItemsMutationState(
        activeMutation.id,
        'STOCK_RESERVED',
        {},
        { orderId, leaseToken, expectedState: 'PREPARED' },
      );
    }

    if (activeMutation.state === 'STOCK_RESERVED') {
      await renewLease();
      let paymentAmountPaisa: number | null = null;

      // COD orders are confirmed at creation and intentionally have no PSP
      // Payment row. PREPAID orders must prove that the confirmed payment
      // ledger now matches the new absolute order total before lines are added.
      if (currentOrder.paymentMethod !== 'COD') {
        const compensatePaymentRejection = async (code: string, message: string): Promise<never> => {
          activeMutation = await repo.updateAddItemsMutationState(
            activeMutation.id,
            'COMPENSATING',
            { lastErrorCode: code },
            { orderId, leaseToken, expectedState: 'STOCK_RESERVED' },
          );
          await renewLease();
          if (!deps.releaseLines) {
            throw conflict('Stock compensation provider is unavailable; mutation remains recoverable', {
              code: 'ADD_ITEMS_COMPENSATION_UNAVAILABLE',
              retryWithSameIdempotencyKey: true,
            });
          }
          const released = await deps.releaseLines(
            currentOrder.storeId,
            stockLines,
            undefined,
            `${activeMutation.stockOperationKey}:rollback`,
          );
          if (!released) {
            throw conflict('Reserved stock compensation has not completed; retry with the same key', {
              code: 'ADD_ITEMS_COMPENSATION_FAILED',
              retryWithSameIdempotencyKey: true,
            });
          }
          await repo.updateAddItemsMutationState(
            activeMutation.id,
            'FAILED',
            { lastErrorCode: code },
            { orderId, leaseToken, expectedState: 'COMPENSATING' },
          );
          throw conflict(message, {
            code,
            terminal: true,
            retryWithSameIdempotencyKey: false,
          });
        };

        const syncOrderTotal = deps.onOrderTotalIncreased;
        if (!syncOrderTotal) {
          return await compensatePaymentRejection(
            'ADD_ITEMS_PAYMENT_SYNC_UNAVAILABLE',
            'Prepaid payment synchronization is unavailable; reserved stock was safely released',
          );
        }

        const expectedPaymentAmount = activeMutation.baseTotalPaisa + activeMutation.addTotalPaisa;
        let payment: { amountPaisa: number; status: string } | null;
        try {
          payment = await syncOrderTotal(orderId, expectedPaymentAmount);
        } catch (error) {
          const errCode =
            (error as { details?: { code?: string }; code?: string } | null)?.details?.code ??
            (error as { code?: string } | null)?.code ??
            null;
          // A provider-confirmed business rejection is terminal and can be
          // compensated. Other errors may have committed before a lost response;
          // preserve the reservation and retry the same absolute target.
          if (errCode === 'AMOUNT_SYNC_REQUIRES_NEW_CHARGE' ||
              errCode === 'AMOUNT_SYNC_DECREASE_FORBIDDEN') {
            await compensatePaymentRejection(
              errCode,
              errCode === 'AMOUNT_SYNC_REQUIRES_NEW_CHARGE'
                ? 'The captured payment cannot be increased; reserved stock was safely released'
                : 'The confirmed payment already exceeds the order total; reserved stock was safely released',
            );
          }
          throw conflict('Payment sync outcome is uncertain; retry this request with the same Idempotency-Key', {
            code: 'ADD_ITEMS_RECOVERY_REQUIRED',
            retryWithSameIdempotencyKey: true,
          });
        }

        if (!payment) {
          return await compensatePaymentRejection(
            'ADD_ITEMS_PAYMENT_MISSING',
            'Prepaid payment record is missing; reserved stock was safely released',
          );
        }
        if (payment.status !== 'CONFIRMED') {
          await compensatePaymentRejection(
            'ADD_ITEMS_PAYMENT_NOT_CONFIRMED',
            'Prepaid payment is not confirmed; reserved stock was safely released',
          );
        }
        if (payment.amountPaisa !== expectedPaymentAmount) {
          await compensatePaymentRejection(
            'ADD_ITEMS_PAYMENT_AMOUNT_MISMATCH',
            'Prepaid payment amount does not match the updated order total; reserved stock was safely released',
          );
        }
        paymentAmountPaisa = payment.amountPaisa;
      }

      activeMutation = await repo.updateAddItemsMutationState(
        activeMutation.id,
        'PAYMENT_UPDATED',
        { paymentAmountPaisa },
        { orderId, leaseToken, expectedState: 'STOCK_RESERVED' },
      );
    }

    if (activeMutation.state === 'PAYMENT_UPDATED') {
      await renewLease();
      const updated = await repo.appendOrderItemsForMutation(orderId, activeMutation.id, leaseToken);
      if (!updated) throw notFound('Order');
      const completed = await repo.findAddItemsMutation(orderId, actorId, idempotencyKey);
      if (!completed || completed.state !== 'COMPLETED') {
        throw conflict('Order lines were not durably finalized; retry with the same key', {
          code: 'ADD_ITEMS_RECOVERY_REQUIRED',
          retryWithSameIdempotencyKey: true,
        });
      }
      return addItemsMutationResult(updated, completed);
    }

    if (activeMutation.state === 'COMPLETED') {
      const completedOrder = await repo.findOrderById(orderId);
      if (!completedOrder || completedOrder.buyerId !== actorId) throw notFound('Order');
      return addItemsMutationResult(completedOrder, activeMutation);
    }

    throw conflict('Add-items mutation requires operator recovery', {
      code: 'ADD_ITEMS_RECOVERY_REQUIRED',
      state: activeMutation.state,
      retryWithSameIdempotencyKey: true,
    });
  } finally {
    await repo.releaseOrderMutationLease(orderId, leaseToken).catch(() => undefined);
  }
}

export type RequestReturnResult = Order & {
  returnWindowMsRemaining: number;
  returnExpiresAt: string;
  /** Stage 6 free-text / Stage 32 display string. */
  reason: string | null;
  /** Stage 32 structured return code. */
  returnCode: ReturnReasonCode | null;
  /** Stage 6 buyer-supplied evidence (image URLs). */
  evidence: string[];
};

/**
 * Stage 6 lite: buyer requests return within RETURN_WINDOW_MS of DELIVERED.
 * Stock unchanged until ops completes → RETURNED (restock).
 * Stage 32: optional reason text + structured code (Redis).
 */
export async function requestReturn(
  orderId: string,
  buyerId: string,
  reason: string | undefined,
  deps: OrderServiceDeps = {},
  now: Date = new Date(),
  opts: { code?: string; evidence?: string[]; photoUrl?: string } = {},
): Promise<RequestReturnResult> {
  if (deps.isFeatureEnabled && !(await deps.isFeatureEnabled('buyer_returns'))) {
    throw conflict('Feature disabled: buyer_returns', {
      code: 'FEATURE_DISABLED',
      flag: 'buyer_returns',
    });
  }

  const order = await repo.findOrderById(orderId);
  if (!order) throw notFound('Order');
  if (order.buyerId !== buyerId) throw notFound('Order');
  if (order.status !== 'DELIVERED') {
    throw conflict(`Can only request return when DELIVERED (got ${order.status})`, {
      code: 'RETURN_INVALID_STATUS',
      status: order.status,
    });
  }

  const deliveredAt = (await repo.findDeliveredAt(orderId)) ?? new Date(order.updatedAt);
  const elapsed = now.getTime() - deliveredAt.getTime();
  if (elapsed > RETURN_WINDOW_MS) {
    throw conflict('Return window expired (24 hours after delivery)', {
      code: 'RETURN_WINDOW_EXPIRED',
      windowMs: RETURN_WINDOW_MS,
    });
  }
  const windowMsRemaining = Math.max(0, RETURN_WINDOW_MS - elapsed);
  const expiresAt = new Date(deliveredAt.getTime() + RETURN_WINDOW_MS).toISOString();

  let returnMeta: ReturnReasonMeta | null;
  try {
    returnMeta = normalizeReturnMeta({ reason, code: opts.code, evidence: opts.evidence, photoUrl: opts.photoUrl });
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'invalid return reason';
    if (msg.includes('invalid return code')) {
      throw badRequest(msg, { code: 'INVALID_RETURN_CODE' });
    }
    throw badRequest(`return reason must be ≤ ${MAX_RETURN_REASON_LEN} characters`, {
      maxLength: MAX_RETURN_REASON_LEN,
    });
  }

  const updated = await transitionOrder(orderId, 'RETURN_REQUESTED', buyerId, deps);
  if (!updated) throw notFound('Order');

  if (returnMeta) {
    try {
      await saveReturnMeta(orderId, returnMeta, noteStore(deps));
    } catch {
      /* order already RETURN_REQUESTED */
    }
  }

  return {
    ...updated,
    returnWindowMsRemaining: windowMsRemaining,
    returnExpiresAt: expiresAt,
    reason: formatReturnReason(returnMeta),
    returnCode: returnMeta?.code ?? null,
    evidence: returnMeta?.evidence ?? [],
  };
}

export type CompleteReturnResult = Order & {
  /** Stage 9 lite — ledger refund after complete (null if skipped/none). */
  refund: OrderRefundMeta | null;
};

export type CancelOrderResult = Order & {
  /** Stage 10 lite — ledger refund after cancel (null if skipped/none). */
  refund: OrderRefundMeta | null;
  /** Stage 29 lite — display cancel reason (free text or code label). */
  cancelReason: string | null;
  /** Stage 31 lite — structured cancel code. */
  cancelCode: CancelReasonCode | null;
};

/**
 * Stage 6 lite: ops completes return → RETURNED + restock AVAILABLE.
 * Stage 9: optional auto-refund via onReturnCompleted (flag-gated at composition root).
 * Also reachable via PATCH status when ACL allows.
 */
export async function completeReturn(
  orderId: string,
  actorId: string,
  deps: OrderServiceDeps = {},
  /** Partial-line return: refund only this amount; omitted = full refund. */
  refundAmountPaisa?: number,
  /** Partial-line return: restock only these OrderItem ids; omitted = all lines. */
  restockItemIds?: string[],
): Promise<CompleteReturnResult> {
  const order = await repo.findOrderById(orderId);
  if (!order) throw notFound('Order');
  if (order.status !== 'RETURN_REQUESTED') {
    throw conflict(`Can only complete return when RETURN_REQUESTED (got ${order.status})`, {
      code: 'RETURN_COMPLETE_INVALID_STATUS',
      status: order.status,
    });
  }
    // Capture refund from transition path (onReturnCompleted)
    let refund: CompleteReturnResult['refund'] = null;
  const depsWithCapture: OrderServiceDeps = {
    ...deps,
    onReturnCompleted: deps.onReturnCompleted
      ? async (oid, aid) => {
          const r = await deps.onReturnCompleted!(oid, aid, refundAmountPaisa);
          refund = r;
          return r;
        }
      : undefined,
  };
  const updated = await transitionOrder(orderId, 'RETURNED', actorId, depsWithCapture, {
    restockItemIds,
  });
  if (!updated) throw notFound('Order');
  // Stage 11: composition root may have advanced to SETTLED after refund — re-fetch
  const final = (await repo.findOrderById(orderId)) ?? updated;
  return { ...final, refund };
}

/**
 * Stage 6 lite: refuse a return request → REJECTED (terminal; order stays
 * delivered). Driven by the returns module on inspect-reject / admin REJECTED
 * override so the order never hangs in RETURN_REQUESTED.
 */
export async function rejectOrder(
  orderId: string,
  actorId: string,
  deps: OrderServiceDeps = {},
  reason?: string,
): Promise<Order> {
  const order = await repo.findOrderById(orderId);
  if (!order) throw notFound('Order');
  if (order.status !== 'RETURN_REQUESTED') {
    throw conflict(`Can only reject a return when RETURN_REQUESTED (got ${order.status})`, {
      code: 'RETURN_REJECT_INVALID_STATUS',
      status: order.status,
    });
  }
  const updated = await transitionOrder(orderId, 'REJECTED', actorId, deps, {
    note: reason?.trim() ? `Return rejected: ${reason.trim()}` : 'Return rejected',
  });
  if (!updated) throw notFound('Order');
  return updated;
}

/**
 * Stage 6: buyer withdraws a pending return request → order back to DELIVERED.
 * Without this the order sits in RETURN_REQUESTED until ops acts, and the
 * unique ReturnRequest row blocks any re-request.
 */
export async function cancelReturnRequest(
  orderId: string,
  buyerId: string,
  deps: OrderServiceDeps = {},
): Promise<Order> {
  const order = await repo.findOrderById(orderId);
  if (!order) throw notFound('Order');
  if (order.buyerId !== buyerId) throw notFound('Order');
  if (order.status !== 'RETURN_REQUESTED') {
    throw conflict(`Can only cancel a return when RETURN_REQUESTED (got ${order.status})`, {
      code: 'RETURN_CANCEL_INVALID_STATUS',
      status: order.status,
    });
  }
  const updated = await transitionOrder(orderId, 'DELIVERED', buyerId, deps, {
    note: 'Return request withdrawn by buyer',
  });
  if (!updated) throw notFound('Order');
  return updated;
}

export interface ListOrdersFilter {
  status?: string;
  limit?: number;
  offset?: number;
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
    | 'storeId_desc';
  minTotalPaisa?: number;
  maxTotalPaisa?: number;
  /** Stage 531 */
  exactTotalPaisa?: number;
  storeId?: string;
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
  /** Stage 511 */
  excludeStoreId?: string;
  /** Stage 513 */
  excludeStoreIdPrefix?: string;
  /** Stage 514 */
  excludeStoreIdSuffix?: string;
  /** Stage 461 */
  excludeBuyerIdContains?: string;
  /** Stage 512 */
  excludeBuyerId?: string;
}

/** Pass null for admin “list all” (capped in repository). */
export async function listOrders(buyerId: string | null, filter: ListOrdersFilter = {}): Promise<OrderWithReturnWindow[]> {
  const rows = await repo.findOrdersByBuyer(buyerId, filter);
  return Promise.all(rows.map((o) => withReturnWindow(o)));
}

export async function listOrdersByStore(
  storeId: string,
  filter: ListOrdersFilter = {},
  deps: OrderServiceDeps = {},
): Promise<
  Array<
    OrderWithReturnWindow & {
      /** Live delivery instruction for the kitchen board (terminal orders: null). */
      deliveryNote: string | null;
      deliveryNoteCode: DeliveryNoteCode | null;
    }
  >
> {
  return listOrdersByStores([storeId], filter, deps);
}

/**
 * Orders across several outlets — the partner board (Swiggy "All Outlets":
 * one login, many restaurants, each card labelled with its outlet).
 */
export async function listOrdersByStores(
  storeIds: string[],
  filter: ListOrdersFilter = {},
  deps: OrderServiceDeps = {},
): Promise<
  Array<
    OrderWithReturnWindow & {
      /** Live delivery instruction for the kitchen board (terminal orders: null). */
      deliveryNote: string | null;
      deliveryNoteCode: DeliveryNoteCode | null;
    }
  >
> {
  if (storeIds.length === 0) return [];
  const rows = await repo.findOrdersByStores(storeIds, filter);
  // Hydrate the buyer's delivery note while the order is still in play — the
  // store board and partner cards render it. Terminal orders skip the read.
  // The v2 versioned shim (versioned-handlers) passes no deps: it shows no notes.
  const kv = noteStore(deps);
  const noteMeta = new Map<string, DeliveryNoteMeta | null>();
  await Promise.all(
    rows
      .filter((o) => !TERMINAL_NOTE_STATUSES.has(String(o.status)))
      .map(async (o) => {
        noteMeta.set(o.id, await readDeliveryNoteMeta(o.id, kv).catch(() => null));
      }),
  );
  return Promise.all(
    rows.map(async (o) => {
      const meta = noteMeta.get(o.id) ?? null;
      return {
        ...(await withReturnWindow(o)),
        deliveryNote: formatDeliveryNote(meta),
        deliveryNoteCode: meta?.code ?? null,
      };
    }),
  );
}

/**
 * Cursor-paged store queue. The cursor is an order ID from the prior page;
 * the anchor is resolved and checked against the caller's already-authorized
 * store IDs before it can affect the database predicate.
 */
export async function listOrdersByStoresPage(
  storeIds: string[],
  opts: { limit?: number; cursor?: string } = {},
  deps: OrderServiceDeps = {},
) {
  const pageSize = Math.min(200, Math.max(1, Math.floor(Number(opts.limit ?? 200)) || 200));
  if (storeIds.length === 0) {
    return { items: [], nextCursor: null, hasMore: false };
  }

  let anchor: Awaited<ReturnType<typeof repo.findStoreOrderCursorAnchor>> = null;
  if (opts.cursor) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(opts.cursor)) {
      throw badRequest('Order cursor must be a valid UUID');
    }
    anchor = await repo.findStoreOrderCursorAnchor(opts.cursor);
    if (!anchor || !storeIds.includes(anchor.storeId)) {
      throw badRequest('Order cursor is not valid for the selected outlets; refresh the order queue');
    }
  }

  const rows = await repo.findOrdersByStoresAfter(storeIds, anchor, pageSize);
  const hasMore = rows.length > pageSize;
  const pageRows = rows.slice(0, pageSize);
  const kv = noteStore(deps);
  const noteMeta = new Map<string, DeliveryNoteMeta | null>();
  await Promise.all(
    pageRows
      .filter((order) => !TERMINAL_NOTE_STATUSES.has(String(order.status)))
      .map(async (order) => {
        noteMeta.set(order.id, await readDeliveryNoteMeta(order.id, kv).catch(() => null));
      }),
  );
  const items = await Promise.all(
    pageRows.map(async (order) => {
      const meta = noteMeta.get(order.id) ?? null;
      return {
        ...(await withReturnWindow(order)),
        deliveryNote: formatDeliveryNote(meta),
        deliveryNoteCode: meta?.code ?? null,
      };
    }),
  );
  return {
    items,
    nextCursor: hasMore ? String(pageRows[pageRows.length - 1]?.id ?? '') || null : null,
    hasMore,
  };
}

/** Outlets a partner owns — the board scope ("All Outlets"). */
export async function listPartnerStoreIds(partnerId: string): Promise<string[]> {
  return repo.findPartnerStoreIds(partnerId);
}

/**
 * Narrow the partner's own outlets to a requested selection. Never widens:
 * an id the partner does not own is dropped, not granted.
 */
export function resolveOutletScope(owned: string[], requested?: string[] | null): string[] {
  if (!requested || requested.length === 0) return owned;
  const want = new Set(requested);
  return owned.filter((id) => want.has(id));
}

export async function listOrderEvents(
  orderId: string,
  opts: { limit?: number; offset?: number } = {},
) {
  return repo.findOrderEvents(orderId, opts);
}

export interface OrderTimelineActions {
  canCancel: boolean;
  canReturn: boolean;
  canCompleteReturn: boolean;
  canSettle: boolean;
  /** Stage 17: buyer may submit a first-time rating. */
  canRate: boolean;
  /** Stage 37: buyer may delete their existing rating. */
  canDeleteRating: boolean;
  /** Stage 51: buyer may edit existing rating stars/comment. */
  canEditRating: boolean;
  /** Stage 33: buyer may edit delivery note (pre-dispatch). */
  canEditNote: boolean;
  /** Stage 40: buyer may add post-delivery tip. */
  canAddTip: boolean;
  /** Stage 55: buyer may change post-delivery tip amount. */
  canEditTip: boolean;
  /** Stage 56: buyer may remove post-delivery tip. */
  canDeleteTip: boolean;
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
    createdAt: string;
  }[];
  /** Role-aware actions for the requesting user (Stage 12 lite). */
  actions: OrderTimelineActions;
  /**
   * Stage 13 lite: rough remaining minutes until delivery (null when terminal / post-delivery).
   * Heuristic from city SLA + status — not live GPS ETA.
   */
  etaMinutes: number | null;
  /** Stage 13: ETA window bounds — same heuristic, honest range (S1.1). */
  etaMin: number | null;
  /** Stage 13: ETA window upper bound; null when terminal. */
  etaMax: number | null;
  /** Human phase label for UI chips. */
  phase: string;
  /** Stage 17: existing rating if any. */
  rating: OrderRating | null;
  /** Stage 20/38: buyer delivery instruction display if any. */
  deliveryNote: string | null;
  /** Stage 38: structured delivery note code if set. */
  deliveryNoteCode: DeliveryNoteCode | null;
  /** Stage 40: post-delivery tip add-on (paisa); null if none. */
  tipExtraPaisa: number | null;
  /** Stage 29: cancel reason display string if set. */
  cancelReason: string | null;
  /** Stage 31: structured cancel code if set. */
  cancelCode: CancelReasonCode | null;
  /** Stage 32: return reason display string if set. */
  returnReason: string | null;
  /** Stage 32: structured return code if set. */
  returnCode: ReturnReasonCode | null;
  /** Stage 6: buyer-supplied evidence URLs if set. */
  returnEvidence: string[];
  /** Live rider GPS fix — present from ASSIGNED through IN_TRANSIT; null otherwise. */
  riderFix: { lat: number; lng: number; updatedAt: string } | null;
}

const DEFAULT_SLA_MINUTES = 10;

/** Pure Stage 13 ETA heuristic (exported for unit tests). */
/**
 * ETA window for the UI (S1.1): the same status/SLA heuristic as the point
 * estimate, expressed as [etaMin, etaMax]. The min is today's point guess;
 * the max widens while the order is early (an early promise must not harden
 * into "10 minutes" the moment it is shown).
 */
export function estimateEtaWindowMinutes(
  status: string,
  slaMinutes: number = DEFAULT_SLA_MINUTES,
): { etaMin: number; etaMax: number } | null {
  const point = estimateEtaMinutes(status, slaMinutes);
  if (point == null) return null;
  const sla = Math.max(1, Math.floor(slaMinutes));
  // Early statuses carry the widest uncertainty; in-transit is GPS-truthful.
  const pad = ['CREATED', 'PENDING_PAYMENT', 'PAYMENT_CONFIRMED'].includes(status)
    ? Math.max(2, Math.round(sla / 2))
    : ['PICKED_UP', 'IN_TRANSIT'].includes(status)
      ? 1
      : Math.max(1, Math.round(sla / 4));
  return { etaMin: point, etaMax: point + pad };
}

export function estimateEtaMinutes(
  status: string,
  slaMinutes: number = DEFAULT_SLA_MINUTES,
): number | null {
  const sla = Math.max(1, Math.floor(slaMinutes));
  switch (status) {
    case 'CREATED':
    case 'PENDING_PAYMENT':
    case 'PAYMENT_CONFIRMED':
      return sla + 8;
    case 'STORE_ACCEPTED':
    case 'PICKING':
      return sla + 5;
    case 'PACKED':
    case 'ASSIGNED':
      return sla;
    case 'PICKED_UP':
    case 'IN_TRANSIT':
      return Math.max(1, Math.ceil(sla / 2));
    case 'RE_ATTEMPT':
      return sla;
    default:
      // DELIVERED, FAILED_DELIVERY, RETURN_*, CANCELLED, REFUNDED, SETTLED, …
      return null;
  }
}

export function orderPhase(status: string): string {
  switch (status) {
    case 'CREATED':
    case 'PENDING_PAYMENT':
      return 'awaiting_payment';
    case 'PAYMENT_CONFIRMED':
    case 'STORE_ACCEPTED':
    case 'PICKING':
    case 'PACKED':
      return 'preparing';
    case 'ASSIGNED':
    case 'PICKED_UP':
    case 'IN_TRANSIT':
      return 'out_for_delivery';
    case 'DELIVERED':
      return 'delivered';
    case 'FAILED_DELIVERY':
    case 'RE_ATTEMPT':
      return 'delivery_issue';
    case 'RETURN_REQUESTED':
    case 'RETURNED':
      return 'return';
    case 'CANCELLED':
    case 'REFUNDED':
      return 'cancelled';
    case 'SETTLEMENT_PENDING':
    case 'SETTLED':
      return 'settled';
    default:
      return 'unknown';
  }
}

/**
 * Stage 12–13: order snapshot + events + action flags + ETA estimate.
 */
export async function getOrderTimeline(
  orderId: string,
  user: AuthPayload,
  deps: OrderServiceDeps = {},
  opts: { eventsLimit?: number } = {},
): Promise<OrderTimeline> {
  const order = await repo.findOrderById(orderId);
  if (!order || !canAccessOrder(user, order)) {
    throw notFound('Order');
  }
  // Stage 112: optional cap on timeline events
  const events = await repo.findOrderEvents(orderId, {
    limit: opts.eventsLimit,
  });
  const canSettleRole =
    user.role === 'admin' || user.role === 'support' || user.role === 'manager';
  const managerStoreOk =
    user.role !== 'manager' || !user.storeId || user.storeId === order.storeId;
  const settleStatusOk =
    order.status === 'RETURNED' ||
    order.status === 'REFUNDED' ||
    order.status === 'SETTLEMENT_PENDING' ||
    order.status === 'SETTLED';

  let sla = DEFAULT_SLA_MINUTES;
  if (deps.getSlaMinutes) {
    try {
      const v = await deps.getSlaMinutes(order.storeId);
      if (typeof v === 'number' && v > 0) sla = v;
    } catch {
      /* keep default */
    }
  }

  const rating = await readRating(orderId, deps.ratingKv);
  const canRate =
    user.role === 'buyer' &&
    user.sub === order.buyerId &&
    isRateableStatus(order.status) &&
    rating == null;
  const canDeleteRating =
    user.role === 'buyer' && user.sub === order.buyerId && rating != null;
  const canEditRating = canDeleteRating;
  const canEditNote =
    user.role === 'buyer' &&
    user.sub === order.buyerId &&
    isNoteEditableStatus(order.status);
  const tipExtra = await readTipExtra(orderId, noteStore(deps));
  const canAddTip =
    user.role === 'buyer' &&
    user.sub === order.buyerId &&
    isRateableStatus(order.status) &&
    tipExtra == null;
  const canEditTip =
    user.role === 'buyer' &&
    user.sub === order.buyerId &&
    isRateableStatus(order.status) &&
    tipExtra != null;
  const canDeleteTip = canEditTip;
  const noteMeta = await readDeliveryNoteMeta(orderId, noteStore(deps));
  const cancelMeta = await readCancelMeta(orderId, noteStore(deps));
  const returnMeta = await readReturnMeta(orderId, noteStore(deps));

  // Live rider fix — only while the order is on the move (ASSIGNED → IN_TRANSIT).
  const riderFix = await riderFixFor(order, deps);
  // Live ETA from that fix (rider-position) or the SLA estimate — the basis
  // travels with the number so the customer view can say which it is.
  const liveEta = await computeOrderEta(order, riderFix, deps).catch(() => null);

  // Mode Q (Blinkit shape): the buyer loses the self-serve cancel once the bag is
  // sealed and the rider is being assigned. A missing seam must not close the button.
  const buyerPackedDarkStore =
    user.role === 'buyer' &&
    order.status === 'PACKED' &&
    (deps.isMenuStore ? await deps.isMenuStore(order.storeId) : undefined) === false;

  return {
    orderId: order.id,
    status: order.status,
    storeId: order.storeId,
    buyerId: order.buyerId,
    totalPaisa: order.totalPaisa,
    updatedAt: order.updatedAt,
    events: events.map((e) => ({
      id: e.id,
      fromStatus: e.fromStatus,
      toStatus: e.toStatus,
      actorId: e.actorId,
      ...(e.note ? { note: e.note } : {}),
      createdAt: e.createdAt,
    })),
    actions: {
    canCancel: canRequestTransition(user, order.status, 'CANCELLED', order) && !buyerPackedDarkStore,
    canReturn: canRequestTransition(user, order.status, 'RETURN_REQUESTED', order),
      canCompleteReturn: canRequestTransition(user, order.status, 'RETURNED', order),
      canSettle: Boolean(canSettleRole && managerStoreOk && settleStatusOk),
      canRate,
        canDeleteRating,
      canEditRating,
      canEditNote,
      canAddTip,
      canEditTip,
      canDeleteTip,
    },
    etaMinutes: estimateEtaMinutes(order.status, sla),
    etaMin: estimateEtaWindowMinutes(order.status, sla)?.etaMin ?? null,
    etaMax: estimateEtaWindowMinutes(order.status, sla)?.etaMax ?? null,
    // Live ETA — from the rider's position when we have a fresh fix, else the
    // SLA estimate. `etaBasis`/`etaMode` say which, so the UI never has to guess.
    ...(liveEta
      ? {
          liveEtaMin: liveEta.etaMin,
          liveEtaMax: liveEta.etaMax,
          etaBasis: liveEta.basis,
          etaMode: liveEta.mode,
          etaDistanceKm: liveEta.distanceKm,
          etaLastFixAt: liveEta.lastFixAt,
        }
      : {}),
    phase: orderPhase(order.status),
    rating,
    deliveryNote: formatDeliveryNote(noteMeta),
    deliveryNoteCode: noteMeta?.code ?? null,
    tipExtraPaisa: tipExtra,
    cancelReason: formatCancelReason(cancelMeta),
    cancelCode: cancelMeta?.code ?? null,
    returnReason: formatReturnReason(returnMeta),
    returnCode: returnMeta?.code ?? null,
    returnEvidence: returnMeta?.evidence ?? [],
    riderFix,
  };
}

/**
 * Stage 40 lite: buyer adds post-delivery tip (Redis only; no order total / PSP change).
 * Once per order. Status must be post-delivery (same gate as rating).
 */
export async function addOrderTipExtra(
  orderId: string,
  buyerId: string,
  tipPaisa: number,
  deps: OrderServiceDeps = {},
): Promise<{ orderId: string; tipExtraPaisa: number }> {
  const order = await repo.findOrderById(orderId);
  if (!order) throw notFound('Order');
  if (order.buyerId !== buyerId) {
    throw forbidden('Only the buyer may tip this order');
  }
  if (!isRateableStatus(order.status)) {
    throw conflict('Tips can only be added after delivery', {
      code: 'TIP_NOT_ALLOWED',
      status: order.status,
    });
  }
  const amount = normalizeTipPaisa(tipPaisa);
  if (amount <= 0) {
    throw badRequest('tipPaisa must be a positive integer');
  }
  const existing = await readTipExtra(orderId, noteStore(deps));
  if (existing != null) {
    throw conflict('Post-delivery tip already set', {
      code: 'TIP_ALREADY_SET',
      tipExtraPaisa: existing,
    });
  }
  const saved = await saveTipExtra(orderId, amount, noteStore(deps));
  return { orderId, tipExtraPaisa: saved };
}

/**
 * Stage 55 lite: replace post-delivery tip amount (must already exist).
 * Still Redis-only — no PSP / order.total change.
 */
export async function updateOrderTipExtra(
  orderId: string,
  buyerId: string,
  tipPaisa: number,
  deps: OrderServiceDeps = {},
): Promise<{ orderId: string; tipExtraPaisa: number }> {
  const order = await repo.findOrderById(orderId);
  if (!order) throw notFound('Order');
  if (order.buyerId !== buyerId) {
    throw forbidden('Only the buyer may tip this order');
  }
  if (!isRateableStatus(order.status)) {
    throw conflict('Tips can only be edited after delivery', {
      code: 'TIP_NOT_ALLOWED',
      status: order.status,
    });
  }
  const amount = normalizeTipPaisa(tipPaisa);
  if (amount <= 0) {
    throw badRequest('tipPaisa must be a positive integer');
  }
  const existing = await readTipExtra(orderId, noteStore(deps));
  if (existing == null) {
    throw notFound('Tip');
  }
  const saved = await saveTipExtra(orderId, amount, noteStore(deps));
  return { orderId, tipExtraPaisa: saved };
}

/**
 * Stage 56 lite: remove post-delivery tip. Buyer may re-add afterward.
 * Redis/memory only — no PSP.
 */
export async function deleteOrderTipExtra(
  orderId: string,
  buyerId: string,
  deps: OrderServiceDeps = {},
): Promise<{ deleted: true; orderId: string }> {
  const order = await repo.findOrderById(orderId);
  if (!order) throw notFound('Order');
  if (order.buyerId !== buyerId) {
    throw forbidden('Only the buyer may remove a tip');
  }
  if (!isRateableStatus(order.status)) {
    throw conflict('Tips can only be removed after delivery', {
      code: 'TIP_NOT_ALLOWED',
      status: order.status,
    });
  }
  const existing = await readTipExtra(orderId, noteStore(deps));
  if (existing == null) throw notFound('Tip');
  await clearTipExtra(orderId, noteStore(deps));
  return { deleted: true, orderId };
}

export interface UpdateDeliveryNoteResult {
  orderId: string;
  status: string;
  deliveryNote: string | null;
  deliveryNoteCode: DeliveryNoteCode | null;
}

/**
 * Stage 33/38 lite: buyer updates delivery note while order is pre-dispatch
 * (CREATED … PACKED). Empty note + no code clears. Optional structured code.
 */
export async function updateDeliveryNote(
  orderId: string,
  buyerId: string,
  rawNote: string | undefined | null,
  deps: OrderServiceDeps = {},
  opts: { code?: string | null } = {},
): Promise<UpdateDeliveryNoteResult> {
  const order = await repo.findOrderById(orderId);
  if (!order) throw notFound('Order');
  if (order.buyerId !== buyerId) {
    throw forbidden('Only the buyer may edit the delivery note');
  }
  if (!isNoteEditableStatus(order.status)) {
    throw conflict('Delivery note can only be edited before rider dispatch', {
      code: 'NOTE_NOT_EDITABLE',
      status: order.status,
    });
  }

  let meta: DeliveryNoteMeta | null;
  try {
    meta = normalizeDeliveryNoteMeta({
      note: rawNote ?? '',
      code: opts.code,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'invalid delivery note';
    if (msg.includes('code')) throw badRequest(msg);
    throw badRequest(`deliveryNote must be ≤ ${MAX_DELIVERY_NOTE_LEN} characters`, {
      maxLength: MAX_DELIVERY_NOTE_LEN,
    });
  }

  const store = noteStore(deps);
  if (meta) {
    await saveDeliveryNoteMeta(orderId, meta, store);
  } else {
    await clearDeliveryNote(orderId, store);
  }

  return {
    orderId: order.id,
    status: order.status,
    deliveryNote: formatDeliveryNote(meta),
    deliveryNoteCode: meta?.code ?? null,
  };
}

export interface RateOrderInput {
  stars: number;
  comment?: string;
}

/**
 * Stage 17 lite: buyer rates a delivered order (1–5 stars). One rating per order.
 */
export async function rateOrder(
  orderId: string,
  buyerId: string,
  input: RateOrderInput,
  deps: OrderServiceDeps = {},
): Promise<OrderRating> {
  const order = await repo.findOrderById(orderId);
  if (!order) throw notFound('Order');
  if (order.buyerId !== buyerId) {
    throw forbidden('Only the buyer may rate this order');
  }
  if (!isRateableStatus(order.status)) {
    throw conflict('Order is not rateable yet', {
      code: 'ORDER_NOT_RATEABLE',
      status: order.status,
    });
  }
  const stars = input.stars;
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
    throw badRequest('stars must be an integer 1–5');
  }
  const existing = await readRating(orderId, deps.ratingKv);
  if (existing) {
    throw conflict('Order already rated', { code: 'ALREADY_RATED', orderId });
  }
  let comment: string | null = null;
  if (input.comment !== undefined && input.comment !== null) {
    const c = String(input.comment).trim();
    if (c.length > 500) throw badRequest('comment must be ≤ 500 characters');
    comment = c.length ? c : null;
  }
  const rating = await saveRating(
    {
      orderId,
      buyerId,
      stars,
      comment,
      createdAt: new Date().toISOString(),
    },
    deps.ratingKv,
  );
  // Stage 18: bump store running average (best-effort; order rating already saved).
  try {
    await applyStoreRating(order.storeId, stars, deps.ratingKv);
  } catch {
    /* aggregate lag is acceptable */
  }
  return rating;
}

export async function getOrderRating(
  orderId: string,
  user: AuthPayload,
  deps: OrderServiceDeps = {},
): Promise<OrderRating | null> {
  const order = await repo.findOrderById(orderId);
  if (!order || !canAccessOrder(user, order)) throw notFound('Order');
  return readRating(orderId, deps.ratingKv);
}

/**
 * Stage 37 lite: buyer deletes their rating; reverses store aggregate best-effort.
 * After delete, timeline `canRate` becomes true again.
 */
export async function deleteOrderRating(
  orderId: string,
  buyerId: string,
  deps: OrderServiceDeps = {},
): Promise<{ deleted: true; orderId: string }> {
  const order = await repo.findOrderById(orderId);
  if (!order) throw notFound('Order');
  if (order.buyerId !== buyerId) {
    throw forbidden('Only the buyer may delete this rating');
  }
  const existing = await deleteRating(orderId, deps.ratingKv);
  if (!existing) throw notFound('Rating');
  try {
    await reverseStoreRating(order.storeId, existing.stars, deps.ratingKv);
  } catch {
    /* aggregate lag is acceptable */
  }
  return { deleted: true, orderId };
}

/**
 * Stage 51 lite: buyer updates stars/comment on an existing rating.
 * Adjusts store aggregate by (newStars - oldStars).
 */
export async function updateOrderRating(
  orderId: string,
  buyerId: string,
  input: RateOrderInput,
  deps: OrderServiceDeps = {},
): Promise<OrderRating> {
  const order = await repo.findOrderById(orderId);
  if (!order) throw notFound('Order');
  if (order.buyerId !== buyerId) {
    throw forbidden('Only the buyer may edit this rating');
  }
  const existing = await readRating(orderId, deps.ratingKv);
  if (!existing) throw notFound('Rating');
  const stars = input.stars;
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
    throw badRequest('stars must be an integer 1–5');
  }
  let comment = existing.comment;
  if (input.comment !== undefined) {
    if (input.comment === null || input.comment === '') {
      comment = null;
    } else {
      const c = String(input.comment).trim();
      if (c.length > 500) throw badRequest('comment must be ≤ 500 characters');
      comment = c.length ? c : null;
    }
  }
  const rating = await saveRating(
    {
      orderId,
      buyerId,
      stars,
      comment,
      createdAt: existing.createdAt,
      updatedAt: new Date().toISOString(),
    },
    deps.ratingKv,
  );
  const delta = stars - existing.stars;
  if (delta !== 0) {
    try {
      // Re-fold: reverse old stars then apply new (count stays stable if reverse then apply)
      await reverseStoreRating(order.storeId, existing.stars, deps.ratingKv);
      await applyStoreRating(order.storeId, stars, deps.ratingKv);
    } catch {
      /* aggregate lag is acceptable */
    }
  }
  return rating;
}

/** Stage 18: store rating summary (public aggregate; no order ACL). */
export async function getStoreRatingSummary(
  storeId: string,
  deps: OrderServiceDeps = {},
): Promise<StoreRatingSummary | null> {
  return readStoreRating(storeId, deps.ratingKv);
}

function lineItems(order: Order) {
  return order.items.map((i) => ({ productId: i.productId, quantity: i.quantity }));
}

/**
 * Replays inventory effects derived from durable order facts: terminal
 * OrderEvents and persisted substituted OrderItems. Each effect reuses the
 * original deterministic StockOperation key, so committed operations are
 * no-ops while missing operations are safely applied. The order journal and
 * current OrderItem rows remain authoritative; no stock quantity is inferred.
 */
export async function reconcileCommittedStockEffects(
  orderId: string,
  deps: OrderServiceDeps = {},
): Promise<Order | null> {
  const order = await repo.findOrderById(orderId);
  if (!order || order.items.length === 0) return order;

  // A substitution is committed to OrderItem only after the replacement stock
  // reservation succeeds. The old-product release is a second inventory
  // transaction, so a process failure can leave both products HARD-reserved.
  // Replay the original operation identities: StockOperation makes completed
  // legs no-ops and rejects a conflicting payload instead of moving stock twice.
  if (deps.reserveLines && deps.releaseLines) {
    const substitutions = new Map<string, { toProductId: string; quantity: number }>();
    for (const item of order.items) {
      const fromProductId = item.substituteOfProductId;
      if (!fromProductId) continue;
      const existing = substitutions.get(fromProductId);
      if (existing && existing.toProductId !== item.productId) {
        throw conflict('Persisted substitution has more than one replacement target', {
          code: 'STOCK_SUBSTITUTION_TARGET_CONFLICT',
          orderId,
          storeId: order.storeId,
          fromProductId,
          toProductIds: [existing.toProductId, item.productId],
        });
      }
      substitutions.set(fromProductId, {
        toProductId: item.productId,
        quantity: (existing?.quantity ?? 0) + item.quantity,
      });
    }

    // Order's substitution mutation updates all commercial lines for the source
    // product. The original stock operation is one aggregate effect per source
    // product, so recovery must replay one matching aggregate request too.
    for (const [fromProductId, substitution] of substitutions) {
      const replacementReserved = await deps.reserveLines(
        order.storeId,
        [{ productId: substitution.toProductId, quantity: substitution.quantity }],
        order.buyerId,
        `${orderId}:SUBSTITUTE:${fromProductId}`,
      );
      if (!replacementReserved) {
        throw conflict('Committed substitution is missing its replacement stock reservation', {
          code: 'STOCK_SUBSTITUTION_RESERVE_RECOVERY_FAILED',
          orderId,
          storeId: order.storeId,
          fromProductId,
          toProductId: substitution.toProductId,
          quantity: substitution.quantity,
        });
      }

      const originalReleased = await deps.releaseLines(
        order.storeId,
        [{ productId: fromProductId, quantity: substitution.quantity }],
        undefined,
        `${orderId}:SUBSTITUTE:${fromProductId}:release`,
      );
      if (!originalReleased) {
        throw conflict('Committed substitution still has the original product reserved', {
          code: 'STOCK_SUBSTITUTION_RELEASE_RECOVERY_FAILED',
          orderId,
          storeId: order.storeId,
          fromProductId,
          toProductId: substitution.toProductId,
          quantity: substitution.quantity,
        });
      }
    }
  }

  const events = await repo.findStockAffectingOrderEvents(orderId);
  for (const event of events) {
    if (event.toStatus === 'CANCELLED' && deps.releaseLines) {
      const ok = await deps.releaseLines(
        order.storeId,
        lineItems(order),
        undefined,
        `${orderId}:CANCELLED`,
      );
      if (!ok) {
        throw conflict('Committed cancellation still has unreleased stock', {
          code: 'STOCK_RELEASE_RECOVERY_FAILED',
          orderId,
          storeId: order.storeId,
        });
      }
      continue;
    }

    if (event.toStatus === 'DELIVERED' && deps.consumeLines) {
      const ok = await deps.consumeLines(
        order.storeId,
        lineItems(order),
        undefined,
        `${orderId}:DELIVERED`,
      );
      if (!ok) {
        throw conflict('Committed delivery still has unconsumed stock', {
          code: 'STOCK_CONSUME_RECOVERY_FAILED',
          orderId,
          storeId: order.storeId,
        });
      }
      continue;
    }

    if (event.toStatus !== 'RETURNED') continue;
    if (event.fromStatus === 'RETURN_REQUESTED' && deps.restockLines) {
      // ReturnRequest stores the buyer/inspector-selected OrderItem IDs. Using
      // that persisted selection is essential: a partial return must never be
      // recovered as a full restock after a process crash.
      const returnedIds = await repo.findReturnRequestOrderItemIds(orderId);
      const selected = returnedIds.length > 0
        ? order.items.filter((item) => returnedIds.includes(item.id))
        : order.items;
      if (selected.length === 0) continue;
      const ok = await deps.restockLines(
        order.storeId,
        selected.map((item) => ({ productId: item.productId, quantity: item.quantity })),
        undefined,
        `${orderId}:RETURNED:restock`,
      );
      if (!ok) {
        throw conflict('Committed customer return still has un-restocked stock', {
          code: 'STOCK_RESTOCK_RECOVERY_FAILED',
          orderId,
          storeId: order.storeId,
        });
      }
      continue;
    }

    if (
      (event.fromStatus === 'FAILED_DELIVERY' || event.fromStatus === 'RE_ATTEMPT') &&
      deps.releaseLines
    ) {
      const ok = await deps.releaseLines(
        order.storeId,
        lineItems(order),
        undefined,
        `${orderId}:RETURNED`,
      );
      if (!ok) {
        throw conflict('Committed RTO return still has unreleased stock', {
          code: 'STOCK_RELEASE_RECOVERY_FAILED',
          orderId,
          storeId: order.storeId,
        });
      }
    }
  }
  return order;
}

export async function transitionOrder(
  id: string,
  status: string,
  actorId: string,
  deps: OrderServiceDeps = {},
  opts: {
    note?: string;
    restockItemIds?: string[];
    prepMinutes?: number;
    handoverCode?: string;
    requirePickupHandover?: boolean;
    claimAssignment?: repo.AssignmentClaim;
    refundAuthorization?: { actorRole: string; caseId?: string };
  } = {},
): Promise<Order | null> {
  const current = await repo.findOrderById(id);
  if (!current) return null;
  if (!canTransition(current.status, status)) {
    // Illegal edge — the app counts it (no ids in the signal).
    void deps.onInvalidTransition?.(current.status, status);
    return null;
  }

  // Do not let fulfilment advance while a cross-domain add-items saga is
  // between stock reservation, payment synchronization and order-line commit.
  // The original request key must finish or compensate before order state moves.
  const pendingAddItems = await repo.findPendingAddItemsMutation(id);
  if (pendingAddItems) {
    throw conflict('Order has an unfinished add-items mutation; recover it with the original Idempotency-Key before changing status', {
      code: 'ADD_ITEMS_RECOVERY_REQUIRED',
      mutationState: pendingAddItems.state,
      retryWithSameIdempotencyKey: true,
    });
  }

  // ETERNAL_SPLIT: a menu store has no pick floor — no picklist row, and prep
  // never claims a picker (which would also lock the kitchen out of PACKED).
  const menuStore = (await deps.isMenuStore?.(current.storeId)) ?? false;

  // Lock is claimed inside the status CAS (repository). Packer seals after the picker.
  if (status === 'PACKED' && current.pickerId && actorId !== current.pickerId) {
    const role = await repo.getUserRole(actorId);
    if (!role || !['admin', 'partner', 'manager', 'packer'].includes(role)) {
      throw conflict('Order locked by another picker', { code: 'ORDER_LOCKED', pickerId: current.pickerId });
    }
  }

  const updated = await repo.updateOrderStatus(id, status, actorId, {
    expectedStatus: current.status,
    ...(opts.claimAssignment ? { claimAssignment: opts.claimAssignment } : {}),
    ...(opts.note ? { note: opts.note } : {}),
    ...(status === 'PICKING' ? { claimPicker: !menuStore } : {}),
    ...(status === 'STORE_ACCEPTED' && opts.prepMinutes != null
      ? { prepMinutes: opts.prepMinutes }
      : {}),
    ...(status === 'PICKED_UP'
      ? { handoverCode: opts.handoverCode, requirePickupHandover: opts.requirePickupHandover }
      : {}),
  });
  if (!updated) return null;
  if (status === 'STORE_ACCEPTED' && !menuStore) {
    await repo.createPicklistIfMissing(id, current.storeId, current.items.map((i) => ({ productId: i.productId, quantity: i.quantity })));
  }

  // CANCELLED (pre-ship) or RTO RETURNED (from FAILED_DELIVERY / RE_ATTEMPT) → HARD → AVAILABLE.
  // Post-delivery RETURNED (from RETURN_REQUESTED) uses restockLines instead (HARD already consumed).
  // updateOrderStatus returns the item snapshot read under the Order row lock.
  // A substitution can commit after the initial service read but before that
  // lock is acquired. The cancellation journal must use the committed SKUs.
  if (status === 'CANCELLED' && deps.releaseLines && updated.items.length > 0) {
    const ok = await deps.releaseLines(updated.storeId, lineItems(updated), undefined, `${id}:CANCELLED`);
    if (!ok) {
      throw conflict('Order cancelled but stock release failed', {
        code: 'STOCK_RELEASE_FAILED',
        orderId: id,
        storeId: updated.storeId,
      });
    }
  }

  if (status === 'RETURNED' && current.items.length > 0) {
    if (current.status === 'RETURN_REQUESTED') {
      if (deps.restockLines) {
        const restockItemIds = opts.restockItemIds ?? [];
        const lines = restockItemIds.length > 0
          ? current.items.filter((i) => restockItemIds.includes(i.id)).map((i) => ({ productId: i.productId, quantity: i.quantity }))
          : lineItems(current);
        const ok = await deps.restockLines(current.storeId, lines, undefined, `${id}:RETURNED:restock`);
        if (!ok) {
          throw conflict('Order returned but stock restock failed', {
            code: 'STOCK_RESTOCK_FAILED',
            orderId: id,
            storeId: current.storeId,
          });
        }
      }
    } else if (deps.releaseLines) {
      // FAILED_DELIVERY / RE_ATTEMPT — HARD still held
      const ok = await deps.releaseLines(current.storeId, lineItems(current), undefined, `${id}:RETURNED`);
      if (!ok) {
        throw conflict('Order returned but stock release failed', {
          code: 'STOCK_RELEASE_FAILED',
          orderId: id,
          storeId: current.storeId,
        });
      }
    }
  }

  // Stage 9 lite: post-delivery return complete → refund payment (best-effort)
  if (
    status === 'RETURNED' &&
    current.status === 'RETURN_REQUESTED' &&
    deps.onReturnCompleted
  ) {
    const autoRefund =
      !deps.isFeatureEnabled ||
      (await deps.isFeatureEnabled('auto_refund_on_return'));
    if (autoRefund) {
      try {
        await deps.onReturnCompleted(id, actorId);
      } catch {
        // stock + status already committed; support can refund manually
      }
    }
  }

  // Stage 10 lite: cancel after pay → refund payment (best-effort; may advance to REFUNDED)
  if (status === 'CANCELLED' && deps.onOrderCancelled) {
    const autoRefund =
      !deps.isFeatureEnabled ||
      (await deps.isFeatureEnabled('auto_refund_on_cancel'));
    if (autoRefund) {
      try {
        await deps.onOrderCancelled(id, actorId, opts.refundAuthorization);
      } catch {
        // stock + CANCELLED already committed
      }
    }
  }

  if (status === 'DELIVERED' && deps.consumeLines && current.items.length > 0) {
    const ok = await deps.consumeLines(current.storeId, lineItems(current), undefined, `${id}:DELIVERED`);
    if (!ok) {
      throw conflict('Order delivered but stock consume failed', {
        code: 'STOCK_CONSUME_FAILED',
        orderId: id,
        storeId: current.storeId,
      });
    }
  }

  if (deps.onStatusChange) {
    try {
      await deps.onStatusChange(updated, current.status);
    } catch {
      // notification/realtime must not roll back order transition
    }
  }

  return updated;
}

/** CREATED → PENDING_PAYMENT → PAYMENT_CONFIRMED (no-op if already past). */
/**
 * CREATED → PENDING_PAYMENT → PAYMENT_CONFIRMED → STORE_ACCEPTED (dark store).
 *
 * The last step is Mode Q only: a dark store is Blinkit-shaped — nobody waits to
 * accept an order that the platform already paid for, and the picklist has to
 * exist before a picker can start. A menu store still stops at PAYMENT_CONFIRMED
 * for the kitchen (Mode F: reject / MAC / prepMinutes all hang off that accept).
 *
 * A missing `isMenuStore` seam means "don't guess" — the order stays where it is.
 */
export async function advanceToPaymentConfirmed(
  orderId: string,
  actorId: string,
  deps: OrderServiceDeps = {},
): Promise<Order | null> {
  let order = await repo.findOrderById(orderId);
  if (!order) return null;

  if (order.status === 'CREATED') {
    order = (await transitionOrder(orderId, 'PENDING_PAYMENT', actorId, deps)) ?? order;
  }
  if (order.status === 'PENDING_PAYMENT') {
    order = (await transitionOrder(orderId, 'PAYMENT_CONFIRMED', actorId, deps)) ?? order;
  }
  // Payment is done and this store has no human accept step — move it straight
  // onto the pick floor. A null result means a concurrent actor already moved
  // the order (stale version CAS); payment must not fail over a lost race.
  if (order.status === 'PAYMENT_CONFIRMED' && deps.isMenuStore) {
    const menuStore = await deps.isMenuStore(order.storeId);
    if (!menuStore) {
      order =
        (await transitionOrder(orderId, 'STORE_ACCEPTED', SYSTEM_AUTO_ACCEPT_ACTOR, deps)) ?? order;
    }
  }
  return order;
}

/** Quiet deps: no re-entrant cancel/return refund hooks. */
function quietDeps(deps: OrderServiceDeps): OrderServiceDeps {
  return {
    ...deps,
    onOrderCancelled: undefined,
    onReturnCompleted: undefined,
  };
}

/**
 * After payment refund: cancel if still cancellable, then CANCELLED → REFUNDED.
 * No-op if already REFUNDED / past cancel window.
 * Note: when called from onOrderCancelled, order is already CANCELLED — only steps to REFUNDED.
 * Disable nested auto-refund hooks while advancing.
 */
export async function advanceToRefunded(
  orderId: string,
  actorId: string,
  deps: OrderServiceDeps = {},
): Promise<Order | null> {
  let order = await repo.findOrderById(orderId);
  if (!order) return null;
  if (order.status === 'REFUNDED') return order;

  const quiet = quietDeps(deps);

  if (order.status !== 'CANCELLED') {
    const cancelled = await transitionOrder(orderId, 'CANCELLED', actorId, quiet);
    if (cancelled) order = cancelled;
    else {
      // cannot cancel (e.g. DELIVERED / RETURNED) — leave order status; payment still REFUNDED
      return order;
    }
  }
  if (order.status === 'CANCELLED') {
    order = (await transitionOrder(orderId, 'REFUNDED', actorId, quiet)) ?? order;
  }
  return order;
}

/**
 * Stage 11 lite: close financial lifecycle after refund.
 * RETURNED | REFUNDED → SETTLEMENT_PENDING → SETTLED (idempotent if SETTLED).
 */
export async function advanceToSettled(
  orderId: string,
  actorId: string,
  deps: OrderServiceDeps = {},
): Promise<Order | null> {
  let order = await repo.findOrderById(orderId);
  if (!order) return null;
  if (order.status === 'SETTLED') return order;

  const quiet = quietDeps(deps);

  if (order.status === 'RETURNED' || order.status === 'REFUNDED') {
    const next = await transitionOrder(orderId, 'SETTLEMENT_PENDING', actorId, quiet);
    if (next) order = next;
    else return order;
  }
  if (order.status === 'SETTLEMENT_PENDING') {
    order = (await transitionOrder(orderId, 'SETTLED', actorId, quiet)) ?? order;
  }
  return order;
}

/**
 * Stage 11 lite: ops manual settle (same edges as advanceToSettled).
 */
export async function settleOrder(
  orderId: string,
  actorId: string,
  deps: OrderServiceDeps = {},
): Promise<Order> {
  const order = await repo.findOrderById(orderId);
  if (!order) throw notFound('Order');
  if (
    order.status !== 'RETURNED' &&
    order.status !== 'REFUNDED' &&
    order.status !== 'SETTLEMENT_PENDING' &&
    order.status !== 'SETTLED'
  ) {
    throw conflict(`Cannot settle from status ${order.status}`, {
      code: 'SETTLE_INVALID_STATUS',
      status: order.status,
    });
  }
  const updated = await advanceToSettled(orderId, actorId, deps);
  if (!updated) throw notFound('Order');
  return updated;
}

/** Merchant reject codes carry the kitchen's reason in the cancel note. */
function merchantRejectReason(code: MerchantRejectCode, reason?: string): string {
  const base = `Merchant rejected: ${merchantRejectLabel(code)}`;
  const free = reason?.trim();
  if (!free) return base;
  return `${base} — ${free}`.slice(0, MAX_CANCEL_REASON_LEN);
}

function normalizeRejectProductIds(raw: string[] | undefined): string[] {
  const ids = (raw ?? []).map((v) => String(v).trim()).filter(Boolean);
  const unique = [...new Set(ids)];
  if (unique.length === 0) {
    throw badRequest('IOOS reject requires productIds', { code: 'IOOS_PRODUCT_IDS_REQUIRED' });
  }
  if (unique.length > 20) {
    throw badRequest('IOOS reject accepts at most 20 products', { code: 'IOOS_TOO_MANY' });
  }
  return unique;
}

function assertProductsOnOrder(order: Order, productIds: string[]): void {
  const onOrder = new Set(order.items.map((i) => i.productId));
  const missing = productIds.filter((id) => !onOrder.has(id));
  if (missing.length > 0) {
    throw badRequest('productIds must be lines of this order', {
      code: 'REJECT_PRODUCT_NOT_ON_ORDER',
      missing,
    });
  }
}

/**
 * Merchant (restaurant) refusal of a live order — the Zomato `order/reject`
 * verb on Faltu's machine. Ends in the existing CANCELLED status; no new state.
 *
 * Only before the kitchen starts moving: PAYMENT_CONFIRMED (not yet accepted)
 * or STORE_ACCEPTED. A later cancel stays on `POST /:id/cancel`.
 *
 * `IOOS` additionally hides the named items, and only on a menu store — a dark
 * store out-of-stock is the picker's substitution flow, not a menu hide.
 */
export async function merchantRejectOrder(
  orderId: string,
  actorId: string,
  deps: OrderServiceDeps = {},
  opts: { code: string; reason?: string; productIds?: string[] },
): Promise<CancelOrderResult> {
  const order = await repo.findOrderById(orderId);
  if (!order) throw notFound('Order');

  const rawCode = String(opts.code ?? '').trim().toUpperCase();
  if (!isMerchantRejectCode(rawCode)) {
    throw badRequest('invalid merchant reject code', { code: 'INVALID_MERCHANT_REJECT_CODE' });
  }
  const code: MerchantRejectCode = rawCode;

  if (order.status !== 'PAYMENT_CONFIRMED' && order.status !== 'STORE_ACCEPTED') {
    throw conflict(`Cannot reject an order in status ${order.status}`, {
      code: 'MERCHANT_REJECT_INVALID_STATUS',
      status: order.status,
    });
  }

  let productIds: string[] | undefined;
  if (code === 'IOOS') {
    productIds = normalizeRejectProductIds(opts.productIds);
    if (!((await deps.isMenuStore?.(order.storeId)) ?? false)) {
      throw badRequest('IOOS reject is only valid on a restaurant (menu) store', {
        code: 'IOOS_NOT_MENU_STORE',
      });
    }
    assertProductsOnOrder(order, productIds);
  }

  if (productIds && deps.markProductsUnlisted) {
    try {
      await deps.markProductsUnlisted(order.storeId, productIds);
    } catch {
      /* the cancel is the point; the catalog write is cosmetic and retryable */
    }
  }

  return cancelOrder(orderId, actorId, deps, {
    code: 'OTHER',
    reason: merchantRejectReason(code, opts.reason),
  });
}

/**
 * Not a transition — the status stays put — but open boards still have to hear
 * about it. The monolith reaction mirrors ops sockets for same-status fires.
 */
async function fireSameStatusChange(order: Order | null, deps: OrderServiceDeps): Promise<void> {
  if (!order || !deps.onStatusChange) return;
  try {
    await deps.onStatusChange(order, order.status);
  } catch {
    // realtime must not roll back the park/deny
  }
}

/**
 * Park a buyer cancel until the restaurant answers (Zomato MAC), Mode F only.
 * The order is left exactly as it was — the caller returns the order with
 * `mac: 'PENDING'`, not a cancellation.
 */
export async function requestMerchantCancel(
  orderId: string,
  reason: string,
  actorId: string,
  deps: OrderServiceDeps = {},
): Promise<Order | null> {
  await saveMacPending(orderId, reason, deps.noteKv);
  const order = await repo.findOrderById(orderId);
  if (order) {
    await repo.recordOrderEvent(orderId, order.status, actorId, 'Buyer requested cancellation');
  }
  await fireSameStatusChange(order, deps);
  return order;
}

/** Answer a parked cancel. `confirm` runs the real cancel (refund included). */
export async function decideMerchantCancel(
  orderId: string,
  actorId: string,
  decision: 'confirm' | 'deny',
  deps: OrderServiceDeps = {},
): Promise<CancelOrderResult | Order> {
  const order = await repo.findOrderById(orderId);
  if (!order) throw notFound('Order');
  const pending = await readMacPending(orderId, deps.noteKv);
  if (pending === null) throw notFound('Cancel request');

  await clearMacPending(orderId, deps.noteKv);
  if (decision === 'deny') {
    await repo.recordOrderEvent(orderId, order.status, actorId, 'Merchant refused the cancellation');
    const denied = (await repo.findOrderById(orderId)) ?? order;
    await fireSameStatusChange(denied, deps);
    return denied;
  }
  return cancelOrder(orderId, actorId, deps, {
    code: 'OTHER',
    reason: pending.trim() ? `Merchant agreed cancel: ${pending}` : 'Merchant agreed cancel',
  });
}

/**
 * Cancel orders the store never accepted (ORDER_STATE_MACHINE.md acceptance
 * SLA). Runs off the sweeping timer — never on a request path — so a full
 * backlog costs tick duration, not latency.
 */
export async function expireUnacceptedOrders(deps: OrderServiceDeps = {}): Promise<number> {
  const cutoff = (deps.now?.() ?? new Date()).getTime() - ACCEPT_TIMEOUT_MS;
  const ids = await repo.listUnacceptedOrderIds(new Date(cutoff), ACCEPT_SWEEP_BATCH);
  let expired = 0;
  for (const id of ids) {
    try {
      // Mode Q auto-accepts, so a dark store never has an order waiting here. The
      // seam is optional: without it the sweep keeps cancelling (test seam).
      if (deps.isMenuStore) {
        const order = await repo.findOrderById(id);
        if (order && !(await deps.isMenuStore(order.storeId))) continue;
      }
      await cancelOrder(id, SYSTEM_ACCEPT_TIMEOUT_ACTOR, deps, {
        code: 'TOO_SLOW',
        reason: 'Store did not accept within 90s',
      });
      expired += 1;
    } catch {
      /* cancelled or refunded concurrently — the next tick picks up the rest */
    }
  }
  return expired;
}

/**
 * Stage 10 lite: cancel order + optional ledger refund (flag auto_refund_on_cancel).
 * Final status often REFUNDED when payment was CONFIRMED.
 * Stage 29–31: optional cancel reason text + structured code (Redis).
 */
export async function cancelOrder(
  orderId: string,
  actorId: string,
  deps: OrderServiceDeps = {},
  opts: { reason?: string; code?: string; refundAuthorization?: { actorRole: string; caseId?: string } } = {},
): Promise<CancelOrderResult> {
  const order = await repo.findOrderById(orderId);
  if (!order) throw notFound('Order');
  if (!canTransition(order.status, 'CANCELLED')) {
    throw conflict(`Cannot cancel from status ${order.status}`, {
      code: 'CANCEL_INVALID_STATUS',
      status: order.status,
    });
  }

  let cancelMeta: CancelReasonMeta | null;
  try {
    cancelMeta = normalizeCancelMeta({ reason: opts.reason, code: opts.code });
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'invalid cancel reason';
    if (msg.includes('invalid cancel code')) {
      throw badRequest(msg, { code: 'INVALID_CANCEL_CODE' });
    }
    throw badRequest(`cancel reason must be ≤ ${MAX_CANCEL_REASON_LEN} characters`, {
      maxLength: MAX_CANCEL_REASON_LEN,
    });
  }

  let refund: OrderRefundMeta | null = null;
  const depsWithCapture: OrderServiceDeps = {
    ...deps,
    onOrderCancelled: deps.onOrderCancelled
      ? async (oid, aid, authorization) => {
          const r = await deps.onOrderCancelled!(oid, aid, authorization);
          refund = r;
          return r;
        }
      : undefined,
  };

  const updated = await transitionOrder(orderId, 'CANCELLED', actorId, depsWithCapture, {
    note: cancelMeta ? (formatCancelReason(cancelMeta) ?? undefined) : undefined,
    refundAuthorization: opts.refundAuthorization,
  });
  if (!updated) throw notFound('Order');
  // Refund path may have advanced CANCELLED → REFUNDED
  const final = (await repo.findOrderById(orderId)) ?? updated;

  // COD reconciliation (W9): if cash was collected before cancellation, the
  // money is already in hand but the order is dead — the rider must return it.
  // Mark the COD status as RECONCILIATION_REQUIRED so ops can see and settle
  // the obligation. The collected amount is preserved (never erased).
  // Re-read the order to pick up any collection that raced with this cancel.
  const freshOrder = await repo.findOrderById(orderId);
  if (freshOrder && (freshOrder.codCollectedPaisa ?? 0) > 0) {
    try {
      await repo.updateCod(orderId, { status: 'RECONCILIATION_REQUIRED' });
    } catch {
      /* best-effort — the collected amount is still on the row */
    }
  }

  if (cancelMeta) {
    try {
      await saveCancelMeta(orderId, cancelMeta, noteStore(deps));
    } catch {
      /* order already cancelled */
    }
  }

  return {
    ...final,
    refund,
    cancelReason: formatCancelReason(cancelMeta),
    cancelCode: cancelMeta?.code ?? null,
  };
}
