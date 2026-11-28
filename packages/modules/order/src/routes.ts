import { Router } from 'express';
import express from 'express';
import { validate } from '@faltu/utils/validate';
import { requireAuth, requireRole } from '@faltu/utils/auth';
import type { AuthPayload } from '@faltu/utils/auth';
import { asyncHandler, badRequest, conflict, forbidden, notFound } from '@faltu/utils/error';
import { prisma } from '@faltu/db';
import * as service from './service.js';
import * as repo from './repository.js';
import { cxReply } from './cx.js';
import {
  canAccessOrderSecure,
  canListStoreOrdersSecure,
  canRequestTransition,
  listsStoreOrders,
  listsAllOrders,
  riderOwnsAssignment,
  canUpdatePicklist,
  pickFloorBlocked,
  kitchenFloorBlocked,
  reattemptBlocked,
} from './access.js';
import {
  createOrderSchema,
  updateStatusSchema,
  addItemsSchema,
  requestReturnSchema,
  rateOrderSchema,
  cancelOrderSchema,
  merchantRejectSchema,
  pickupHandoverIssueSchema,
  macDecisionSchema,
  updateDeliveryNoteSchema,
  addTipExtraSchema,
  substituteSchema,
  cxSchema,
  returnPhotoSchema,
  deliveryProofSchema,
  codCollectSchema,
} from './validators.js';
import { isValidStatus, canTransition } from './state-machine.js';
import { createHash } from 'node:crypto';
import { getDeliveryProof, requestDeliveryOtp, submitDeliveryProof, toPublicDeliveryProof } from './proof.js';
import { decodeProofImage } from './proof-evidence.js';
import type { DeliveryOtpNotice } from './proof.js';
import { collectCod, failCod, getCod, getCodCollectionAttempt } from './cod.js';
import type { OrderServiceDeps } from './service.js';
export type OrderRouteDeps = OrderServiceDeps & {
  /** Prepaid order creation is allowed only with an explicitly configured online PSP. */
  prepaidCheckoutEnabled?: () => boolean;
  /** Authoritative store-city/serviceability and fee quote, injected by the monolith. */
  resolveDirectOrderPricing?: (
    storeId: string,
    delivery: { lat?: number; lng?: number },
  ) => Promise<{
    citySlug: string;
    deliveryFeePaisa: number;
    freeDeliveryAbovePaisa: number;
    surgeMultiplier: number;
    surgeFeePaisa: number;
  }>;
  /** ROADMAP 150: per-actor policy enforcer (role matrix); nil → legacy access only. */
  enforce?: (user: AuthPayload) => (resource: string, action: string) => boolean;
  /**
   * Support cancel preflight: validates an OPEN/RESOLVED refund-intent case
   * when a confirmed payment will be auto-refunded. Required for support-role
   * cancellation and injected by the monolith composition root.
   */
  assertSupportCancellationRefundAllowed?: (
    orderId: string,
    actorId: string,
    caseId?: string,
  ) => Promise<void>;
  /**
   * Delivery-transition guard for `role=rider`: resolve the rider currently
   * assigned to `orderId` (null when unassigned). Without this a rider could
   * transition any order of their store (invariant: rider acts only on own
   * assignment). Injected at the composition root (order must not import dispatch).
   */
  assignedRiderOf?: (orderId: string) => Promise<string | null>;
  /** Order-create idempotency (architecture §9.2): `Idempotency-Key` → orderId, 24h TTL. */
  idempotencyKv?: {
    get: (key: string) => Promise<string | null>;
    setNx: (key: string, orderId: string, ttlSec: number) => Promise<boolean>;
    /** Overwrite an already-claimed key (winner writes the real orderId). */
    set?: (key: string, orderId: string, ttlSec: number) => Promise<void>;
  };
  /** Phase 4: buyer OTP delivery for proof-of-delivery. */
  notifyDeliveryOtp?: (notice: DeliveryOtpNotice) => Promise<void>;
  /** P0: server-side evidence storage for delivery proof photos. */
  uploadProofEvidence?: (input: { orderId: string; bytes: Buffer; contentType?: string }) => Promise<{ url: string; id: string }>;
  resolveProofEvidence?: (id: string) => Promise<{ orderId: string } | null>;
  /** Read private evidence only after the order ACL has been checked. */
  readProofEvidence?: (id: string) => Promise<{ orderId: string; bytes: Buffer | Uint8Array; contentType: string } | null>;
};

/** Roles allowed to refuse an order or answer a parked buyer cancel. */
const MERCHANT_ROLES = ['kitchen', 'partner', 'manager', 'admin'];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
/**
 * `?storeIds=a,b` — the partner's selected outlets. Only well-formed uuids
 * survive; the list is still narrowed to the outlets the caller owns.
 */
function requestedOutletIds(raw: unknown): string[] | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const ids = raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => UUID_RE.test(s));
  return ids.length ? ids : null;
}

/** Query → list filter. Exported for versioned handler forks (API_VERSIONING.md). */
export function listFilter(req: { query: Record<string, unknown> }): {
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
  exactTotalPaisa?: number;
  storeId?: string;
  since?: string;
  until?: string;
  statusPrefix?: string;
  updatedSince?: string;
  updatedUntil?: string;
  storeIdPrefix?: string;
  buyerIdPrefix?: string;
  statusSuffix?: string;
  storeIdSuffix?: string;
  buyerIdSuffix?: string;
  excludeStatus?: string;
  excludeStatusPrefix?: string;
  excludeStatusSuffix?: string;
  excludeBuyerIdPrefix?: string;
  excludeBuyerIdSuffix?: string;
  excludeStatusContains?: string;
  storeIdContains?: string;
  buyerIdContains?: string;
  statusContains?: string;
  excludeStoreIdContains?: string;
  excludeStoreId?: string;
  excludeStoreIdPrefix?: string;
  excludeStoreIdSuffix?: string;
  excludeBuyerIdContains?: string;
  excludeBuyerId?: string;
} {
  const out: {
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
  exactTotalPaisa?: number;
    storeId?: string;
    since?: string;
    until?: string;
    statusPrefix?: string;
    updatedSince?: string;
    updatedUntil?: string;
    storeIdPrefix?: string;
    buyerIdPrefix?: string;
    statusSuffix?: string;
    storeIdSuffix?: string;
    buyerIdSuffix?: string;
    excludeStatus?: string;
    excludeStatusPrefix?: string;
  excludeStatusSuffix?: string;
  excludeBuyerIdPrefix?: string;
  excludeBuyerIdSuffix?: string;
  excludeStatusContains?: string;
  storeIdContains?: string;
  buyerIdContains?: string;
  statusContains?: string;
  excludeStoreIdContains?: string;
  excludeStoreId?: string;
  excludeStoreIdPrefix?: string;
  excludeStoreIdSuffix?: string;
  excludeBuyerIdContains?: string;
  excludeBuyerId?: string;
  } = {};
  const raw = req.query['status'];
  if (raw !== undefined && raw !== '') {
    const status = String(raw);
    if (!isValidStatus(status)) {
      throw badRequest(`Invalid status filter: ${status}`);
    }
    out.status = status;
  }
  // Stage 52: optional limit
  if (req.query['limit'] !== undefined && req.query['limit'] !== '') {
    const n = Number(req.query['limit']);
    if (!Number.isInteger(n) || n < 1 || n > 200) {
      throw badRequest('limit must be an integer 1–200');
    }
    out.limit = n;
  }
  // Stage 58: optional offset skip
  if (req.query['offset'] !== undefined && req.query['offset'] !== '') {
    const n = Number(req.query['offset']);
    if (!Number.isInteger(n) || n < 0 || n > 10_000) {
      throw badRequest('offset must be an integer 0–10000');
    }
    out.offset = n;
  }
  // Stage 87/139: optional sort
  if (req.query['sort'] !== undefined && req.query['sort'] !== '') {
    const s = String(req.query['sort']);
    if (
      s !== 'created_asc' &&
      s !== 'created_desc' &&
      s !== 'total_asc' &&
      s !== 'total_desc' &&
      s !== 'updated_asc' &&
      s !== 'updated_desc' &&
      s !== 'status_asc' &&
      s !== 'status_desc' &&
      s !== 'buyerId_asc' &&
      s !== 'buyerId_desc' &&
      s !== 'storeId_asc' &&
      s !== 'storeId_desc'
    ) {
      throw badRequest(
        'sort must be created_asc, created_desc, total_asc, total_desc, updated_asc, updated_desc, status_asc, status_desc, buyerId_asc, buyerId_desc, storeId_asc, or storeId_desc',
      );
    }
    out.sort = s;
  }
  // Stage 93: total bounds
  if (req.query['minTotalPaisa'] !== undefined && req.query['minTotalPaisa'] !== '') {
    const n = Number(req.query['minTotalPaisa']);
    if (!Number.isInteger(n) || n < 0) {
      throw badRequest('minTotalPaisa must be a non-negative integer');
    }
    out.minTotalPaisa = n;
  }
  if (req.query['maxTotalPaisa'] !== undefined && req.query['maxTotalPaisa'] !== '') {
    const n = Number(req.query['maxTotalPaisa']);
    if (!Number.isInteger(n) || n < 0) {
      throw badRequest('maxTotalPaisa must be a non-negative integer');
    }
    out.maxTotalPaisa = n;
  }
  // Stage 531
  if (req.query['exactTotalPaisa'] !== undefined && req.query['exactTotalPaisa'] !== '') {
    const n = Number(req.query['exactTotalPaisa']);
    if (!Number.isInteger(n) || n < 0) throw badRequest('exactTotalPaisa must be a non-negative integer');
    out.exactTotalPaisa = n;
  }
  if (
    out.minTotalPaisa !== undefined &&
    out.maxTotalPaisa !== undefined &&
    out.minTotalPaisa > out.maxTotalPaisa
  ) {
    throw badRequest('minTotalPaisa must be ≤ maxTotalPaisa');
  }
  // Stage 103: storeId (admin/support list only — applied when buyerId scope is null)
  if (req.query['storeId'] !== undefined && req.query['storeId'] !== '') {
    const sid = String(req.query['storeId']);
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        sid,
      )
    ) {
      throw badRequest('storeId must be a UUID');
    }
    out.storeId = sid;
  }
  // Stage 124: createdAt window
  if (req.query['since'] !== undefined && req.query['since'] !== '') {
    const d = new Date(String(req.query['since']));
    if (Number.isNaN(d.getTime())) throw badRequest('since must be a valid ISO date-time');
    out.since = d.toISOString();
  }
  if (req.query['until'] !== undefined && req.query['until'] !== '') {
    const d = new Date(String(req.query['until']));
    if (Number.isNaN(d.getTime())) throw badRequest('until must be a valid ISO date-time');
    out.until = d.toISOString();
  }
  // Stage 149: statusPrefix when exact status not set
  if (
    !out.status &&
    req.query['statusPrefix'] !== undefined &&
    req.query['statusPrefix'] !== ''
  ) {
    out.statusPrefix = String(req.query['statusPrefix']).slice(0, 32);
  }
  // Stage 171: updatedAt window
  if (req.query['updatedSince'] !== undefined && req.query['updatedSince'] !== '') {
    const d = new Date(String(req.query['updatedSince']));
    if (Number.isNaN(d.getTime())) throw badRequest('updatedSince must be a valid ISO date-time');
    out.updatedSince = d.toISOString();
  }
  if (req.query['updatedUntil'] !== undefined && req.query['updatedUntil'] !== '') {
    const d = new Date(String(req.query['updatedUntil']));
    if (Number.isNaN(d.getTime())) throw badRequest('updatedUntil must be a valid ISO date-time');
    out.updatedUntil = d.toISOString();
  }
  // Stage 191: storeIdPrefix when storeId not set
  if (
    !out.storeId &&
    req.query['storeIdPrefix'] !== undefined &&
    req.query['storeIdPrefix'] !== ''
  ) {
    out.storeIdPrefix = String(req.query['storeIdPrefix']).slice(0, 64);
  }
  // Stage 211: buyerIdPrefix (admin all-list applies when buyer scope null)
  if (
    req.query['buyerIdPrefix'] !== undefined &&
    req.query['buyerIdPrefix'] !== ''
  ) {
    out.buyerIdPrefix = String(req.query['buyerIdPrefix']).slice(0, 64);
  }
  // Stage 221
  if (
    !out.status &&
    !out.statusPrefix &&
    req.query['statusSuffix'] !== undefined &&
    req.query['statusSuffix'] !== ''
  ) {
    out.statusSuffix = String(req.query['statusSuffix']).slice(0, 32);
  }
  // Stage 231
  if (
    !out.storeId &&
    !out.storeIdPrefix &&
    req.query['storeIdSuffix'] !== undefined &&
    req.query['storeIdSuffix'] !== ''
  ) {
    out.storeIdSuffix = String(req.query['storeIdSuffix']).slice(0, 64);
  }
  // Stage 241
  if (
    !out.buyerIdPrefix &&
    req.query['buyerIdSuffix'] !== undefined &&
    req.query['buyerIdSuffix'] !== ''
  ) {
    out.buyerIdSuffix = String(req.query['buyerIdSuffix']).slice(0, 64);
  }
  // Stage 251
  if (
    !out.status &&
    req.query['excludeStatus'] !== undefined &&
    req.query['excludeStatus'] !== ''
  ) {
    const s = String(req.query['excludeStatus']);
    if (!isValidStatus(s)) throw badRequest(`Invalid excludeStatus: ${s}`);
    out.excludeStatus = s;
  }
  // Stage 291
  if (
    !out.status &&
    !out.excludeStatus &&
    req.query['excludeStatusPrefix'] !== undefined &&
    req.query['excludeStatusPrefix'] !== ''
  ) {
    out.excludeStatusPrefix = String(req.query['excludeStatusPrefix']).slice(0, 64);
  }
  // Stage 311
  if (
    !out.status &&
    !out.excludeStatus &&
    !out.excludeStatusPrefix &&
    req.query['excludeStatusSuffix'] !== undefined &&
    req.query['excludeStatusSuffix'] !== ''
  ) {
    out.excludeStatusSuffix = String(req.query['excludeStatusSuffix']).slice(0, 64);
  }
  // Stage 331
  if (
    !out.buyerIdPrefix &&
    !out.buyerIdSuffix &&
    req.query['excludeBuyerIdPrefix'] !== undefined &&
    req.query['excludeBuyerIdPrefix'] !== ''
  ) {
    out.excludeBuyerIdPrefix = String(req.query['excludeBuyerIdPrefix']).slice(0, 64);
  }
  // Stage 351
  if (
    !out.buyerIdPrefix &&
    !out.buyerIdSuffix &&
    !out.excludeBuyerIdPrefix &&
    req.query['excludeBuyerIdSuffix'] !== undefined &&
    req.query['excludeBuyerIdSuffix'] !== ''
  ) {
    out.excludeBuyerIdSuffix = String(req.query['excludeBuyerIdSuffix']).slice(0, 64);
  }
  // Stage 371
  if (
    !out.status &&
    !out.excludeStatus &&
    !out.excludeStatusPrefix &&
    !out.excludeStatusSuffix &&
    req.query['excludeStatusContains'] !== undefined &&
    req.query['excludeStatusContains'] !== ''
  ) {
    out.excludeStatusContains = String(req.query['excludeStatusContains']).slice(0, 64);
  }
  // Stage 431/441/450
  if (
    !out.storeId &&
    !out.storeIdPrefix &&
    !out.storeIdSuffix &&
    req.query['storeIdContains'] !== undefined &&
    req.query['storeIdContains'] !== ''
  ) {
    out.storeIdContains = String(req.query['storeIdContains']).slice(0, 64);
  }
  if (
    !out.buyerIdPrefix &&
    !out.buyerIdSuffix &&
    !out.excludeBuyerIdPrefix &&
    !out.excludeBuyerIdSuffix &&
    req.query['buyerIdContains'] !== undefined &&
    req.query['buyerIdContains'] !== ''
  ) {
    out.buyerIdContains = String(req.query['buyerIdContains']).slice(0, 64);
  }
  if (
    !out.status &&
    !out.statusPrefix &&
    !out.statusSuffix &&
    !out.excludeStatus &&
    !out.excludeStatusPrefix &&
    !out.excludeStatusSuffix &&
    !out.excludeStatusContains &&
    req.query['statusContains'] !== undefined &&
    req.query['statusContains'] !== ''
  ) {
    out.statusContains = String(req.query['statusContains']).slice(0, 64);
  }
  // Stage 451/461
  if (
    !out.storeId &&
    !out.storeIdPrefix &&
    !out.storeIdSuffix &&
    !out.storeIdContains &&
    req.query['excludeStoreIdContains'] !== undefined &&
    req.query['excludeStoreIdContains'] !== ''
  ) {
    out.excludeStoreIdContains = String(req.query['excludeStoreIdContains']).slice(0, 64);
  }
  // Stage 511/513/514
  if (
    !out.storeId &&
    !out.storeIdPrefix &&
    !out.storeIdSuffix &&
    !out.storeIdContains &&
    !out.excludeStoreIdContains &&
    req.query['excludeStoreId'] !== undefined &&
    req.query['excludeStoreId'] !== ''
  ) {
    out.excludeStoreId = String(req.query['excludeStoreId']).slice(0, 64);
  }
  if (
    !out.storeId &&
    !out.excludeStoreId &&
    !out.storeIdPrefix &&
    req.query['excludeStoreIdPrefix'] !== undefined &&
    req.query['excludeStoreIdPrefix'] !== ''
  ) {
    out.excludeStoreIdPrefix = String(req.query['excludeStoreIdPrefix']).slice(0, 64);
  }
  if (
    !out.storeId &&
    !out.excludeStoreId &&
    !out.storeIdPrefix &&
    !out.excludeStoreIdPrefix &&
    !out.storeIdSuffix &&
    req.query['excludeStoreIdSuffix'] !== undefined &&
    req.query['excludeStoreIdSuffix'] !== ''
  ) {
    out.excludeStoreIdSuffix = String(req.query['excludeStoreIdSuffix']).slice(0, 64);
  }
  if (
    !out.buyerIdPrefix &&
    !out.buyerIdSuffix &&
    !out.buyerIdContains &&
    !out.excludeBuyerIdPrefix &&
    !out.excludeBuyerIdSuffix &&
    req.query['excludeBuyerIdContains'] !== undefined &&
    req.query['excludeBuyerIdContains'] !== ''
  ) {
    out.excludeBuyerIdContains = String(req.query['excludeBuyerIdContains']).slice(0, 64);
  }
  // Stage 512
  if (
    !out.buyerIdPrefix &&
    !out.buyerIdSuffix &&
    !out.buyerIdContains &&
    !out.excludeBuyerIdContains &&
    !out.excludeBuyerIdPrefix &&
    !out.excludeBuyerIdSuffix &&
    req.query['excludeBuyerId'] !== undefined &&
    req.query['excludeBuyerId'] !== ''
  ) {
    out.excludeBuyerId = String(req.query['excludeBuyerId']).slice(0, 64);
  }
  return out;
}

const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/;

/** Poll a durable claim until the winner commits an orderId (or timeout). */
async function awaitDurableOrderWinner(
  buyerId: string,
  key: string,
  payloadHash: string,
): Promise<{ id: string; buyerId: string } | null> {
  for (let i = 0; i < 20; i++) {
    const row = await repo.findOrderCreationIdempotency(buyerId, key);
    if (row && row.payloadHash !== payloadHash) {
      throw conflict('Idempotency-Key reused with a different payload', {
        code: 'IDEMPOTENCY_KEY_CONFLICT',
        idempotencyKey: key,
      });
    }
    if (row?.orderId) {
      const order = await service.getOrder(row.orderId);
      if (order && order.buyerId === buyerId) return order;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  return null;
}

/** Canonical payload fingerprint for order creation (money boundary). */
export function canonicalOrderPayloadHash(input: unknown): string {
  const i = (input ?? {}) as Record<string, unknown>;
  const items = Array.isArray(i.items)
    ? (i.items as Record<string, unknown>[])
        .map((it) => ({
          productId: it.productId,
          quantity: it.quantity,
          customizations: Array.isArray(it.customizations) ? it.customizations : [],
        }))
        .sort((a, b) =>
          String(a.productId).localeCompare(String(b.productId)) || (a.quantity as number) - (b.quantity as number),
        )
    : [];
  const canonical = {
    storeId: i.storeId,
    items,
    deliveryFeePaisa: i.deliveryFeePaisa ?? 0,
    freeDeliveryAbovePaisa: i.freeDeliveryAbovePaisa ?? 0,
    discountPaisa: i.discountPaisa ?? 0,
    discountPercent: i.discountPercent ?? 0,
    promoCode: i.promoCode ?? null,
    tipPaisa: i.tipPaisa ?? 0,
    paymentMethod: i.paymentMethod ?? null,
    deliveryLat: i.deliveryLat ?? null,
    deliveryLng: i.deliveryLng ?? null,
    deliveryAddress: i.deliveryAddress ?? null,
    cookingInstructions: i.cookingInstructions ?? null,
    noCutlery: i.noCutlery ?? false,
    surgeMultiplier: i.surgeMultiplier ?? 1,
    surgeFeePaisa: i.surgeFeePaisa ?? 0,
  };
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}
/** Idempotent order create (architecture §9.2): same key + same buyer → return
 * the already-created order, else null. Exported for tests. */
export async function resolveIdempotentOrder(
  key: string,
  kv: { get: (key: string) => Promise<string | null> },
  getOrderById: (id: string) => Promise<{ id: string; buyerId: string } | null>,
  buyerId: string,
): Promise<{ id: string; buyerId: string } | null> {
  const existingId = await kv.get(key);
  if (!existingId) return null;
  const existing = await getOrderById(existingId);
  return existing && existing.buyerId === buyerId ? existing : null;
}

export function createOrderRoutes(deps: OrderRouteDeps = {}): ReturnType<typeof Router> {
  // Name must stay `orderRoutes.*` for docs/scripts/check-api-contract.mjs markers.
  const orderRoutes: ReturnType<typeof Router> = Router();

  /**
   * Phase 4 — proof/COD access: rider must own the active assignment; ops
   * (admin/support/manager) may act for reconciliation. Buyers are not allowed.
   */
  const assertRiderOrOps = async (user: AuthPayload, orderId: string): Promise<void> => {
    const existing = await service.getOrder(orderId);
    // Riders own their active assignment (asserted below) — not store claims.
    if (!existing || (user.role !== 'rider' && !(await canAccessOrderSecure(user, existing, deps.enforce?.(user))))) throw notFound('Order');
    if (user.role === 'rider') {
      if (!deps.assignedRiderOf) throw forbidden('Rider assignment check not configured');
      const assigned = await deps.assignedRiderOf(orderId);
      if (!riderOwnsAssignment(user, assigned)) throw forbidden('Not your delivery');
      return;
    }
    if (user.role !== 'admin' && user.role !== 'support' && user.role !== 'manager') {
      throw forbidden('Not allowed');
    }
  };

  /** Substitution V2: ranked candidate suggestions (picker, before swapping). */
  orderRoutes.get(
    '/:id/substitute-candidates',
    requireAuth,
    requireRole('picker'),
    asyncHandler(async (req, res) => {
      const id = req.params['id'] as string;
      const productId = req.query['productId'] ? String(req.query['productId']) : undefined;
      if (!productId) throw badRequest('productId query required');
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      res.json(await service.suggestSubstituteCandidates(id, productId, user, deps));
    }),
  );

  /** Substitution V1: picker marks item out-of-stock, swaps in a same-category product. */
  orderRoutes.post(
    '/:id/substitute',
    requireAuth,
    requireRole('picker'),
    validate(substituteSchema),
    asyncHandler(async (req, res) => {
      const id = req.params['id'] as string;
      const body = substituteSchema.parse(req.body);
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      res.json(
        await service.substituteOrderItem(id, body.productId, body.substituteProductId, user, deps),
      );
    }),
  );

  /** B.5 — Autonomous CX agent: intent-classified chat reply (rules-first + optional LLM). */
  orderRoutes.post(
    '/cx',
    requireAuth,
    validate(cxSchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const body = cxSchema.parse(req.body);
      const order = await service.getOrder(body.orderId);
      if (!order || !(await canAccessOrderSecure(user, order, deps.enforce?.(user)))) throw notFound('Order');
      res.json(await cxReply(body.orderId, body.query, { llm: deps.cxLlm }));
    }),
  );

  orderRoutes.post('/', requireAuth, validate(createOrderSchema), asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const input = { ...req.body, buyerId: user.sub };
    // A privileged operational identity must not create an unowned buyer order.
    if (user.role !== 'buyer' && user.role !== 'admin') {
      throw forbidden('Only buyers and administrators can create orders');
    }
    const idemKey =
      req.headers['idempotency-key'] ??
      req.headers['x-idempotency-key'];
    const isProduction = process.env['NODE_ENV'] === 'production';
    const missingPin = input.deliveryLat == null || input.deliveryLng == null;
    // Reject incomplete coordinates before claiming a durable request key.
    if ((input.deliveryLat == null) !== (input.deliveryLng == null) ||
        (isProduction && missingPin)) {
      throw badRequest('A complete delivery pin is required for checkout', {
        code: 'PIN_REQUIRED',
      });
    }
    if (isProduction && idemKey === undefined) {
      throw badRequest('Idempotency-Key is required for live order creation', {
        code: 'IDEMPOTENCY_KEY_REQUIRED',
      });
    }
    // Production must never silently create zero-fee or unserviceable orders
    // when the composition root accidentally omits the pricing dependency.
    if (isProduction && !deps.resolveDirectOrderPricing) {
      throw conflict('Direct-order checkout policy is not configured', {
        code: 'DIRECT_ORDER_PRICING_UNAVAILABLE',
      });
    }
    // Direct POST /orders also creates stock reservations. Default prepaid
    // cannot silently bypass the cart/payment gateway availability gate.
    if ((input.paymentMethod ?? 'PREPAID') === 'PREPAID' && deps.prepaidCheckoutEnabled?.() !== true) {
      throw conflict('Online payments are temporarily unavailable; choose Cash on Delivery', {
        code: 'ONLINE_PAYMENT_UNAVAILABLE',
      });
    }
    // Durable order-creation idempotency (P0): the (buyerId, key) unique
    // index in Postgres is the authority; Redis is no longer on this path.
    // X-Idempotency-Key accepted as legacy alias (architecture §12.1).
    let claimedKey: string | null = null;
    let claimId: string | null = null;
    let payloadHash: string | null = null;
    if (idemKey !== undefined) {
      const key = String(idemKey);
      if (!IDEMPOTENCY_KEY_RE.test(key)) {
        throw badRequest('Idempotency-Key must be 8–128 chars of [A-Za-z0-9._:-]');
      }
      claimedKey = key;
      payloadHash = canonicalOrderPayloadHash(input);
      // Reclaim a stale in-flight claim left by a crashed request.
      claimId = await repo.reclaimStaleOrderCreationIdempotency(user.sub, key, 30_000, payloadHash);
      if (!claimId) {
        const existing = await repo.findOrderCreationIdempotency(user.sub, key);
        if (existing) {
          if (existing.payloadHash !== payloadHash) {
            throw conflict('Idempotency-Key reused with a different payload', {
              code: 'IDEMPOTENCY_KEY_CONFLICT',
              idempotencyKey: key,
            });
          }
          if (existing.orderId) {
            const order = await service.getOrder(existing.orderId);
            if (order && order.buyerId === user.sub) {
              res.status(200).json(order);
              return;
            }
          }
          // In flight (or just committed) — wait briefly for the winner.
          const winner = await awaitDurableOrderWinner(user.sub, key, payloadHash);
          if (winner) {
            res.status(200).json(winner);
            return;
          }
          throw conflict('Concurrent same-key create still in flight — retry', {
            code: 'IDEMPOTENCY_IN_FLIGHT',
          });
        }
        const claim = await repo.claimOrderCreationIdempotency(user.sub, key, payloadHash);
        if (!claim.claimed) {
          // Lost the race — treat the winner's row like an existing record.
          const row = claim.record;
          if (row.payloadHash !== payloadHash) {
            throw conflict('Idempotency-Key reused with a different payload', {
              code: 'IDEMPOTENCY_KEY_CONFLICT',
              idempotencyKey: key,
            });
          }
          if (row.orderId) {
            const order = await service.getOrder(row.orderId);
            if (order && order.buyerId === user.sub) {
              res.status(200).json(order);
              return;
            }
          }
          const winner = await awaitDurableOrderWinner(user.sub, key, payloadHash);
          if (winner) {
            res.status(200).json(winner);
            return;
          }
          throw conflict('Concurrent same-key create still in flight — retry', {
            code: 'IDEMPOTENCY_IN_FLIGHT',
          });
        }
        claimId = claim.record.id;
      }
    }

    let order;
    let orderCreationStarted = false;
    try {
      // Price and authorize the selected store/pin BEFORE any HARD stock move.
      // Never accept fee, surge, city or promo amounts from the request body.
      let pricedInput = input;
      if (deps.resolveDirectOrderPricing) {
        const pricing = await deps.resolveDirectOrderPricing(input.storeId, {
          lat: input.deliveryLat,
          lng: input.deliveryLng,
        });
        pricedInput = { ...input, ...pricing };
      }
      orderCreationStarted = true;
      // The Order INSERT and buyer/key pointer must commit in ONE transaction.
      // Calling commitOrderCreationIdempotency after INSERT loses this property.
      order = claimedKey && payloadHash && claimId
        ? await service.createOrder(pricedInput, deps, undefined, { key: claimedKey, payloadHash, claimId })
        : await service.createOrder(pricedInput, deps);
    } catch (err) {
      // Only pre-creation policy/pricing failures are safe to free immediately.
      // Once stock/order work starts, a failed response can hide a COMMIT;
      // preserve the original key for recovery, never blindly release stock.
      if (claimedKey && claimId && !orderCreationStarted) {
        try {
          await repo.releaseOrderCreationIdempotency(user.sub, claimedKey, claimId);
        } catch {
          /* best-effort; stale claim reclaims after 30s */
        }
      }
      throw err;
    }
    res.status(201).json(order);
  }));

  orderRoutes.get('/:id/events', requireAuth, asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const id = req.params['id'] as string;
    const order = await service.getOrder(id);
    if (!order || !(await canAccessOrderSecure(user, order, deps.enforce?.(user)))) throw notFound('Order');
    // Stage 74: optional ?limit=
    let limit: number | undefined;
    if (req.query['limit'] !== undefined && req.query['limit'] !== '') {
      const n = Number(req.query['limit']);
      if (!Number.isInteger(n) || n < 1 || n > 200) {
        throw badRequest('limit must be an integer 1–200');
      }
      limit = n;
    }
    // Stage 89: optional ?offset=
    let offset: number | undefined;
    if (req.query['offset'] !== undefined && req.query['offset'] !== '') {
      const n = Number(req.query['offset']);
      if (!Number.isInteger(n) || n < 0 || n > 10_000) {
        throw badRequest('offset must be an integer 0–10000');
      }
      offset = n;
    }
    const events = await service.listOrderEvents(id, { limit, offset });
    res.json(events);
  }));

  /** Stage 12–13: status + events + action flags + ETA. Stage 17: rating. */
  orderRoutes.get(
    '/:id/timeline',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      // Stage 112: optional ?eventsLimit=
      let eventsLimit: number | undefined;
      if (req.query['eventsLimit'] !== undefined && req.query['eventsLimit'] !== '') {
        const n = Number(req.query['eventsLimit']);
        if (!Number.isInteger(n) || n < 1 || n > 200) {
          throw badRequest('eventsLimit must be an integer 1–200');
        }
        eventsLimit = n;
      }
      res.json(await service.getOrderTimeline(id, user, deps, { eventsLimit }));
    }),
  );

  /**
   * Live customer ETA — poll-friendly. The number says where it came from:
   * `basis` 'rider-position' (computed from the rider's live fix) or 'sla'
   * (status estimate), `mode` how the travel time was computed.
   */
  orderRoutes.get(
    '/:id/eta',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      res.json(await service.getOrderEta(id, user, deps));
    }),
  );

  /** Stage 17 lite: submit order rating (buyer, post-delivery, once). */
  orderRoutes.post(
    '/:id/rating',
    requireAuth,
    validate(rateOrderSchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      if (user.role !== 'buyer') {
        throw forbidden('Only the buyer may rate an order');
      }
      const body = req.body as { stars: number; comment?: string };
      const rating = await service.rateOrder(id, user.sub, body, deps);
      res.status(201).json(rating);
    }),
  );

  /** Stage 17 lite: read order rating. */
  orderRoutes.get(
    '/:id/rating',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      const rating = await service.getOrderRating(id, user, deps);
      if (!rating) throw notFound('Rating');
      res.json(rating);
    }),
  );

  /** Stage 37 lite: buyer deletes own rating (re-rate allowed after). */
  orderRoutes.delete(
    '/:id/rating',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      if (user.role !== 'buyer') {
        throw forbidden('Only the buyer may delete a rating');
      }
      res.json(await service.deleteOrderRating(id, user.sub, deps));
    }),
  );

  /** Stage 51 lite: buyer edits existing rating stars/comment. */
  orderRoutes.patch(
    '/:id/rating',
    requireAuth,
    validate(rateOrderSchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      if (user.role !== 'buyer') {
        throw forbidden('Only the buyer may edit a rating');
      }
      const body = req.body as { stars: number; comment?: string };
      res.json(await service.updateOrderRating(id, user.sub, body, deps));
    }),
  );

  /** Stage 33 lite: buyer edits delivery note pre-dispatch (empty clears). */
  orderRoutes.patch(
    '/:id/note',
    requireAuth,
    validate(updateDeliveryNoteSchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      if (user.role !== 'buyer') {
        throw forbidden('Only the buyer may edit the delivery note');
      }
      const body = req.body as { deliveryNote?: string; code?: string };
      const result = await service.updateDeliveryNote(
        id,
        user.sub,
        body.deliveryNote ?? '',
        deps,
        { code: body.code },
      );
      res.status(200).json(result);
    }),
  );

  /** Stage 40 lite: post-delivery tip add-on (Redis; no PSP recapture). */
  orderRoutes.post(
    '/:id/tip',
    requireAuth,
    validate(addTipExtraSchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      if (user.role !== 'buyer') {
        throw forbidden('Only the buyer may add a tip');
      }
      const body = req.body as { tipPaisa: number };
      const result = await service.addOrderTipExtra(id, user.sub, body.tipPaisa, deps);
      res.status(201).json(result);
    }),
  );

  /** Stage 55 lite: replace post-delivery tip amount. */
  orderRoutes.patch(
    '/:id/tip',
    requireAuth,
    validate(addTipExtraSchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      if (user.role !== 'buyer') {
        throw forbidden('Only the buyer may edit a tip');
      }
      const body = req.body as { tipPaisa: number };
      res.json(await service.updateOrderTipExtra(id, user.sub, body.tipPaisa, deps));
    }),
  );

  /** Stage 56 lite: remove post-delivery tip. */
  orderRoutes.delete(
    '/:id/tip',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      if (user.role !== 'buyer') {
        throw forbidden('Only the buyer may remove a tip');
      }
      res.json(await service.deleteOrderTipExtra(id, user.sub, deps));
    }),
  );

  /** Stage 4 lite: add items within 5 min of PAYMENT_CONFIRMED (buyer only). */
  orderRoutes.post(
    '/:id/items',
    requireAuth,
    validate(addItemsSchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      const existing = await service.getOrder(id);
      if (!existing) throw notFound('Order');
      if (user.role !== 'buyer' || existing.buyerId !== user.sub) {
        throw forbidden('Only the buyer may add items after checkout');
      }
      const idempotencyKey =
        req.header('Idempotency-Key') ??
        req.header('X-Idempotency-Key');
      if (!idempotencyKey || !IDEMPOTENCY_KEY_RE.test(idempotencyKey)) {
        throw badRequest('Idempotency-Key is required and must be 8–128 chars of [A-Za-z0-9._:-]', {
          code: 'INVALID_IDEMPOTENCY_KEY',
        });
      }
      const order = await service.addItemsToPaidOrder(
        id,
        (req.body as { items: { productId: string; quantity: number; customizations?: { name: string; value: string; pricePaisa?: number }[] }[] }).items,
        user.sub,
        idempotencyKey,
        deps,
      );
      res.status(200).json(order);
    }),
  );

  /** Stage 6 lite: buyer requests return within 24h of DELIVERED. */
  orderRoutes.post(
    '/:id/return',
    requireAuth,
    validate(requestReturnSchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      const existing = await service.getOrder(id);
      if (!existing) throw notFound('Order');
      if (user.role !== 'buyer' || existing.buyerId !== user.sub) {
        throw forbidden('Only the buyer may request a return');
      }
      const body = (req.body ?? {}) as {
        reason?: string;
        code?: string;
        evidence?: string[];
        photoUrl?: string;
      };
      const order = await service.requestReturn(id, user.sub, body.reason, deps, undefined, {
        code: body.code,
        evidence: body.evidence,
        photoUrl: body.photoUrl,
      });
      res.status(200).json(order);
    }),
  );

  /** Stage 6 lite: ops rejects a return request (REJECTED terminal). */

  /** Stage 6 lite: ops completes return (restock). Admin/support/partner/manager/rider. */
  orderRoutes.post(
    '/:id/return/complete',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      const existing = await service.getOrder(id);
      if (!existing || !(await canAccessOrderSecure(user, existing, deps.enforce?.(user)))) throw notFound('Order');
      if (!canRequestTransition(user, existing.status, 'RETURNED', existing)) {
        throw forbidden('Not allowed to complete return');
      }
      const order = await service.completeReturn(id, user.sub, deps);
      res.status(200).json(order);
    }),
  );

  /** D.1 lite: AI forensics verdict on a buyer-supplied return photo. */
  orderRoutes.post(
    '/:id/return/photo',
    requireAuth,
    validate(returnPhotoSchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      const existing = await service.getOrder(id);
      if (!existing || !(await canAccessOrderSecure(user, existing, deps.enforce?.(user)))) throw notFound('Order');
      // Schema already enforced by validate(returnPhotoSchema); body unused until vision ships.
      // ponytail: vision seam always undefined — inline until multimodal provider ships
      res.json({ verdict: 'unverifiable', confidence: 0, reason: 'no vision model' });
    }),
  );

  orderRoutes.get('/:id', requireAuth, asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const id = req.params['id'] as string;
    const order = await service.getOrder(id);
    if (!order || !(await canAccessOrderSecure(user, order, deps.enforce?.(user)))) throw notFound('Order');
    // Merchant-agreed cancel state is Redis, not a status (ADR-002/010) — so the
    // order shape stays stable and this field is PENDING or null.
    const mac = (await service.readMacPending(id, deps.noteKv)) !== null ? 'PENDING' : null;
    // Stage 111: optional ?includeEvents=true
    const raw = String(req.query['includeEvents'] ?? '').toLowerCase();
    if (raw === 'true' || raw === '1' || raw === 'yes') {
      const events = await service.listOrderEvents(id, { limit: 100 });
      res.json({ ...order, mac, events });
      return;
    }
    res.json({ ...order, mac });
  }));

  orderRoutes.get('/', requireAuth, asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const filter = listFilter(req as { query: Record<string, unknown> });
    const rawPagination = req.query['pagination'];
    if (rawPagination !== undefined && rawPagination !== 'cursor') {
      throw badRequest('pagination must be cursor when supplied');
    }
    const cursorMode = rawPagination === 'cursor';
    const rawCursor = req.query['cursor'];
    if (rawCursor !== undefined && (typeof rawCursor !== 'string' || !rawCursor)) {
      throw badRequest('cursor must be a non-empty order UUID');
    }
    if (rawCursor !== undefined && !cursorMode) {
      throw badRequest('cursor requires pagination=cursor');
    }
    if (cursorMode && !listsStoreOrders(user.role)) {
      throw badRequest('Cursor pagination is available only on store order queues');
    }
    if (cursorMode) {
      const unsupported = [
        'status', 'offset', 'sort', 'buyerId', 'storeId', 'since', 'until',
        'updatedSince', 'updatedUntil', 'statusPrefix', 'statusSuffix',
        'statusContains', 'minTotalPaisa', 'maxTotalPaisa', 'storeIdPrefix',
        'storeIdSuffix', 'storeIdContains', 'buyerIdPrefix', 'buyerIdSuffix',
        'buyerIdContains', 'excludeStatus', 'excludeStatusPrefix',
        'excludeStatusSuffix', 'excludeStatusContains', 'excludeStoreId',
        'excludeStoreIdPrefix', 'excludeStoreIdSuffix', 'excludeStoreIdContains',
        'excludeBuyerId', 'excludeBuyerIdPrefix', 'excludeBuyerIdSuffix',
        'excludeBuyerIdContains',
      ];
      if (unsupported.some((key) => req.query[key] !== undefined)) {
        throw badRequest('Cursor pagination accepts only pagination, cursor, limit and partner storeIds');
      }
      if (user.role !== 'partner' && req.query['storeIds'] !== undefined) {
        throw badRequest('storeIds may be supplied only by partner cursor queues');
      }
    }
    // Admin/support: all (optional buyerId). Store staff: store. Buyer: own.
    if (listsStoreOrders(user.role)) {
      // Partner board = every outlet they own (Swiggy "All Outlets"), optionally
      // narrowed by ?storeIds=a,b. Store staff (kitchen/manager): their store.
      let storeIds: string[];
      if (user.role === 'partner') {
        const owned = await service.listPartnerStoreIds(user.sub);
        storeIds = service.resolveOutletScope(owned, requestedOutletIds(req.query['storeIds']));
      } else {
        storeIds = user.storeId ? [user.storeId] : [];
        if (
          storeIds.length > 0 &&
          (user.role === 'picker' || user.role === 'packer' || user.role === 'kitchen' || user.role === 'manager') &&
          !(await canListStoreOrdersSecure(user, storeIds[0]!))
        ) {
          throw forbidden('Active staff assignment required for this store');
        }
      }
      if (storeIds.length === 0) {
        res.json(cursorMode ? { items: [], nextCursor: null, hasMore: false } : []);
        return;
      }
      if (cursorMode) {
        const page = await service.listOrdersByStoresPage(
          storeIds,
          { limit: filter.limit, cursor: typeof rawCursor === 'string' ? rawCursor : undefined },
          deps,
        );
        const items = await Promise.all(
          page.items.map(async (order) => ({
            ...order,
            mac:
              (await service.readMacPending(String(order.id), deps.noteKv)) !== null
                ? ('PENDING' as const)
                : null,
          })),
        );
        res.json({ ...page, items });
        return;
      }
      const orders = await service.listOrdersByStores(storeIds, filter, deps);
      // MAC is Redis state, not a status (ADR-002/010) — decorate the store list
      // like GET /:id so the board can render the parked-cancel decision.
      res.json(
        await Promise.all(
          orders.map(async (o) => ({
            ...o,
            mac:
              (await service.readMacPending(String(o.id), deps.noteKv)) !== null
                ? ('PENDING' as const)
                : null,
          })),
        ),
      );
      return;
    }
    const buyerId = listsAllOrders(user.role)
      ? req.query['buyerId']
        ? String(req.query['buyerId'])
        : null
      : user.sub;
    const orders = await service.listOrders(buyerId, filter);
    res.json(orders);
  }));

  /** Stage 10 lite: cancel + optional auto-refund (buyer / ops when ACL allows). */
  /** Stage 29: optional body `{ reason }` stored in Redis. */
  orderRoutes.post(
    '/:id/cancel',
    requireAuth,
    validate(cancelOrderSchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      const existing = await service.getOrder(id);
      if (!existing || !(await canAccessOrderSecure(user, existing, deps.enforce?.(user)))) throw notFound('Order');
      if (!canRequestTransition(user, existing.status, 'CANCELLED', existing)) {
        throw forbidden('Not allowed to cancel this order');
      }
      const body = (req.body ?? {}) as { reason?: string; code?: string; caseId?: string };
      // Merchant-agreed cancel (Mode F, Zomato MAC): once a restaurant has
      // accepted, the buyer's cancel parks and the kitchen answers it. Support,
      // ops and manager cancels never wait — they may bypass the kitchen.
      const menuStore = (await deps.isMenuStore?.(existing.storeId)) ?? false;
      const macPending =
        user.role === 'buyer' &&
        menuStore &&
        (service.MAC_PENDING_STATUSES as readonly string[]).includes(existing.status);
      if (macPending) {
        const parked = await service.requestMerchantCancel(id, body.reason ?? '', user.sub, deps);
        if (!parked) throw notFound('Order');
        res.status(200).json({ ...parked, mac: 'PENDING' });
        return;
      }
      // Mode Q (Blinkit shape): on a dark store the buyer's cancel window closes when
      // the bag is sealed. The seam must be present — a missing one would otherwise
      // 409 restaurant cancels that are the kitchen's business.
      if (
        user.role === 'buyer' &&
        existing.status === 'PACKED' &&
        deps.isMenuStore &&
        !(await deps.isMenuStore(existing.storeId))
      ) {
        throw conflict('Cannot cancel after packing', { code: 'CANCEL_AFTER_PACK' });
      }
      // Support cancellation of a confirmed payment requires an auditable
      // linked refund-intent case before cancellation commits, even if the
      // auto-refund flag is off. The refund callback rechecks before money moves.
      if (user.role === 'support') {
        if (!deps.assertSupportCancellationRefundAllowed) {
          throw forbidden('Support cancellation refund policy is not configured');
        }
        await deps.assertSupportCancellationRefundAllowed(id, user.sub, body.caseId);
      }
      // Buyer may only cancel own orders (canAccessOrder already); ACL edge is CANCELLED
      const order = await service.cancelOrder(id, user.sub, deps, {
        reason: body.reason,
        code: body.code,
        refundAuthorization: { actorRole: user.role, ...(body.caseId ? { caseId: body.caseId } : {}) },
      });
      res.status(200).json(order);
    }),
  );

  /**
   * Merchant refusal of a live order (ETERNAL_SPLIT Mode F) — the Zomato
   * `order/reject` verb. Ends in the existing CANCELLED status.
   */
  orderRoutes.post(
    '/:id/merchant-reject',
    requireAuth,
    validate(merchantRejectSchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      if (!MERCHANT_ROLES.includes(user.role)) throw forbidden('Not a merchant role');
      const existing = await service.getOrder(id);
      if (!existing || !(await canAccessOrderSecure(user, existing, deps.enforce?.(user)))) throw notFound('Order');
      if (user.role !== 'admin' && (!user.storeId || existing.storeId !== user.storeId)) {
        throw forbidden('Store mismatch');
      }
      const body = req.body as { code: string; reason?: string; productIds?: string[] };
      const order = await service.merchantRejectOrder(id, user.sub, deps, body);
      res.status(200).json({ ...order, mac: null });
    }),
  );

  /** Merchant answers a parked buyer cancel; `confirm` performs the cancel. */
  orderRoutes.post(
    '/:id/mac',
    requireAuth,
    validate(macDecisionSchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      if (!MERCHANT_ROLES.includes(user.role)) throw forbidden('Not a merchant role');
      const existing = await service.getOrder(id);
      if (!existing || !(await canAccessOrderSecure(user, existing, deps.enforce?.(user)))) throw notFound('Order');
      if (user.role !== 'admin' && (!user.storeId || existing.storeId !== user.storeId)) {
        throw forbidden('Store mismatch');
      }
      const order = await service.decideMerchantCancel(id, user.sub, req.body.decision, deps);
      res.status(200).json({ ...order, mac: null });
    }),
  );

  /** Stage 11 lite: ops settle RETURNED / REFUNDED → SETTLED. */
  orderRoutes.post(
    '/:id/settle',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      const existing = await service.getOrder(id);
      if (!existing || !(await canAccessOrderSecure(user, existing, deps.enforce?.(user)))) throw notFound('Order');
      const role = user.role;
      if (role !== 'admin' && role !== 'support' && role !== 'manager') {
        throw forbidden('Only admin/support/manager may settle orders');
      }
      if (role === 'manager' && user.storeId && existing.storeId !== user.storeId) {
        throw forbidden('Manager store mismatch');
      }
      const order = await service.settleOrder(id, user.sub, deps);
      res.status(200).json(order);
    }),
  );

  orderRoutes.patch('/:id/status', requireAuth, validate(updateStatusSchema), asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const id = req.params['id'] as string;
    const existing = await service.getOrder(id);
    // Riders gate on assignment ownership, never on store claims — their OTP
    // token carries no storeId (dispatch-attached). Check ownership BEFORE the
    // idempotent replay: otherwise a rider who knows an order ID + current
    // status could read another rider's order by replaying that status.
    if (!existing || (user.role !== 'rider' && !(await canAccessOrderSecure(user, existing, deps.enforce?.(user))))) throw notFound('Order');
    if (user.role === 'rider') {
      if (!deps.assignedRiderOf) throw forbidden('Rider assignment check not configured');
      const assignedRiderId = await deps.assignedRiderOf(id);
      if (!riderOwnsAssignment(user, assignedRiderId)) throw forbidden('Not your delivery');
    }
    // Support cancellation must use POST /:id/cancel so its case authorization
    // and refund outcome are part of one explicit request/response contract.
    // Check before idempotent replay so PATCH can never be used as the support
    // cancellation entry point, including after the order already reached CANCELLED.
    if (user.role === 'support' && req.body.status === 'CANCELLED') {
      throw forbidden('Support cancellation must use POST /orders/:id/cancel');
    }
    // Idempotent replay (timeout → retry): the transition already happened.
    // Return the committed row without appending another event; retry only
    // journalled, idempotent stock-effect recovery below.
    if (existing.status === req.body.status) {
      // Status is already durable, but an earlier request may have failed
      // after its CAS while releasing/consuming/restocking inventory. Replay
      // only the deterministic stock effects; the inventory journal makes
      // successful prior work a no-op.
      await service.reconcileCommittedStockEffects(id, deps);
      const reconciled = await service.getOrder(id);
      res.json(reconciled ?? existing);
      return;
    }
    // REFUNDED is a financial result, not an operator-editable order status.
    // Only the payment/refund and inspected-return workflows may advance it;
    // a generic status PATCH must never manufacture a refund without a ledger row.
    if (req.body.status === 'REFUNDED') {
      throw forbidden('Refund status is owned by payment and return workflows');
    }
    // Delivery completion has one trusted entry point: POST /delivery-proof.
    // This blocks rider bypasses (including the old "complete without code" UI)
    // and prevents any other role from manufacturing fulfillment evidence.
    if (req.body.status === 'DELIVERED') {
      throw conflict('Delivery completion requires verified proof', { code: 'PROOF_REQUIRED' });
    }
    // ETERNAL_SPLIT must be resolved before role gating — a restaurant partner
    // keeps PICKING→PACKED prep verbs, a dark-store partner may not run floors.
    const menuStore = (await deps.isMenuStore?.(existing.storeId)) ?? false;
    if (!canRequestTransition(user, existing.status, req.body.status, existing, menuStore)) {
      // An edge the state machine does not allow is an operational signal
      // (client or integration bug) — the role check above reports 403 either
      // way, so the two cases are distinguished here.
      if (!canTransition(existing.status, req.body.status)) {
        void deps.onInvalidTransition?.(existing.status, req.body.status);
      }
      throw forbidden('Transition not allowed for this role');
    }
    if (pickFloorBlocked(user.role, menuStore)) throw forbidden('Menu store has no pick floor');
    if (kitchenFloorBlocked(user.role, menuStore, req.body.status)) throw forbidden('Dark store has no kitchen accept');
    if (req.body.status === 'RE_ATTEMPT') {
      const failed = await repo.countFailedDeliveries(id);
      if (reattemptBlocked(failed)) {
        throw conflict('Max delivery attempts reached', { code: 'MAX_REATTEMPTS' });
      }
    }
    const handoverRequired =
      req.body.status === 'PICKED_UP' &&
      (!deps.isFeatureEnabled || (await deps.isFeatureEnabled('pickup_handover_verification')));
    const order = await service.transitionOrder(id, req.body.status, user.sub, deps, {
      note: req.body.reason,
      ...(req.body.prepMinutes != null ? { prepMinutes: req.body.prepMinutes } : {}),
      ...(req.body.handoverCode ? { handoverCode: req.body.handoverCode } : {}),
      requirePickupHandover: handoverRequired,
    });
    if (!order) throw notFound('Order');
    res.json(order);
  }));

  /** Picking list: server-owned per-line amount. */
  orderRoutes.get('/:id/picklist', requireAuth, asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const id = req.params['id'] as string;
    const existing = await service.getOrder(id);
    if (!existing || !(await canAccessOrderSecure(user, existing, deps.enforce?.(user)))) throw notFound('Order');
    // ETERNAL_SPLIT: a menu store never gets a picklist row (and its floor roles
    // are refused outright) — an empty shape keeps kitchen/partner reads working.
    const menuStore = (await deps.isMenuStore?.(existing.storeId)) ?? false;
    if (pickFloorBlocked(user.role, menuStore)) throw forbidden('Menu store has no pick floor');
    let picklist = await repo.getPicklist(id);
    if (!picklist && !menuStore && ['STORE_ACCEPTED', 'PICKING', 'PACKED'].includes(String(existing.status))) {
      const lines = (existing.items ?? []).map((i) => ({ productId: String(i.productId), quantity: i.quantity }));
      if (lines.length) {
        await repo.createPicklistIfMissing(id, existing.storeId, lines);
        picklist = await repo.getPicklist(id);
      }
    }
    res.json(picklist ?? { orderId: id, storeId: existing.storeId, status: 'PENDING', items: [] });
  }));

  orderRoutes.patch('/:id/picklist/item', requireAuth, asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const id = req.params['id'] as string;
    const existing = await service.getOrder(id);
    if (!existing || !(await canAccessOrderSecure(user, existing, deps.enforce?.(user)))) throw notFound('Order');
    // Only the picker who claimed this in-progress order may record line
    // quantities. Packer, partner, manager and admin surfaces are read-only.
    if (!canUpdatePicklist(user, existing)) {
      throw forbidden('Only the assigned picker may update pick quantities');
    }
    // ETERNAL_SPLIT: a menu store has no picklist line to write against.
    const menuStore = (await deps.isMenuStore?.(existing.storeId)) ?? false;
    if (pickFloorBlocked(user.role, menuStore)) throw forbidden('Menu store has no pick floor');
    const { productId, pickedQty, reason } = req.body as { productId?: string; pickedQty?: number; reason?: string };
    if (!productId || typeof pickedQty !== 'number' || !Number.isInteger(pickedQty) || pickedQty < 0) {
      throw badRequest('productId and non-negative integer pickedQty required');
    }
    const picklist = await repo.getPicklist(id);
    if (!picklist) throw notFound('Picklist');
    const item = picklist.items.find((it) => it.productId === productId);
    if (!item) throw notFound('Picklist item');
    const write = computePickWrite(pickedQty, item.quantity, reason, item.reason);
    const ok = await repo.setPickItemPickedQty(item.id, write.pickedQty, item.quantity, write.reason);
    if (!ok) throw conflict('Unable to update pick item', { code: 'PICK_UPDATE_FAILED' });
    const fresh = await repo.getPicklist(id);
    res.json(fresh);
  }));

  /** Phase 4: request a delivery OTP challenge — server sends it to the buyer. */
  orderRoutes.post(
    '/:id/delivery-proof/otp',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      await assertRiderOrOps(user, id);
      const result = await requestDeliveryOtp(id, user.sub, deps);
      res.status(201).json(result);
    }),
  );

  /** Phase 4: submit proof (OTP / photo / signature) → order becomes DELIVERED. */
  orderRoutes.post(
    '/:id/delivery-proof',
    requireAuth,
    validate(deliveryProofSchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      await assertRiderOrOps(user, id);
      const body = deliveryProofSchema.parse(req.body);
      const result = await submitDeliveryProof(id, user.sub, body, deps);
      res.status(200).json(result);
    }),
  );

  orderRoutes.get(
    '/:id/delivery-proof',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      await assertRiderOrOps(user, id);
      const proof = await getDeliveryProof(id);
      if (!proof) throw notFound('DeliveryProof');
      res.json(toPublicDeliveryProof(proof));
    }),
  );

  /** P0: rider-scoped photo evidence upload. Bytes are stored server-side; the
   *  returned id (not a rider-supplied URL) is what submitDeliveryProof accepts. */
  orderRoutes.post(
    '/:id/delivery-proof/photo',
    requireAuth,
    express.json({ limit: '7mb' }),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      if (user.role !== 'rider') throw forbidden('Only the assigned rider may upload proof evidence');
      await assertRiderOrOps(user, id);
      if (!deps.isFeatureEnabled || !(await deps.isFeatureEnabled('photo_delivery_proof'))) {
        throw conflict('Photo delivery proof is not enabled for this deployment', {
          code: 'PROOF_TYPE_DISABLED',
        });
      }
      const body = (req.body ?? {}) as { data?: unknown; contentType?: unknown };
      const evidence = decodeProofImage(body.data, body.contentType);
      if (!deps.uploadProofEvidence) {
        throw conflict('Evidence upload is not configured', { code: 'EVIDENCE_UPLOAD_UNAVAILABLE' });
      }
      const stored = await deps.uploadProofEvidence({
        orderId: id,
        bytes: evidence.bytes,
        contentType: evidence.contentType,
      });
      res.status(201).json(stored);
    }),
  );

  /** Private proof image read — assignment/ops ACL before returning any bytes. */
  orderRoutes.get(
    '/:id/delivery-proof/photo/:photoId',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      const photoId = req.params['photoId'] as string;
      await assertRiderOrOps(user, id);
      if (!deps.readProofEvidence) throw notFound('DeliveryProof evidence');
      const proof = await getDeliveryProof(id);
      const expectedPhotoPath = '/orders/' + id + '/delivery-proof/photo/' + photoId;
      if (
        !proof ||
        proof.type !== 'PHOTO' ||
        proof.status !== 'VERIFIED' ||
        proof.photoUrl !== expectedPhotoPath
      ) {
        throw notFound('DeliveryProof evidence');
      }
      const evidence = await deps.readProofEvidence(photoId);
      if (!evidence || evidence.orderId !== id) throw notFound('DeliveryProof evidence');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.type(evidence.contentType).send(Buffer.from(evidence.bytes));
    }),
  );

  /** P1: store-side pickup handover code issuance (partner/manager/kitchen/admin). */
  orderRoutes.post(
    '/:id/pickup-handover',
    requireAuth,
    validate(pickupHandoverIssueSchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      const existing = await service.getOrder(id);
      if (!existing || !(await canAccessOrderSecure(user, existing, deps.enforce?.(user)))) throw notFound('Order');
      if (user.role !== 'admin' && user.role !== 'partner' && user.role !== 'manager' && user.role !== 'kitchen' && user.role !== 'picker' && user.role !== 'packer') {
        throw forbidden('Not allowed');
      }
      if (user.role !== 'admin' && (!user.storeId || existing.storeId !== user.storeId)) {
        throw forbidden('Store mismatch');
      }
      if (!canTransition(existing.status, 'PICKED_UP')) {
        throw conflict('Order not ready for pickup handover', { code: 'PICKUP_NOT_READY', status: existing.status });
      }
      const code = repo.generateHandoverCode();
      const result = await repo.createPickupHandover({
        orderId: id,
        issuedBy: user.sub,
        codeHash: repo.hashHandoverCode(id, code),
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      });
      // The code is short-lived, single-use, and delivered to the store staff
      // who read it to the rider. Never logged.
      res.status(201).json({ orderId: result.orderId, handoverCode: code, expiresAt: result.expiresAt.toISOString() });
    }),
  );

  /** Phase 4: COD collection status for the order. */
  orderRoutes.get(
    '/:id/cod',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      await assertRiderOrOps(user, id);
      res.json(await getCod(id));
    }),
  );

  /** Phase 9: recover an exact COD collection after timeout or app restart. */
  orderRoutes.get(
    '/:id/cod/collections/:key',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      await assertRiderOrOps(user, id);
      const idempotencyKey = String(req.params['key'] ?? '');
      if (!IDEMPOTENCY_KEY_RE.test(idempotencyKey)) {
        throw badRequest('COD collection key must be 8–128 chars of [A-Za-z0-9._:-]');
      }
      res.json(await getCodCollectionAttempt(id, idempotencyKey));
    }),
  );

  /** Phase 4: record a (possibly partial) COD collection. */
  orderRoutes.post(
    '/:id/cod/collect',
    requireAuth,
    validate(codCollectSchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      await assertRiderOrOps(user, id);
      const rawKey = req.headers['idempotency-key'];
      if (rawKey === undefined || rawKey === '') {
        throw badRequest('Idempotency-Key header is required for COD collection');
      }
      const idempotencyKey = String(rawKey);
      if (!IDEMPOTENCY_KEY_RE.test(idempotencyKey)) {
        throw badRequest('Idempotency-Key must be 8–128 chars of [A-Za-z0-9._:-]');
      }
      const body = codCollectSchema.parse(req.body);
      // New self-reported UPI cannot clear debt without approved bank evidence.
      // Historical committed receipts remain recoverable by their exact key.
      if (body.method === 'UPI') {
        const receipt = await repo.findCodCollectionAttempt(id, idempotencyKey);
        if (!receipt) {
          throw conflict('UPI at delivery requires approved bank reconciliation', {
            code: 'DELIVERY_UPI_UNAVAILABLE',
          });
        }
        if (receipt.method !== 'UPI' || receipt.amountPaisa !== body.amountPaisa) {
          throw conflict('Idempotency-Key reused with a different amount or tender method', {
            code: 'IDEMPOTENCY_CONFLICT',
          });
        }
        res.json(await getCod(id));
        return;
      }
      res.json(await collectCod(id, body.amountPaisa, {
        idempotencyKey,
        actorId: user.sub,
        method: body.method,
      }));
    }),
  );

  /** Phase 4: collection failed — flagged for reconciliation, not silently lost. */
  orderRoutes.post(
    '/:id/cod/fail',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      await assertRiderOrOps(user, id);
      res.json(await failCod(id));
    }),
  );

  /** Zomato parity: cooking instructions / no-cutlery. */
  orderRoutes.patch(
    '/:id/cooking-instructions',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      const existing = await service.getOrder(id);
      if (!existing || !(await canAccessOrderSecure(user, existing, deps.enforce?.(user)))) throw notFound('Order');
      if (!MERCHANT_ROLES.includes(user.role)) throw forbidden('Not a merchant role');
      const b = (req.body ?? {}) as Record<string, unknown>;
      const data: Record<string, unknown> = {};
      if (b.cookingInstructions !== undefined) {
        if (b.cookingInstructions !== null && typeof b.cookingInstructions !== 'string') {
          throw badRequest('cookingInstructions must be a string or null');
        }
        data.cookingInstructions = b.cookingInstructions === null ? null : String(b.cookingInstructions).slice(0, 500);
      }
      if (b.noCutlery !== undefined) {
        if (typeof b.noCutlery !== 'boolean') throw badRequest('noCutlery must be a boolean');
        data.noCutlery = b.noCutlery;
      }
      if (Object.keys(data).length === 0) throw badRequest('no updatable fields');
      const order = await prisma.order.update({ where: { id }, data });
      res.json(order);
    }),
  );

  return orderRoutes;
}

/** Default mount without stock hooks (tests / standalone). Prefer createOrderRoutes at composition root. */
export const PICK_REASONS = ['DAMAGED', 'EXPIRED', 'NOT_STOCKED'] as const;

/**
 * Final (qty, reason) for one pickline write. A reason is only legal on a short
 * pick; reaching full quantity always clears it; a short pick without a new
 * reason keeps the existing one so rewrites never silently lose it.
 */
export function computePickWrite(
  pickedQty: number,
  quantity: number,
  incomingReason: string | undefined,
  existingReason: string | null,
): { pickedQty: number; reason: string | null } {
  const finalQty = Math.min(pickedQty, quantity);
  let reason: string | null = existingReason;
  if (incomingReason !== undefined) {
    if (!(PICK_REASONS as readonly string[]).includes(incomingReason)) {
      throw badRequest('Reason must be DAMAGED, EXPIRED or NOT_STOCKED');
    }
    if (finalQty >= quantity) throw badRequest('Reason only allowed on a short pick');
    reason = incomingReason;
  } else if (finalQty >= quantity) {
    reason = null;
  }
  return { pickedQty: finalQty, reason };
}

export const orderRoutes: ReturnType<typeof Router> = createOrderRoutes();
