import { Router } from 'express';
import { requireAuth, requireRole } from '@faltu/utils/auth';
import { asyncHandler, badRequest, conflict, forbidden, notFound } from '@faltu/utils/error';
import { short } from '@faltu/utils/ui';
import type { AuthPayload } from '@faltu/utils/auth';
import { prisma, Prisma } from '@faltu/db';
import { updateSession, type AtomicSessionKv } from '@faltu/utils/auth';
import * as service from './service.js';
import { listRecommendations } from './recommendations.js';
import { getHomeFeed } from './feed.js';
import type { CatalogServiceDeps } from './service.js';

export type CatalogRouteDeps = CatalogServiceDeps;

/**
 * Keep the Store Help Centre mutation path serialized with Support's refund
 * authorization lock (namespace 19007). Store cases are not currently linked
 * to orders, but must not become an alternate case-state mutation path.
 */
async function lockStoreSupportCase(
  tx: Prisma.TransactionClient,
  caseId: string,
): Promise<void> {
  // The bare lock returns void, which Prisma's raw result parser cannot
  // deserialize; wrapping it yields a scalar instead.
  await tx.$queryRaw`SELECT 1 AS "locked" FROM (SELECT pg_advisory_xact_lock(19007, hashtext(${caseId}))) t`;
}

async function assertNoUnresolvedSupportRefund(
  tx: Prisma.TransactionClient,
  caseId: string,
): Promise<void> {
  const unresolved = await tx.refund.findFirst({
    where: {
      supportCaseId: caseId,
      OR: [
        { status: 'PENDING' },
        { status: 'PROCESSED', supportCaseAuditRecordedAt: null },
      ],
    },
    select: { id: true, status: true },
  });
  if (unresolved) {
    throw conflict('Support case cannot change while its refund is pending reconciliation', {
      code: 'REFUND_RECONCILIATION_REQUIRED',
      refundId: unresolved.id,
      refundStatus: unresolved.status,
    });
  }
}

/** Stage 71/75: shared limit + price range query parse. */
function parseProductQueryExtras(req: {
  query: Record<string, unknown>;
}): {
  limit?: number;
  offset?: number;
  minPricePaisa?: number;
  maxPricePaisa?: number;
  /** Pack-size variant group filter (siblings = one row each). */
  variantGroupId?: string;
} {
  const out: {
    limit?: number;
    offset?: number;
    minPricePaisa?: number;
    maxPricePaisa?: number;
    variantGroupId?: string;
  } = {};
  if (req.query['limit'] !== undefined && req.query['limit'] !== '') {
    const n = Number(req.query['limit']);
    if (!Number.isInteger(n) || n < 1 || n > 200) {
      throw badRequest('limit must be an integer 1–200');
    }
    out.limit = n;
  }
  // Stage 88
  if (req.query['offset'] !== undefined && req.query['offset'] !== '') {
    const n = Number(req.query['offset']);
    if (!Number.isInteger(n) || n < 0 || n > 10_000) {
      throw badRequest('offset must be an integer 0–10000');
    }
    out.offset = n;
  }
  if (req.query['minPricePaisa'] !== undefined && req.query['minPricePaisa'] !== '') {
    const n = Number(req.query['minPricePaisa']);
    if (!Number.isInteger(n) || n < 0) {
      throw badRequest('minPricePaisa must be a non-negative integer');
    }
    out.minPricePaisa = n;
  }
  if (req.query['maxPricePaisa'] !== undefined && req.query['maxPricePaisa'] !== '') {
    const n = Number(req.query['maxPricePaisa']);
    if (!Number.isInteger(n) || n < 0) {
      throw badRequest('maxPricePaisa must be a non-negative integer');
    }
    out.maxPricePaisa = n;
  }
  if (
    out.minPricePaisa !== undefined &&
    out.maxPricePaisa !== undefined &&
    out.minPricePaisa > out.maxPricePaisa
  ) {
    throw badRequest('minPricePaisa must be ≤ maxPricePaisa');
  }
  if (req.query['variantGroupId'] !== undefined && req.query['variantGroupId'] !== '') {
    out.variantGroupId = String(req.query['variantGroupId']).slice(0, 64);
  }
  return out;
}

interface ProductWriteData {
  name?: string;
  pricePaisa?: number;
  mrpPaisa?: number | null;
  description?: string | null;
  [key: string]: string | number | boolean | string[] | Record<string, unknown> | null | undefined;
};

const PRODUCT_WRITE_TEXT_KEYS = ['category', 'brand', 'packSize', 'unit', 'imageUrl', 'barcode', 'location'] as const;

/**
 * POST/PATCH product write body — picks only known keys, validates scalars.
 * Money fields are integer paisa (ADR-005); name/pricePaisa required on create.
 */
export function parseProductWriteBody(body: unknown, opts: { requireName: true }): ProductWriteData & { name: string; pricePaisa: number };
export function parseProductWriteBody(body: unknown, opts: { requireName: boolean }): ProductWriteData;
export function parseProductWriteBody(body: unknown, opts: { requireName: boolean }): ProductWriteData {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw badRequest('JSON body required');
  const b = body as Record<string, unknown>;
  const out: ProductWriteData = {};
  if (b.name !== undefined) {
    if (typeof b.name !== 'string' || !b.name.trim()) throw badRequest('name must be a non-empty string');
    out.name = b.name.trim().slice(0, 200);
  }
  if (b.pricePaisa !== undefined) {
    if (typeof b.pricePaisa !== 'number' || !Number.isInteger(b.pricePaisa) || b.pricePaisa < 1) {
      throw badRequest('pricePaisa must be an integer ≥ 1 (paisa; ₹1 = 100 paisa)');
    }
    out.pricePaisa = b.pricePaisa;
  }
  if (b.mrpPaisa !== undefined) {
    if (b.mrpPaisa !== null && (typeof b.mrpPaisa !== 'number' || !Number.isInteger(b.mrpPaisa) || b.mrpPaisa < 0)) {
      throw badRequest('mrpPaisa must be an integer ≥ 0 or null');
    }
    out.mrpPaisa = b.mrpPaisa as number | null;
  }
  if (b.description !== undefined) {
    if (b.description !== null && typeof b.description !== 'string') throw badRequest('description must be a string or null');
    out.description = b.description === null ? null : b.description.slice(0, 2000);
  }
  for (const key of PRODUCT_WRITE_TEXT_KEYS) {
    const v = b[key];
    if (v === undefined) continue;
    if (v !== null && typeof v !== 'string') throw badRequest(`${key} must be a string or null`);
    out[key] = v === null ? null : v.slice(0, 200);
  }
  if (b.images !== undefined) {
    if (!Array.isArray(b.images) || b.images.some((i) => typeof i !== 'string')) {
      throw badRequest('images must be an array of strings');
    }
    if (b.images.length > 10) throw badRequest('images max 10');
    out.images = (b.images as string[]).map((i) => i.slice(0, 300));
  }
  if (b.veg !== undefined) {
    if (b.veg !== null && typeof b.veg !== 'boolean') throw badRequest('veg must be a boolean or null');
    out.veg = b.veg as boolean | null;
  }
  if (b.listed !== undefined) {
    if (typeof b.listed !== 'boolean') throw badRequest('listed must be a boolean');
    out.listed = b.listed;
  }
  if (b.nutritionalInfo !== undefined) {
    if (b.nutritionalInfo !== null && typeof b.nutritionalInfo !== 'object') throw badRequest('nutritionalInfo must be an object or null');
    out.nutritionalInfo = b.nutritionalInfo as Record<string, unknown> | null;
  }
  if (b.meatType !== undefined) {
    if (b.meatType !== null && (typeof b.meatType !== 'string' || !['chicken','mutton','fish','prawn','paneer','egg','other'].includes(b.meatType))) throw badRequest('meatType must be one of: chicken, mutton, fish, prawn, paneer, egg, other');
    out.meatType = b.meatType === null ? null : String(b.meatType).slice(0, 20);
  }
  if (b.servingInfo !== undefined) {
    if (b.servingInfo !== null && typeof b.servingInfo !== 'string') throw badRequest('servingInfo must be a string or null');
    out.servingInfo = b.servingInfo === null ? null : b.servingInfo.slice(0, 100);
  }
  if (b.gstRate !== undefined) {
    if (b.gstRate !== null && (typeof b.gstRate !== 'number' || !Number.isInteger(b.gstRate) || b.gstRate < 0 || b.gstRate > 100)) throw badRequest('gstRate must be an integer 0–100 or null');
    out.gstRate = b.gstRate as number | null;
  }
  if (b.spiceLevel !== undefined) {
    if (b.spiceLevel !== null && (typeof b.spiceLevel !== 'string' || !['mild','medium','hot','extra-hot'].includes(b.spiceLevel))) throw badRequest('spiceLevel must be one of: mild, medium, hot, extra-hot');
    out.spiceLevel = b.spiceLevel === null ? null : String(b.spiceLevel).slice(0, 20);
  }
  if (opts.requireName && (out.name === undefined || out.pricePaisa === undefined)) {
    throw badRequest('name and pricePaisa are required');
  }
  return out;
}

/**
 * Catalog routes use absolute paths so they can be mounted at `/`
 * (keeps existing public URLs `/stores…` and adds `/catalog/search`).
 */

/**
 * Only administrators may bind or change an authenticated account mapping or
 * staff role. Store partners/managers may manage operational staff records,
 * but cannot grant identity or elevated permissions.
 */
export function canManageStaffIdentity(user: AuthPayload): boolean {
  return user.role === 'admin';
}


/** Persisted Staff.role must stay within roles supported by auth and operations. */
const STAFF_ASSIGNABLE_ROLES = new Set(['picker', 'packer', 'kitchen', 'manager', 'rider', 'supplier']);

function parseStaffRole(value: unknown): string {
  if (typeof value !== 'string' || !STAFF_ASSIGNABLE_ROLES.has(value)) {
    throw badRequest(`role must be one of: ${[...STAFF_ASSIGNABLE_ROLES].join(', ')}`);
  }
  return value;
}

/**
 * DB-backed authorization for catalog staff-management routes.
 * Partner ownership is verified against Store.partnerId; manager authority is
 * verified against an active persisted Staff-to-User mapping.
 */
async function canManageCatalogStore(user: AuthPayload, storeId: string | null): Promise<boolean> {
  if (!storeId) return false;
  if (user.role === 'admin') return true;
  if (user.role === 'partner') {
    const store = await prisma.store.findUnique({ where: { id: storeId }, select: { partnerId: true } });
    return store?.partnerId === user.sub;
  }
  if (user.role === 'manager') {
    const staff = await prisma.staff.findFirst({
      where: {
        storeId,
        userId: user.sub,
        active: true,
        role: 'manager',
        user: { is: { deletedAt: null } },
      },
      select: { id: true },
    });
    return Boolean(staff);
  }
  return false;
}



function projectSupportCase<T extends { idempotencyKey?: string | null; idempotencyHash?: string | null; messages?: { idempotencyKey?: string | null; idempotencyHash?: string | null }[] | null } | null>(value: T): T {
  if (!value) return value;
  const { idempotencyKey: _k, idempotencyHash: _h, ...rest } = value as Record<string, unknown>;
  const messages = Array.isArray((value as { messages?: unknown }).messages)
    ? (value as { messages: Record<string, unknown>[] }).messages.map((m) => {
        const { idempotencyKey: _mk, idempotencyHash: _mh, ...mr } = m;
        return mr;
      })
    : (value as { messages?: unknown }).messages;
  return { ...rest, messages } as T;
}

export function createCatalogRoutes(deps: CatalogRouteDeps = {}): ReturnType<typeof Router> {
  // Name must stay `catalogRoutes.*` for docs/scripts/check-api-contract.mjs markers.
  const catalogRoutes: ReturnType<typeof Router> = Router();

  catalogRoutes.get(
    '/feed/home',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as { sub?: string } | undefined;
      const lat = req.query['lat'] !== undefined ? Number(req.query['lat']) : undefined;
      const lng = req.query['lng'] !== undefined ? Number(req.query['lng']) : undefined;
      const feed = await getHomeFeed(deps, {
        ...(Number.isFinite(lat) ? { lat } : {}),
        ...(Number.isFinite(lng) ? { lng } : {}),
        userId: user?.sub,
      });
      res.json(feed);
    }),
  );

  catalogRoutes.get(
    '/stores',
    requireAuth,
    asyncHandler(async (req, res) => {
      // Stage 64: optional ?q= name/location filter
      const q = req.query['q'] ? String(req.query['q']) : undefined;
      // Stage 309: exact name when q not set
      const name =
        !q &&
        req.query['name'] !== undefined &&
        req.query['name'] !== ''
          ? String(req.query['name']).slice(0, 64)
          : undefined;
      // Stage 189/289: namePrefix / nameSuffix when q not set
      const namePrefix =
        !q &&
        !name &&
        req.query['namePrefix'] !== undefined &&
        req.query['namePrefix'] !== ''
          ? String(req.query['namePrefix']).slice(0, 64)
          : undefined;
      const nameSuffix =
        !q &&
        !name &&
        !namePrefix &&
        req.query['nameSuffix'] !== undefined &&
        req.query['nameSuffix'] !== ''
          ? String(req.query['nameSuffix']).slice(0, 64)
          : undefined;
      // Stage 329
      const excludeNamePrefix =
        !q &&
        !name &&
        !namePrefix &&
        req.query['excludeNamePrefix'] !== undefined &&
        req.query['excludeNamePrefix'] !== ''
          ? String(req.query['excludeNamePrefix']).slice(0, 64)
          : undefined;
      // Stage 349
      const excludeNameSuffix =
        !q &&
        !name &&
        !namePrefix &&
        !nameSuffix &&
        !excludeNamePrefix &&
        req.query['excludeNameSuffix'] !== undefined &&
        req.query['excludeNameSuffix'] !== ''
          ? String(req.query['excludeNameSuffix']).slice(0, 64)
          : undefined;
      // Stage 209/270: locationPrefix / locationSuffix
            // Stage 506/517
      const location =
        req.query['location'] !== undefined && req.query['location'] !== ''
          ? String(req.query['location']).slice(0, 64)
          : undefined;
      const excludeLocation =
        !location &&
        req.query['excludeLocation'] !== undefined &&
        req.query['excludeLocation'] !== ''
          ? String(req.query['excludeLocation']).slice(0, 64)
          : undefined;
      const locationPrefix =
        !location &&
        req.query['locationPrefix'] !== undefined &&
        req.query['locationPrefix'] !== ''
          ? String(req.query['locationPrefix']).slice(0, 64)
          : undefined;
      // Stage 369
      const excludeLocationPrefix =
        !q &&
        !namePrefix &&
        !nameSuffix &&
        !locationPrefix &&
        !excludeNamePrefix &&
        !excludeNameSuffix &&
        req.query['excludeLocationPrefix'] !== undefined &&
        req.query['excludeLocationPrefix'] !== ''
          ? String(req.query['excludeLocationPrefix']).slice(0, 64)
          : undefined;
      const locationSuffix =
        !q &&
        !namePrefix &&
        !nameSuffix &&
        !locationPrefix &&
        !excludeLocationPrefix &&
        req.query['locationSuffix'] !== undefined &&
        req.query['locationSuffix'] !== ''
          ? String(req.query['locationSuffix']).slice(0, 64)
          : undefined;
      // Stage 389
      const excludeLocationSuffix =
        !q &&
        !namePrefix &&
        !nameSuffix &&
        !locationPrefix &&
        !excludeLocationPrefix &&
        !locationSuffix &&
        req.query['excludeLocationSuffix'] !== undefined &&
        req.query['excludeLocationSuffix'] !== ''
          ? String(req.query['excludeLocationSuffix']).slice(0, 64)
          : undefined;
      // Stage 409
      const excludeLocationContains =
        !q &&
        !namePrefix &&
        !nameSuffix &&
        !locationPrefix &&
        !excludeLocationPrefix &&
        !locationSuffix &&
        !excludeLocationSuffix &&
        req.query['excludeLocationContains'] !== undefined &&
        req.query['excludeLocationContains'] !== ''
          ? String(req.query['excludeLocationContains']).slice(0, 64)
          : undefined;
      // Stage 429
      const nameContains =
        !q &&
        !name &&
        !namePrefix &&
        !nameSuffix &&
        req.query['nameContains'] !== undefined &&
        req.query['nameContains'] !== ''
          ? String(req.query['nameContains']).slice(0, 64)
          : undefined;
      const locationContains =
        !q &&
        !locationPrefix &&
        !locationSuffix &&
        !excludeLocationContains &&
        req.query['locationContains'] !== undefined &&
        req.query['locationContains'] !== ''
          ? String(req.query['locationContains']).slice(0, 64)
          : undefined;
      // Stage 449
      const excludeNameContains =
        !q &&
        !name &&
        !namePrefix &&
        !nameSuffix &&
        !nameContains &&
        req.query['excludeNameContains'] !== undefined &&
        req.query['excludeNameContains'] !== ''
          ? String(req.query['excludeNameContains']).slice(0, 64)
          : undefined;
      // Stage 76: optional ?limit=
      let limit: number | undefined;
      if (req.query['limit'] !== undefined && req.query['limit'] !== '') {
        const n = Number(req.query['limit']);
        if (!Number.isInteger(n) || n < 1 || n > 100) {
          throw badRequest('limit must be an integer 1–100');
        }
        limit = n;
      }
      // Stage 95: optional ?offset=
      let offset: number | undefined;
      if (req.query['offset'] !== undefined && req.query['offset'] !== '') {
        const n = Number(req.query['offset']);
        if (!Number.isInteger(n) || n < 0 || n > 10_000) {
          throw badRequest('offset must be an integer 0–10000');
        }
        offset = n;
      }
      // Stage 107/250: optional minRating / maxRating
      let minRating: number | undefined;
      if (req.query['minRating'] !== undefined && req.query['minRating'] !== '') {
        const n = Number(req.query['minRating']);
        if (!Number.isFinite(n) || n < 0 || n > 5) {
          throw badRequest('minRating must be a number 0–5');
        }
        minRating = n;
      }
      let maxRating: number | undefined;
      if (req.query['maxRating'] !== undefined && req.query['maxRating'] !== '') {
        const n = Number(req.query['maxRating']);
        if (!Number.isFinite(n) || n < 0 || n > 5) {
          throw badRequest('maxRating must be a number 0–5');
        }
        maxRating = n;
      }
      // Stage 126/150: optional ?sort=
      let sort: 'name_asc' | 'name_desc' | 'rating_asc' | 'rating_desc' | undefined;
      if (req.query['sort'] !== undefined && req.query['sort'] !== '') {
        const s = String(req.query['sort']);
        if (
          s !== 'name_asc' &&
          s !== 'name_desc' &&
          s !== 'rating_asc' &&
          s !== 'rating_desc'
        ) {
          throw badRequest(
            'sort must be name_asc, name_desc, rating_asc, or rating_desc',
          );
        }
        sort = s;
      }
      // Stage 169
      const rawHr = String(req.query['hasRating'] ?? '').toLowerCase();
      let hasRating: boolean | undefined;
      if (rawHr === 'true' || rawHr === '1' || rawHr === 'yes') hasRating = true;
      else if (rawHr === 'false' || rawHr === '0' || rawHr === 'no') hasRating = false;
      // Stage 180
      const rawLoc = String(req.query['hasLocation'] ?? '').toLowerCase();
      let hasLocation: boolean | undefined;
      if (rawLoc === 'true' || rawLoc === '1' || rawLoc === 'yes') hasLocation = true;
      else if (rawLoc === 'false' || rawLoc === '0' || rawLoc === 'no') hasLocation = false;
      res.json(
        await service.listStores(
          {
            q,
            limit,
            offset,
            minRating,
            maxRating,
            sort,
            hasRating,
            hasLocation,
            namePrefix,
            nameSuffix,
            name,
            excludeNamePrefix,
            excludeNameSuffix,
            location,
          excludeLocation,
          locationPrefix,
            excludeLocationPrefix,
            locationSuffix,
            excludeLocationSuffix,
            excludeLocationContains,
            nameContains,
            locationContains,
            excludeNameContains,
          },
          deps,
        ),
      );
    }),
  );

  catalogRoutes.get(
    '/stores/:storeId',
    requireAuth,
    asyncHandler(async (req, res) => {
      const storeId = req.params['storeId'] as string;
      if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
      const store = await service.getStore(storeId, deps);
      if (!store) throw notFound('Store');
      res.json(store);
    }),
  );

  catalogRoutes.patch(
    '/stores/:storeId/open',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const storeId = req.params['storeId'] as string;
      if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
      const allowed = user.role === 'admin' || (await canManageCatalogStore(user, storeId));
      if (!allowed) throw forbidden('Not allowed to change this store');
      if (user.role !== 'admin' && !(await service.isStoreApproved(storeId))) {
        throw forbidden('Store is pending admin approval');
      }
      const isOpen = (req.body as { isOpen?: unknown } | undefined)?.isOpen;
      if (typeof isOpen !== 'boolean') throw badRequest('isOpen must be a boolean');
      const ok = await service.setStoreOpen(storeId, isOpen);
      if (!ok) throw notFound('Store');
      const store = await service.getStore(storeId, deps);
      if (!store) throw notFound('Store');
      res.json(store);
    }),
  );

  catalogRoutes.patch(
    '/stores/:storeId/intake',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const storeId = req.params['storeId'] as string;
      if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
      const allowed = user.role === 'admin' || (await canManageCatalogStore(user, storeId));
      if (!allowed) throw forbidden('Not allowed to change this store');
      if (user.role !== 'admin' && !(await service.isStoreApproved(storeId))) {
        throw forbidden('Store is pending admin approval');
      }
      const mode = String((req.body as { mode?: unknown } | undefined)?.mode ?? '').toUpperCase();
      if (!['OPEN', 'BUSY', 'PAUSED', 'CLOSED', 'SCHEDULED'].includes(mode)) {
        throw badRequest('mode must be OPEN, BUSY, PAUSED, CLOSED, or SCHEDULED');
      }
      const resumeAt = (req.body as { resumeAt?: unknown } | undefined)?.resumeAt;
      if (mode === 'SCHEDULED' && (typeof resumeAt !== 'string' || !resumeAt)) {
        throw badRequest('resumeAt (ISO timestamp) required for SCHEDULED');
      }
      const ok = await service.setStoreIntake(storeId, mode, typeof resumeAt === 'string' ? resumeAt : null);
      if (!ok) throw notFound('Store');
      const store = await service.getStore(storeId, deps);
      if (!store) throw notFound('Store');
      res.json(store);
    }),
  );

  /**
   * Admin approval for a self-registered restaurant. Until this lands the
   * store stays closed and cannot take orders.
   */
  catalogRoutes.post(
    '/stores/:storeId/approve',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const storeId = req.params['storeId'] as string;
      if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
      const ok = await service.approveStore(storeId);
      if (!ok) throw notFound('Store');
      const store = await service.getStore(storeId, deps);
      if (!store) throw notFound('Store');
      res.json(store);
    }),
  );

  catalogRoutes.get(
    '/stores/:storeId/scan',
    requireAuth,
    asyncHandler(async (req, res) => {
      const storeId = req.params['storeId'] as string;
      if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
      const barcode = String(req.query['barcode'] ?? '').trim();
      if (!barcode) throw badRequest('barcode query required');
      const product = await service.findProductByBarcode(storeId, barcode);
      if (!product) throw notFound('Product');
      res.json(product);
    }),
  );

  catalogRoutes.get(
    '/me/stores',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const where = user.role === 'admin' ? {} : { partnerId: user.sub };
      const stores = await prisma.store.findMany({
        where,
        select: { id: true, name: true, isOpen: true, intakeMode: true, approvedAt: true, location: true },
      });
      res.json({ stores });
    }),
  );

  catalogRoutes.post(
    '/me/switch-store',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const { storeId } = (req.body ?? {}) as { storeId?: string };
      if (!storeId || !service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
      const store = await prisma.store.findFirst({
        where: { id: storeId, ...(user.role === 'admin' ? {} : { partnerId: user.sub }) },
        select: { id: true, name: true },
      });
      if (!store) throw forbidden('Not your store');
      const kv = (req as unknown as { app: { locals: { sessionKv?: AtomicSessionKv } } }).app.locals.sessionKv;
      // `jti` is the shared login-family revocation id. After refresh rotation it
      // intentionally differs from this token's Redis session key (`sessionId`).
      // Update the active credential's record; otherwise outlet switching silently
      // targets a non-existent key after the first refresh.
      if (!user.sessionId || !kv) throw forbidden('Active session scope is unavailable');
      const updated = await updateSession(kv, user.sessionId, { storeId: store.id });
      if (!updated) throw forbidden('Active session has expired; authenticate again');
      // Bearer clients already hold the raw opaque token; return it unchanged.
      // Cookie-authenticated clients keep their existing HttpOnly cookie. The raw
      // token is intentionally not recoverable from Redis, so never emit an empty
      // legacy cookie or attempt to mint a replacement during an in-place scope update.
      const token = req.headers['authorization']?.startsWith('Bearer ')
        ? req.headers['authorization'].slice(7)
        : undefined;
      res.json({ ...(token ? { token } : {}), storeId: store.id, storeName: store.name });
    }),
  );

  catalogRoutes.get(
    '/stores/:storeId/recommendations',
    requireAuth,
    asyncHandler(async (req, res) => {
      const storeId = req.params['storeId'] as string;
      if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
      const productId = req.query['productId'] ? String(req.query['productId']) : undefined;
      if (productId && !service.isUuid(productId)) {
        throw badRequest('productId must be a UUID');
      }
      const { limit } = parseProductQueryExtras(req as { query: Record<string, unknown> });
      res.json(await listRecommendations(storeId, { productId, limit }, deps));
    }),
  );

  // Authoritative single product — PDP deep link / cold start / revalidation
  // (no storeId required; returns 404 for unknown or deleted ids).
  catalogRoutes.get(
    '/products/:productId',
    requireAuth,
    asyncHandler(async (req, res) => {
      const productId = req.params['productId'] as string;
      if (!service.isUuid(productId)) throw badRequest('productId must be a UUID');
      const product = await service.getProductById(productId, deps);
      if (!product) throw notFound('Product');
      res.json(product);
    }),
  );

  catalogRoutes.get(
    '/stores/:storeId/products',
    requireAuth,
    asyncHandler(async (req, res) => {
      const storeId = req.params['storeId'] as string;
      if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
      const q = req.query['q'] ? String(req.query['q']) : undefined;
      const category = req.query['category'] ? String(req.query['category']) : undefined;
      // Stage 122: optional categoryPrefix
      const categoryPrefix =
        req.query['categoryPrefix'] !== undefined && req.query['categoryPrefix'] !== ''
          ? String(req.query['categoryPrefix']).slice(0, 64)
          : undefined;
      // Stage 200: categorySuffix
      const categorySuffix =
        !category &&
        !categoryPrefix &&
        req.query['categorySuffix'] !== undefined &&
        req.query['categorySuffix'] !== ''
          ? String(req.query['categorySuffix']).slice(0, 64)
          : undefined;
      // Stage 308
      const excludeCategory =
        !category &&
        req.query['excludeCategory'] !== undefined &&
        req.query['excludeCategory'] !== ''
          ? String(req.query['excludeCategory']).slice(0, 64)
          : undefined;
      // Stage 368
      const excludeCategoryPrefix =
        !category &&
        !categoryPrefix &&
        !excludeCategory &&
        req.query['excludeCategoryPrefix'] !== undefined &&
        req.query['excludeCategoryPrefix'] !== ''
          ? String(req.query['excludeCategoryPrefix']).slice(0, 64)
          : undefined;
      // Stage 388
      const excludeCategorySuffix =
        !category &&
        !categoryPrefix &&
        !categorySuffix &&
        !excludeCategory &&
        !excludeCategoryPrefix &&
        req.query['excludeCategorySuffix'] !== undefined &&
        req.query['excludeCategorySuffix'] !== ''
          ? String(req.query['excludeCategorySuffix']).slice(0, 64)
          : undefined;
      // Stage 408
      const excludeCategoryContains =
        !category &&
        !categoryPrefix &&
        !categorySuffix &&
        !excludeCategory &&
        !excludeCategoryPrefix &&
        !excludeCategorySuffix &&
        req.query['excludeCategoryContains'] !== undefined &&
        req.query['excludeCategoryContains'] !== ''
          ? String(req.query['excludeCategoryContains']).slice(0, 64)
          : undefined;
      // Stage 428
      const nameContains =
        req.query['nameContains'] !== undefined && req.query['nameContains'] !== ''
          ? String(req.query['nameContains']).slice(0, 64)
          : undefined;
      const categoryContains =
        !category &&
        !categoryPrefix &&
        !categorySuffix &&
        !excludeCategoryContains &&
        req.query['categoryContains'] !== undefined &&
        req.query['categoryContains'] !== ''
          ? String(req.query['categoryContains']).slice(0, 64)
          : undefined;
      // Stage 448
      const descriptionContains =
        req.query['descriptionContains'] !== undefined &&
        req.query['descriptionContains'] !== ''
          ? String(req.query['descriptionContains']).slice(0, 64)
          : undefined;
      const excludeNameContains =
        req.query['excludeNameContains'] !== undefined &&
        req.query['excludeNameContains'] !== ''
          ? String(req.query['excludeNameContains']).slice(0, 64)
          : undefined;
      // Stage 492/140
      const name =
        req.query['name'] !== undefined && req.query['name'] !== ''
          ? String(req.query['name']).slice(0, 64)
          : undefined;
      // Stage 499
      const excludeName =
        !name &&
        req.query['excludeName'] !== undefined &&
        req.query['excludeName'] !== ''
          ? String(req.query['excludeName']).slice(0, 64)
          : undefined;
      const namePrefix =
        !name &&
        req.query['namePrefix'] !== undefined &&
        req.query['namePrefix'] !== ''
          ? String(req.query['namePrefix']).slice(0, 64)
          : undefined;
      // Stage 210: nameSuffix
      const nameSuffix =
        !name &&
        !namePrefix &&
        req.query['nameSuffix'] !== undefined &&
        req.query['nameSuffix'] !== ''
          ? String(req.query['nameSuffix']).slice(0, 64)
          : undefined;
      // Stage 328
      const excludeNamePrefix =
        !namePrefix &&
        req.query['excludeNamePrefix'] !== undefined &&
        req.query['excludeNamePrefix'] !== ''
          ? String(req.query['excludeNamePrefix']).slice(0, 64)
          : undefined;
      // Stage 348
      const excludeNameSuffix =
        !namePrefix &&
        !nameSuffix &&
        !excludeNamePrefix &&
        req.query['excludeNameSuffix'] !== undefined &&
        req.query['excludeNameSuffix'] !== ''
          ? String(req.query['excludeNameSuffix']).slice(0, 64)
          : undefined;
      // Stage 230/249
      const descriptionPrefix =
        req.query['descriptionPrefix'] !== undefined &&
        req.query['descriptionPrefix'] !== ''
          ? String(req.query['descriptionPrefix']).slice(0, 64)
          : undefined;
      const descriptionSuffix =
        !descriptionPrefix &&
        req.query['descriptionSuffix'] !== undefined &&
        req.query['descriptionSuffix'] !== ''
          ? String(req.query['descriptionSuffix']).slice(0, 64)
          : undefined;
      // Stage 463/464
      const excludeDescriptionContains =
        !descriptionContains &&
        !descriptionPrefix &&
        !descriptionSuffix &&
        req.query['excludeDescriptionContains'] !== undefined &&
        req.query['excludeDescriptionContains'] !== ''
          ? String(req.query['excludeDescriptionContains']).slice(0, 64)
          : undefined;
      const description =
        !descriptionContains &&
        !descriptionPrefix &&
        !descriptionSuffix &&
        !excludeDescriptionContains &&
        req.query['description'] !== undefined &&
        req.query['description'] !== ''
          ? String(req.query['description']).slice(0, 128)
          : undefined;
      // Stage 521
      const excludeDescription =
        !description &&
        req.query['excludeDescription'] !== undefined &&
        req.query['excludeDescription'] !== ''
          ? String(req.query['excludeDescription']).slice(0, 128)
          : undefined;
      // Stage 474/475
      const excludeDescriptionPrefix =
        !descriptionContains &&
        !descriptionPrefix &&
        !descriptionSuffix &&
        !description &&
        req.query['excludeDescriptionPrefix'] !== undefined &&
        req.query['excludeDescriptionPrefix'] !== ''
          ? String(req.query['excludeDescriptionPrefix']).slice(0, 64)
          : undefined;
      const excludeDescriptionSuffix =
        !descriptionContains &&
        !descriptionPrefix &&
        !descriptionSuffix &&
        !description &&
        !excludeDescriptionPrefix &&
        req.query['excludeDescriptionSuffix'] !== undefined &&
        req.query['excludeDescriptionSuffix'] !== ''
          ? String(req.query['excludeDescriptionSuffix']).slice(0, 64)
          : undefined;
      // Stage 269/288
      // Stage 490
      const productId =
        req.query['productId'] !== undefined && req.query['productId'] !== ''
          ? String(req.query['productId']).slice(0, 64)
          : undefined;
      const productIdPrefix =
        !productId &&
        req.query['productIdPrefix'] !== undefined &&
        req.query['productIdPrefix'] !== ''
          ? String(req.query['productIdPrefix']).slice(0, 64)
          : undefined;
      const productIdSuffix =
        !productId &&
        !productIdPrefix &&
        req.query['productIdSuffix'] !== undefined &&
        req.query['productIdSuffix'] !== ''
          ? String(req.query['productIdSuffix']).slice(0, 64)
          : undefined;
      // Stage 160: hasCategory
      const rawCat = String(req.query['hasCategory'] ?? '').toLowerCase();
      let hasCategory: boolean | undefined;
      if (rawCat === 'true' || rawCat === '1' || rawCat === 'yes') hasCategory = true;
      else if (rawCat === 'false' || rawCat === '0' || rawCat === 'no') hasCategory = false;
      // Stage 190: hasDescription
      const rawDesc = String(req.query['hasDescription'] ?? '').toLowerCase();
      let hasDescription: boolean | undefined;
      if (rawDesc === 'true' || rawDesc === '1' || rawDesc === 'yes') hasDescription = true;
      else if (rawDesc === 'false' || rawDesc === '0' || rawDesc === 'no') hasDescription = false;
      // Stage 35: ?inStock=true|1|yes
      const rawIn = String(req.query['inStock'] ?? '').toLowerCase();
      const inStock = rawIn === 'true' || rawIn === '1' || rawIn === 'yes';
      // Stage 63: ?sort=name|price_asc|price_desc
      const sortRaw = req.query['sort'] ? String(req.query['sort']) : undefined;
      const sort = service.parseProductSort(sortRaw);
      if (sortRaw && !sort) {
        throw badRequest('sort must be name, price_asc, or price_desc');
      }
      // Partner menu read: hidden (86'd) rows must round-trip so they can be restored.
      const rawUnlisted = String(req.query['includeUnlisted'] ?? '').toLowerCase();
      const includeUnlisted = rawUnlisted === 'true' || rawUnlisted === '1' || rawUnlisted === 'yes';
      if (includeUnlisted) {
        const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
        const allowed =
          user.role === 'admin' ||
          (await canManageCatalogStore(user, storeId));
        if (!allowed) throw forbidden('Not allowed to view unlisted items for this store');
      }
      const pq = parseProductQueryExtras(req);
      res.json(
        await service.listStoreProducts(
          storeId,
          {
            q,
            category,
            categoryPrefix,
            categorySuffix,
            excludeCategory,
            excludeCategoryPrefix,
            excludeCategorySuffix,
            excludeCategoryContains,
            name,
            excludeName,
            nameContains,
            categoryContains,
            descriptionContains,
            excludeNameContains,
            excludeDescriptionContains,
            excludeDescriptionPrefix,
            excludeDescriptionSuffix,
            description,
            excludeDescription,
            namePrefix,
            nameSuffix,
            excludeNamePrefix,
            excludeNameSuffix,
            descriptionPrefix,
            descriptionSuffix,
            productId,
            productIdPrefix,
            productIdSuffix,
            hasCategory,
            hasDescription,
            inStock,
            sort,
            ...pq,
            ...(includeUnlisted ? { includeUnlisted } : {}),
          },
          deps,
        ),
      );
    }),
  );

  /** Partner feedback: store rating aggregate + recent order ratings (no buyer identity). */
  catalogRoutes.get(
    '/stores/:storeId/ratings',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const storeId = req.params['storeId'] as string;
      if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
      if (!(user.role === 'admin' || user.role === 'support' || (await canManageCatalogStore(user, storeId)))) throw forbidden('Not allowed to view this store');
      const limit =
        req.query['limit'] !== undefined && req.query['limit'] !== ''
          ? Number(req.query['limit'])
          : 20;
      if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
        throw badRequest('limit must be an integer 1–50');
      }
      // Zomato parity: star filter + free-text search over the comment/reply.
      const starsRaw = req.query['stars'];
      if (starsRaw !== undefined && starsRaw !== '' && !/^[1-5]$/.test(String(starsRaw))) {
        throw badRequest('stars must be an integer 1–5');
      }
      const stars = starsRaw !== undefined && starsRaw !== '' ? Number(starsRaw) : null;
      const q =
        typeof req.query['q'] === 'string' ? String(req.query['q']).trim().toLowerCase() : '';
      const rating = (await deps.getStoreRating?.(storeId)) ?? null;
      let items = (await deps.getOrderRatings?.(storeId, limit)) ?? [];
      if (stars !== null) items = items.filter((r) => r.stars === stars);
      if (q) {
        items = items.filter(
          (r) =>
            (r.comment ?? '').toLowerCase().includes(q) || (r.reply ?? '').toLowerCase().includes(q),
        );
      }
      res.json({ storeId, rating, items });
    }),
  );

  /** Zomato parity: merchant reply to one order rating. */
  catalogRoutes.patch(
    '/stores/:storeId/ratings/:orderId',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const storeId = req.params['storeId'] as string;
      const orderId = req.params['orderId'] as string;
      if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
      if (!service.isUuid(orderId)) throw badRequest('orderId must be a UUID');
      const allowed =
        user.role === 'admin' ||
        user.role === 'support' ||
        (await canManageCatalogStore(user, storeId));
      if (!allowed) throw forbidden('Not allowed to manage this store');
      if (!deps.replyOrderRating) throw conflict('Rating replies not wired', { code: 'RATING_REPLY_NOT_CONFIGURED' });
      const b = (req.body ?? {}) as { reply?: unknown };
      if (typeof b.reply !== 'string' || !b.reply.trim()) {
        throw badRequest('reply must be a non-empty string');
      }
      const updated = await deps.replyOrderRating(storeId, orderId, b.reply.trim().slice(0, 300));
      if (!updated) throw notFound('Rating');
      res.json(updated);
    }),
  );

  /** Partner Owner's Hub: trailing-window sales/orders + today by hour (no buyer identity). */
  catalogRoutes.get(
    '/stores/:storeId/report',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const storeId = req.params['storeId'] as string;
      if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
      if (!(user.role === 'admin' || user.role === 'support' || (await canManageCatalogStore(user, storeId)))) throw forbidden('Not allowed to view this store');
      const days =
        req.query['days'] !== undefined && req.query['days'] !== ''
          ? Number(req.query['days'])
          : 7;
      if (!Number.isInteger(days) || days < 1 || days > 30) {
        throw badRequest('days must be an integer 1–30');
      }
      const report = (await deps.getStoreReport?.(storeId, days)) ?? {
        windowDays: days,
        today: { salesPaisa: 0, orders: 0, cancelled: 0 },
        window: { salesPaisa: 0, orders: 0, cancelled: 0 },
        prevWindow: { salesPaisa: 0, orders: 0 },
        byHour: Array.from({ length: 24 }, () => 0),
        todayOps: {
          total: 0, open: 0, unaccepted: 0, preparing: 0, readyToDispatch: 0,
          inDelivery: 0, delivered: 0, cancelled: 0, revenuePaisa: 0, avgOrderPaisa: 0,
        },
      };
      res.json({ storeId, ...report });
    }),
  );

  /**
   * Partner business report across the selected outlets — the Swiggy
   * "All Outlets" card (one login, many restaurants, one set of numbers).
   * A partner only ever sees the outlets they own; `?storeIds=` narrows that
   * set and never widens it.
   */
  catalogRoutes.get(
    '/business/report',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (!['partner', 'manager', 'admin', 'support'].includes(user.role)) {
        throw forbidden('Business reports are restricted to partners, managers and operations staff');
      }
      const days =
        req.query['days'] !== undefined && req.query['days'] !== ''
          ? Number(req.query['days'])
          : 7;
      if (!Number.isInteger(days) || days < 1 || days > 30) {
        throw badRequest('days must be an integer 1–30');
      }
      const requested = String(req.query['storeIds'] ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter((s) => service.isUuid(s));
      const pick = (rows: { id: string; name: string }[]) =>
        requested.length ? rows.filter((r) => requested.includes(r.id)) : rows;

      let outlets: { id: string; name: string }[];
      if (user.role === 'partner') {
        const owned = await prisma.store.findMany({
          where: { partnerId: user.sub },
          select: { id: true, name: true },
          orderBy: { createdAt: 'asc' },
        });
        outlets = pick(owned);
      } else if (user.role === 'admin' || user.role === 'support') {
        const all = await prisma.store.findMany({
          select: { id: true, name: true },
          orderBy: { createdAt: 'asc' },
        });
        outlets = pick(all);
      } else {
        // Managers see only the outlet with a currently active, DB-backed
        // Staff assignment. Never infer financial access from a session storeId.
        if (!user.storeId || !(await canManageCatalogStore(user, user.storeId))) {
          throw forbidden('Not allowed to view this store business report');
        }
        const own = await prisma.store.findUnique({
          where: { id: user.storeId },
          select: { id: true, name: true },
        });
        outlets = own ? [own] : [];
      }
      const report =
        (outlets.length ? await deps.getBusinessReport?.(outlets.map((o) => o.id), days) : undefined) ?? {
          windowDays: days,
          today: { salesPaisa: 0, orders: 0, cancelled: 0 },
          window: { salesPaisa: 0, orders: 0, cancelled: 0 },
          prevWindow: { salesPaisa: 0, orders: 0 },
          byHour: Array.from({ length: 24 }, () => 0),
          byDay: Array.from({ length: days }, () => 0),
          prevByDay: Array.from({ length: days }, () => 0),
          todayOps: {
            total: 0, open: 0, unaccepted: 0, preparing: 0, readyToDispatch: 0,
            inDelivery: 0, delivered: 0, cancelled: 0, revenuePaisa: 0, avgOrderPaisa: 0,
          },
        };
      res.json({ outlets, days, ...report });
    }),
  );

  /** Partner customer ordinals: real per-buyer order counts (Zomato #n badge). */
  catalogRoutes.get(
    '/stores/:storeId/customer-counts',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const storeId = req.params['storeId'] as string;
      if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
      if (!(user.role === 'admin' || user.role === 'support' || (await canManageCatalogStore(user, storeId)))) throw forbidden('Not allowed to view this store');
      const buyerIds = String(req.query['buyerIds'] ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (buyerIds.length > 200) throw badRequest('buyerIds must contain at most 200 ids');
      if (!buyerIds.length || buyerIds.some((id) => !service.isUuid(id))) {
        throw badRequest('buyerIds must be a comma-separated list of UUIDs');
      }
      const counts = (await deps.getCustomerOrderCounts?.(storeId, buyerIds)) ?? {};
      res.json({ storeId, counts });
    }),
  );

  /** Partner dish ratings (shot-6 "View dish ratings"): per-product avg over rated orders. */
  catalogRoutes.get(
    '/stores/:storeId/dish-ratings',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const storeId = req.params['storeId'] as string;
      if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
      if (!(user.role === 'admin' || user.role === 'support' || (await canManageCatalogStore(user, storeId)))) throw forbidden('Not allowed to view this store');
      const limitNum = Number(req.query['limit'] ?? 10);
      const limit =
        Number.isInteger(limitNum) && limitNum >= 1 && limitNum <= 25 ? limitNum : 10;
      const dishes = (await deps.getDishRatings?.(storeId, limit)) ?? [];
      res.json({ storeId, dishes });
    }),
  );

  /** Explicit search endpoint (Typesense-ready response envelope). */
  catalogRoutes.get(
    '/catalog/search',
    requireAuth,
    asyncHandler(async (req, res) => {
      const storeId = req.query['storeId'] ? String(req.query['storeId']) : '';
      if (!service.isUuid(storeId)) throw badRequest('storeId query must be a UUID');
      const q = req.query['q'] ? String(req.query['q']) : undefined;
      const category = req.query['category'] ? String(req.query['category']) : undefined;
      const brand =
        req.query['brand'] !== undefined && req.query['brand'] !== ''
          ? String(req.query['brand']).slice(0, 64)
          : undefined;
      const categoryPrefix =
        req.query['categoryPrefix'] !== undefined && req.query['categoryPrefix'] !== ''
          ? String(req.query['categoryPrefix']).slice(0, 64)
          : undefined;
      const categorySuffix =
        !category &&
        !categoryPrefix &&
        req.query['categorySuffix'] !== undefined &&
        req.query['categorySuffix'] !== ''
          ? String(req.query['categorySuffix']).slice(0, 64)
          : undefined;
      // Stage 308
      const excludeCategory =
        !category &&
        req.query['excludeCategory'] !== undefined &&
        req.query['excludeCategory'] !== ''
          ? String(req.query['excludeCategory']).slice(0, 64)
          : undefined;
      // Stage 368
      const excludeCategoryPrefix =
        !category &&
        !categoryPrefix &&
        !excludeCategory &&
        req.query['excludeCategoryPrefix'] !== undefined &&
        req.query['excludeCategoryPrefix'] !== ''
          ? String(req.query['excludeCategoryPrefix']).slice(0, 64)
          : undefined;
      // Stage 388
      const excludeCategorySuffix =
        !category &&
        !categoryPrefix &&
        !categorySuffix &&
        !excludeCategory &&
        !excludeCategoryPrefix &&
        req.query['excludeCategorySuffix'] !== undefined &&
        req.query['excludeCategorySuffix'] !== ''
          ? String(req.query['excludeCategorySuffix']).slice(0, 64)
          : undefined;
      // Stage 408
      const excludeCategoryContains =
        !category &&
        !categoryPrefix &&
        !categorySuffix &&
        !excludeCategory &&
        !excludeCategoryPrefix &&
        !excludeCategorySuffix &&
        req.query['excludeCategoryContains'] !== undefined &&
        req.query['excludeCategoryContains'] !== ''
          ? String(req.query['excludeCategoryContains']).slice(0, 64)
          : undefined;
      // Stage 428
      const nameContains =
        req.query['nameContains'] !== undefined && req.query['nameContains'] !== ''
          ? String(req.query['nameContains']).slice(0, 64)
          : undefined;
      const categoryContains =
        !category &&
        !categoryPrefix &&
        !categorySuffix &&
        !excludeCategoryContains &&
        req.query['categoryContains'] !== undefined &&
        req.query['categoryContains'] !== ''
          ? String(req.query['categoryContains']).slice(0, 64)
          : undefined;
      // Stage 448
      const descriptionContains =
        req.query['descriptionContains'] !== undefined &&
        req.query['descriptionContains'] !== ''
          ? String(req.query['descriptionContains']).slice(0, 64)
          : undefined;
      const excludeNameContains =
        req.query['excludeNameContains'] !== undefined &&
        req.query['excludeNameContains'] !== ''
          ? String(req.query['excludeNameContains']).slice(0, 64)
          : undefined;
      // Stage 492
      const name =
        req.query['name'] !== undefined && req.query['name'] !== ''
          ? String(req.query['name']).slice(0, 64)
          : undefined;
      // Stage 499
      const excludeName =
        !name &&
        req.query['excludeName'] !== undefined &&
        req.query['excludeName'] !== ''
          ? String(req.query['excludeName']).slice(0, 64)
          : undefined;
      const namePrefix =
        !name &&
        req.query['namePrefix'] !== undefined &&
        req.query['namePrefix'] !== ''
          ? String(req.query['namePrefix']).slice(0, 64)
          : undefined;
      const nameSuffix =
        !name &&
        !namePrefix &&
        req.query['nameSuffix'] !== undefined &&
        req.query['nameSuffix'] !== ''
          ? String(req.query['nameSuffix']).slice(0, 64)
          : undefined;
      // Stage 328
      const excludeNamePrefix =
        !namePrefix &&
        req.query['excludeNamePrefix'] !== undefined &&
        req.query['excludeNamePrefix'] !== ''
          ? String(req.query['excludeNamePrefix']).slice(0, 64)
          : undefined;
      // Stage 348
      const excludeNameSuffix =
        !namePrefix &&
        !nameSuffix &&
        !excludeNamePrefix &&
        req.query['excludeNameSuffix'] !== undefined &&
        req.query['excludeNameSuffix'] !== ''
          ? String(req.query['excludeNameSuffix']).slice(0, 64)
          : undefined;
      const descriptionPrefix =
        req.query['descriptionPrefix'] !== undefined &&
        req.query['descriptionPrefix'] !== ''
          ? String(req.query['descriptionPrefix']).slice(0, 64)
          : undefined;
      const descriptionSuffix =
        !descriptionPrefix &&
        req.query['descriptionSuffix'] !== undefined &&
        req.query['descriptionSuffix'] !== ''
          ? String(req.query['descriptionSuffix']).slice(0, 64)
          : undefined;
      // Stage 463/464
      const excludeDescriptionContains =
        !descriptionContains &&
        !descriptionPrefix &&
        !descriptionSuffix &&
        req.query['excludeDescriptionContains'] !== undefined &&
        req.query['excludeDescriptionContains'] !== ''
          ? String(req.query['excludeDescriptionContains']).slice(0, 64)
          : undefined;
      const description =
        !descriptionContains &&
        !descriptionPrefix &&
        !descriptionSuffix &&
        !excludeDescriptionContains &&
        req.query['description'] !== undefined &&
        req.query['description'] !== ''
          ? String(req.query['description']).slice(0, 128)
          : undefined;
      // Stage 521
      const excludeDescription =
        !description &&
        req.query['excludeDescription'] !== undefined &&
        req.query['excludeDescription'] !== ''
          ? String(req.query['excludeDescription']).slice(0, 128)
          : undefined;
      // Stage 474/475
      const excludeDescriptionPrefix =
        !descriptionContains &&
        !descriptionPrefix &&
        !descriptionSuffix &&
        !description &&
        req.query['excludeDescriptionPrefix'] !== undefined &&
        req.query['excludeDescriptionPrefix'] !== ''
          ? String(req.query['excludeDescriptionPrefix']).slice(0, 64)
          : undefined;
      const excludeDescriptionSuffix =
        !descriptionContains &&
        !descriptionPrefix &&
        !descriptionSuffix &&
        !description &&
        !excludeDescriptionPrefix &&
        req.query['excludeDescriptionSuffix'] !== undefined &&
        req.query['excludeDescriptionSuffix'] !== ''
          ? String(req.query['excludeDescriptionSuffix']).slice(0, 64)
          : undefined;
      // Stage 490
      const productId =
        req.query['productId'] !== undefined && req.query['productId'] !== ''
          ? String(req.query['productId']).slice(0, 64)
          : undefined;
      const productIdPrefix =
        !productId &&
        req.query['productIdPrefix'] !== undefined &&
        req.query['productIdPrefix'] !== ''
          ? String(req.query['productIdPrefix']).slice(0, 64)
          : undefined;
      const productIdSuffix =
        !productId &&
        !productIdPrefix &&
        req.query['productIdSuffix'] !== undefined &&
        req.query['productIdSuffix'] !== ''
          ? String(req.query['productIdSuffix']).slice(0, 64)
          : undefined;
      const rawCat = String(req.query['hasCategory'] ?? '').toLowerCase();
      let hasCategory: boolean | undefined;
      if (rawCat === 'true' || rawCat === '1' || rawCat === 'yes') hasCategory = true;
      else if (rawCat === 'false' || rawCat === '0' || rawCat === 'no') hasCategory = false;
      const rawDesc = String(req.query['hasDescription'] ?? '').toLowerCase();
      let hasDescription: boolean | undefined;
      if (rawDesc === 'true' || rawDesc === '1' || rawDesc === 'yes') hasDescription = true;
      else if (rawDesc === 'false' || rawDesc === '0' || rawDesc === 'no') hasDescription = false;
      const rawIn = String(req.query['inStock'] ?? '').toLowerCase();
      const inStock = rawIn === 'true' || rawIn === '1' || rawIn === 'yes';
      const sortRaw = req.query['sort'] ? String(req.query['sort']) : undefined;
      const sort = service.parseProductSort(sortRaw);
      if (sortRaw && !sort) {
        throw badRequest('sort must be name, price_asc, or price_desc');
      }
      const pq = parseProductQueryExtras(req);
      res.json(
        await service.searchProducts(
          storeId,
          {
            q,
            category,
            brand,
            categoryPrefix,
            categorySuffix,
            excludeCategory,
            excludeCategoryPrefix,
            excludeCategorySuffix,
            excludeCategoryContains,
            name,
            excludeName,
            nameContains,
            categoryContains,
            descriptionContains,
            excludeNameContains,
            excludeDescriptionContains,
            excludeDescriptionPrefix,
            excludeDescriptionSuffix,
            description,
            excludeDescription,
            namePrefix,
            nameSuffix,
            excludeNamePrefix,
            excludeNameSuffix,
            descriptionPrefix,
            descriptionSuffix,
            productId,
            productIdPrefix,
            productIdSuffix,
            hasCategory,
            hasDescription,
            inStock,
            sort,
            ...pq,
          },
          deps,
        ),
      );
    }),
  );

  /**
   * Buyer App global search — cross-store products + matched stores.
   * Mode scopes the store pool (food = cuisine set, grocery = null).
   */
  catalogRoutes.get(
    '/catalog/search/global',
    requireAuth,
    asyncHandler(async (req, res) => {
      const modeRaw =
        req.query['mode'] !== undefined && req.query['mode'] !== ''
          ? String(req.query['mode'])
          : undefined;
      if (modeRaw && modeRaw !== 'food' && modeRaw !== 'grocery') {
        throw badRequest('mode must be food or grocery');
      }
      const q = req.query['q'] ? String(req.query['q']) : undefined;
      const category = req.query['category'] ? String(req.query['category']) : undefined;
      const brand =
        req.query['brand'] !== undefined && req.query['brand'] !== ''
          ? String(req.query['brand']).slice(0, 64)
          : undefined;
      const rawIn = String(req.query['inStock'] ?? '').toLowerCase();
      const inStock = rawIn === 'true' || rawIn === '1' || rawIn === 'yes';
      const sortRaw = req.query['sort'] ? String(req.query['sort']) : undefined;
      const sort =
        sortRaw === 'relevance' ? 'relevance' : service.parseProductSort(sortRaw);
      if (sortRaw && !sort) {
        throw badRequest('sort must be relevance, name, price_asc, or price_desc');
      }
      const pq = parseProductQueryExtras(req);
      res.json(
        await service.searchGlobal(
          {
            q,
            mode: modeRaw === 'food' || modeRaw === 'grocery' ? modeRaw : undefined,
            category,
            brand,
            inStock,
            sort,
            minPricePaisa: pq.minPricePaisa,
            maxPricePaisa: pq.maxPricePaisa,
            limit: pq.limit,
            offset: pq.offset,
          },
          deps,
        ),
      );
    }),
  );

  // Partner catalog write (SPEC Option B backend; UI stays read-only until wired)
  catalogRoutes.post(
    '/stores/:storeId/products',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const storeId = req.params['storeId'] as string;
      if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
      const allowed = user.role === 'admin' || (await canManageCatalogStore(user, storeId));
      if (!allowed) throw forbidden('Not allowed to add products for this store');
      const store = await prisma.store.findUnique({ where: { id: storeId }, select: { id: true } });
      if (!store) throw notFound('Store');
      const data = parseProductWriteBody(req.body, { requireName: true });
      const product = await prisma.product.create({ data: { ...data, storeId } });
      res.status(201).json(product);
    }),
  );

  catalogRoutes.patch(
    '/products/:productId',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const productId = req.params['productId'] as string;
      if (!service.isUuid(productId)) throw badRequest('productId must be a UUID');
      const existing = await prisma.product.findUnique({ where: { id: productId }, select: { storeId: true } });
      if (!existing) throw notFound('Product');
      const allowed =
        user.role === 'admin' ||
        (await canManageCatalogStore(user, existing.storeId));
      if (!allowed) throw forbidden('Not allowed to edit this product');
      const data = parseProductWriteBody(req.body, { requireName: false });
      if (Object.keys(data).length === 0) throw badRequest('no updatable fields');
      const product = await prisma.product.update({ where: { id: productId }, data });
      res.json(product);
    }),
  );

  // GET /stores/:storeId/categories — list all category configs for a store
  catalogRoutes.get('/stores/:storeId/categories', requireAuth, asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const storeId = req.params['storeId'] as string;
    if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
    const allowed = user.role === 'admin' || (await canManageCatalogStore(user, storeId));
    if (!allowed) throw forbidden('Not allowed to manage this store');
    const configs = await prisma.categoryConfig.findMany({ where: { storeId }, orderBy: { sortOrder: 'asc' } });
    res.json(configs);
  }));

  // PUT /stores/:storeId/categories/:name — create or update category config
  catalogRoutes.put('/stores/:storeId/categories/:name', requireAuth, asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const storeId = req.params['storeId'] as string;
    const name = req.params['name'] as string;
    if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
    const allowed = user.role === 'admin' || (await canManageCatalogStore(user, storeId));
    if (!allowed) throw forbidden('Not allowed to manage this store');
    const b = req.body as Record<string, unknown>;
    if (b.listed !== undefined && typeof b.listed !== 'boolean') throw badRequest('listed must be a boolean');
    const listed = b.listed !== undefined ? b.listed : true;
    const sortOrder = b.sortOrder !== undefined ? Number(b.sortOrder) : 0;
    if (!Number.isInteger(sortOrder) || sortOrder < -10000 || sortOrder > 10000) throw badRequest('sortOrder must be an integer between -10000 and 10000');
    const timings = b.timings !== undefined ? b.timings : Prisma.JsonNull;
    const config = await prisma.categoryConfig.upsert({
      where: { storeId_name: { storeId, name } },
      update: { listed, sortOrder, timings: timings as Prisma.InputJsonValue },
      create: { storeId, name, listed, sortOrder, timings: timings as Prisma.InputJsonValue },
    });
    res.json(config);
  }));

  // PATCH /stores/:storeId/rush-hour — toggle rush hour mode
  catalogRoutes.patch('/stores/:storeId/rush-hour', requireAuth, asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const storeId = req.params['storeId'] as string;
    if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
    const allowed = user.role === 'admin' || (await canManageCatalogStore(user, storeId));
    if (!allowed) throw forbidden('Not allowed to manage this store');
    const b = req.body as Record<string, unknown>;
    if (b.rushHourActive !== undefined && typeof b.rushHourActive !== 'boolean') throw badRequest('rushHourActive must be a boolean');
    const rushHourActive = b.rushHourActive !== undefined ? b.rushHourActive : true;
    const rushHourExtraMinutes = b.rushHourExtraMinutes !== undefined ? Number(b.rushHourExtraMinutes) : 15;
    if (!Number.isInteger(rushHourExtraMinutes) || rushHourExtraMinutes < 0 || rushHourExtraMinutes > 180) throw badRequest('rushHourExtraMinutes must be an integer between 0 and 180');
    const store = await prisma.store.update({ where: { id: storeId }, data: { rushHourActive, rushHourExtraMinutes } });
    res.json(store);
  }));

  // POST /stores/:storeId/products/:productId/variants — add a variant
  catalogRoutes.post('/stores/:storeId/products/:productId/variants', requireAuth, asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const storeId = req.params['storeId'] as string;
    const productId = req.params['productId'] as string;
    if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
    if (!service.isUuid(productId)) throw badRequest('productId must be a UUID');
    const allowed = user.role === 'admin' || (await canManageCatalogStore(user, storeId));
    if (!allowed) throw forbidden('Not allowed to manage this store');
    const existing = await prisma.product.findUnique({ where: { id: productId } });
    if (!existing || existing.storeId !== storeId) throw notFound('Product');
    const b = req.body as Record<string, unknown>;
    const name = String(b.name ?? '').trim().slice(0, 200);
    const pricePaisa = Number(b.pricePaisa);
    const variantLabel = String(b.variantLabel ?? '').trim().slice(0, 50);
    if (!name) throw badRequest('name must be a non-empty string');
    if (!Number.isInteger(pricePaisa) || pricePaisa < 1) throw badRequest('pricePaisa must be an integer ≥ 1');
    const variantGroupId = existing.variantGroupId ?? existing.id;
    const variant = await prisma.product.create({
      data: {
        storeId,
        name,
        pricePaisa,
        description: existing.description,
        category: existing.category,
        variantGroupId,
        variantLabel,
        veg: existing.veg,
        imageUrl: existing.imageUrl,
      },
    });
    res.status(201).json(variant);
  }));

  // GET /stores/:storeId/addons — the store's add-on groups (Swiggy's menu
  // screen has an "Add-ons" tab next to "Menu Items").
  catalogRoutes.get('/stores/:storeId/addons', requireAuth, asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const storeId = req.params['storeId'] as string;
    if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
    const allowed =
      user.role === 'admin' ||
      user.role === 'buyer' ||
      user.role === 'support' ||
      (await canManageCatalogStore(user, storeId));
    if (!allowed) throw forbidden('Not allowed to view this store');
    const rows = await prisma.addon.findMany({
      where: { storeId },
      orderBy: [{ name: 'asc' }, { createdAt: 'asc' }],
    });
    // Buyers/support see active add-ons only; owners also see the inactive ones.
    const visible = user.role === 'buyer' || user.role === 'support' ? rows.filter((a) => a.active) : rows;
    // Group by name: the add-on is the product of it (e.g. "Extra Cheese").
    const groups = new Map<string, { name: string; count: number; pricePaisa: number; products: number }>();
    for (const a of visible) {
      const g = groups.get(a.name) ?? { name: a.name, count: 0, pricePaisa: a.pricePaisa, products: 0 };
      g.count += 1;
      g.products += 1;
      groups.set(a.name, g);
    }
    res.json({ addons: [...groups.values()] });
  }));

  // GET /stores/:storeId/products/:productId/addons — list add-ons
  catalogRoutes.get('/stores/:storeId/products/:productId/addons', requireAuth, asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const storeId = req.params['storeId'] as string;
    const productId = req.params['productId'] as string;
    if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
    if (!service.isUuid(productId)) throw badRequest('productId must be a UUID');
    const allowed =
      user.role === 'admin' ||
      user.role === 'buyer' ||
      user.role === 'support' ||
      (await canManageCatalogStore(user, storeId));
    if (!allowed) throw forbidden('Not allowed to view this store');
    const addons = await prisma.addon.findMany({ where: { productId, storeId }, orderBy: { createdAt: 'asc' } });
    // Buyers (and support) see only active add-ons; owners get inactive for editing too.
    res.json(user.role === 'buyer' || user.role === 'support' ? addons.filter((a) => a.active) : addons);
  }));

  // POST /stores/:storeId/products/:productId/addons — create add-on
  catalogRoutes.post('/stores/:storeId/products/:productId/addons', requireAuth, asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const storeId = req.params['storeId'] as string;
    const productId = req.params['productId'] as string;
    if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
    if (!service.isUuid(productId)) throw badRequest('productId must be a UUID');
    const allowed = user.role === 'admin' || (await canManageCatalogStore(user, storeId));
    if (!allowed) throw forbidden('Not allowed to manage this store');
    const existing = await prisma.product.findUnique({ where: { id: productId } });
    if (!existing || existing.storeId !== storeId) throw notFound('Product');
    const b = req.body as Record<string, unknown>;
    const name = String(b.name ?? '').trim().slice(0, 200);
    const pricePaisa = Number(b.pricePaisa);
    if (!name) throw badRequest('name must be a non-empty string');
    if (!Number.isInteger(pricePaisa) || pricePaisa < 0) throw badRequest('pricePaisa must be an integer ≥ 0');
    const addon = await prisma.addon.create({ data: { storeId, productId, name, pricePaisa } });
    res.status(201).json(addon);
  }));

  // PATCH /addons/:id — update add-on
  catalogRoutes.patch('/addons/:id', requireAuth, asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const id = req.params['id'] as string;
    if (!service.isUuid(id)) throw badRequest('id must be a UUID');
    const addon = await prisma.addon.findUnique({ where: { id } });
    if (!addon) throw notFound('Addon');
    const allowed = user.role === 'admin' || (await canManageCatalogStore(user, addon.storeId));
    if (!allowed) throw forbidden('Not allowed to edit this add-on');
    const b = req.body as Record<string, unknown>;
    const data: Record<string, unknown> = {};
    if (b.name !== undefined) data.name = String(b.name).trim().slice(0, 200);
    if (b.pricePaisa !== undefined) {
      const pricePaisa = Number(b.pricePaisa);
      if (!Number.isInteger(pricePaisa) || pricePaisa < 0) throw badRequest('pricePaisa must be an integer ≥ 0');
      data.pricePaisa = pricePaisa;
    }
    if (b.active !== undefined) {
      if (typeof b.active !== 'boolean') throw badRequest('active must be a boolean');
      data.active = b.active;
    }
    const updated = await prisma.addon.update({ where: { id }, data });
    res.json(updated);
  }));

  // DELETE /addons/:id — delete add-on
  catalogRoutes.delete('/addons/:id', requireAuth, asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const id = req.params['id'] as string;
    if (!service.isUuid(id)) throw badRequest('id must be a UUID');
    const addon = await prisma.addon.findUnique({ where: { id } });
    if (!addon) throw notFound('Addon');
    const allowed = user.role === 'admin' || (await canManageCatalogStore(user, addon.storeId));
    if (!allowed) throw forbidden('Not allowed to delete this add-on');
    await prisma.addon.delete({ where: { id } });
    res.json({ deleted: true });
  }));

  // GET /stores/:storeId/staff — list staff
  catalogRoutes.get(
    '/stores/:storeId/staff',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const storeId = req.params['storeId'] as string;
      if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
      if (!(await canManageCatalogStore(user, storeId))) throw forbidden('Not allowed to manage this store');
      const staff = await prisma.staff.findMany({ where: { storeId }, orderBy: { createdAt: 'asc' } });
      res.json(staff);
    }),
  );

  // POST /stores/:storeId/staff — add staff
  catalogRoutes.post(
    '/stores/:storeId/staff',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const storeId = req.params['storeId'] as string;
      if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
      if (!(await canManageCatalogStore(user, storeId))) throw forbidden('Not allowed to manage this store');
      const b = req.body as Record<string, unknown>;
      const name = String(b.name ?? '').trim().slice(0, 100);
      const phone = b.phone !== undefined ? String(b.phone).slice(0, 20) : null;
      const role = b.role !== undefined ? parseStaffRole(b.role) : 'kitchen';
      if (!name) throw badRequest('name must be a non-empty string');
      if (!canManageStaffIdentity(user) && role !== 'kitchen') {
        throw forbidden('Only administrators can assign non-kitchen staff roles');
      }
      let userId: string | null | undefined;
      if (b.userId !== undefined) {
        if (!canManageStaffIdentity(user)) throw forbidden('Only administrators can link staff accounts');
        if (b.userId === null) userId = null;
        else {
          userId = String(b.userId);
          if (!service.isUuid(userId)) throw badRequest('userId must be a UUID');
          const account = await prisma.user.findUnique({ where: { id: userId }, select: { deletedAt: true } });
          if (!account || account.deletedAt) throw badRequest('userId must reference an active user');
        }
      }
      let member;
      try {
        member = await prisma.staff.create({
          data: { storeId, name, phone, role, ...(userId !== undefined ? { userId } : {}) },
        });
      } catch (err) {
        if ((err as { code?: string })?.code === 'P2002') {
          throw conflict('Staff account mapping already exists for this store', { code: 'STAFF_MAPPING_CONFLICT', storeId });
        }
        throw err;
      }
      res.status(201).json(member);
    }),
  );

  // PATCH /stores/:storeId/staff/:id — update staff
  catalogRoutes.patch(
    '/stores/:storeId/staff/:id',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const storeId = req.params['storeId'] as string;
      const id = req.params['id'] as string;
      if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
      if (!service.isUuid(id)) throw badRequest('id must be a UUID');
      if (!(await canManageCatalogStore(user, storeId))) throw forbidden('Not allowed to manage this store');
      const member = await prisma.staff.findFirst({ where: { id, storeId } });
      if (!member) throw notFound('Staff');
      const b = req.body as Record<string, unknown>;
      const data: Record<string, unknown> = {};
      if (b.name !== undefined) data.name = String(b.name).trim().slice(0, 100);
      if (b.phone !== undefined) data.phone = String(b.phone).slice(0, 20);
      if (b.role !== undefined) {
        if (!canManageStaffIdentity(user)) throw forbidden('Only administrators can change staff roles');
        data.role = parseStaffRole(b.role);
      }
      if (b.active !== undefined) {
        if (typeof b.active !== 'boolean') throw badRequest('active must be a boolean');
        // Deactivation is an operational safety action; reactivation restores access
        // and must be performed by an administrator after verifying the account.
        if (b.active === true && !canManageStaffIdentity(user)) {
          throw forbidden('Only administrators can reactivate staff');
        }
        data.active = b.active;
      }
      if (b.userId !== undefined) {
        if (!canManageStaffIdentity(user)) throw forbidden('Only administrators can link staff accounts');
        if (b.userId === null) data.userId = null;
        else {
          const uid = String(b.userId);
          if (!service.isUuid(uid)) throw badRequest('userId must be a UUID');
          const account = await prisma.user.findUnique({ where: { id: uid }, select: { deletedAt: true } });
          if (!account || account.deletedAt) throw badRequest('userId must reference an active user');
          data.userId = uid;
        }
      }
      let updated;
      try {
        updated = await prisma.staff.update({ where: { id }, data });
      } catch (err) {
        if ((err as { code?: string })?.code === 'P2002') {
          throw conflict('Staff account mapping already exists for this store', { code: 'STAFF_MAPPING_CONFLICT', storeId });
        }
        throw err;
      }
      res.json(updated);
    }),
  );

  // DELETE /stores/:storeId/staff/:id — remove staff
  catalogRoutes.delete(
    '/stores/:storeId/staff/:id',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const storeId = req.params['storeId'] as string;
      const id = req.params['id'] as string;
      if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
      if (!service.isUuid(id)) throw badRequest('id must be a UUID');
      if (!(await canManageCatalogStore(user, storeId))) throw forbidden('Not allowed to manage this store');
      const member = await prisma.staff.findFirst({ where: { id, storeId } });
      if (!member) throw notFound('Staff');
      await prisma.staff.delete({ where: { id } });
      res.json({ deleted: true });
    }),
  );

  // GET /stores/:storeId/leaves — list leaves
  catalogRoutes.get(
    '/stores/:storeId/leaves',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const storeId = req.params['storeId'] as string;
      if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
      if (!(await canManageCatalogStore(user, storeId))) throw forbidden('Not allowed to manage this store');
      const leaves = await prisma.leaveSchedule.findMany({ where: { storeId }, orderBy: { startDate: 'asc' } });
      res.json(leaves);
    }),
  );

  // POST /stores/:storeId/leaves — create leave
  catalogRoutes.post(
    '/stores/:storeId/leaves',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const storeId = req.params['storeId'] as string;
      if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
      if (!(await canManageCatalogStore(user, storeId))) throw forbidden('Not allowed to manage this store');
      const b = req.body as Record<string, unknown>;
      const label = String(b.label ?? '').trim().slice(0, 100);
      const startDate = new Date(String(b.startDate ?? ''));
      const endDate = new Date(String(b.endDate ?? ''));
      const reason = b.reason !== undefined ? String(b.reason).slice(0, 200) : null;
      if (!label) throw badRequest('label must be a non-empty string');
      if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) throw badRequest('startDate and endDate must be valid dates');
      if (endDate < startDate) throw badRequest('endDate must be ≥ startDate');
      const leave = await prisma.leaveSchedule.create({ data: { storeId, label, startDate, endDate, reason } });
      res.status(201).json(leave);
    }),
  );

  // DELETE /stores/:storeId/leaves/:id — delete leave
  catalogRoutes.delete(
    '/stores/:storeId/leaves/:id',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const storeId = req.params['storeId'] as string;
      const id = req.params['id'] as string;
      if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
      if (!service.isUuid(id)) throw badRequest('id must be a UUID');
      if (!(await canManageCatalogStore(user, storeId))) throw forbidden('Not allowed to manage this store');
      const leave = await prisma.leaveSchedule.findFirst({ where: { id, storeId } });
      if (!leave) throw notFound('Leave');
      await prisma.leaveSchedule.delete({ where: { id } });
      res.json({ deleted: true });
    }),
  );

  // GET /stores/:storeId/metrics — business metrics (AOV, bad orders, dish trends, funnel)
  catalogRoutes.get(
    '/stores/:storeId/metrics',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const storeId = req.params['storeId'] as string;
      if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
      if (!(user.role === 'admin' || user.role === 'support' || (await canManageCatalogStore(user, storeId)))) throw forbidden('Not allowed to view this store');
      const days =
        req.query['days'] !== undefined && req.query['days'] !== ''
          ? Number(req.query['days'])
          : 7;
      if (!Number.isInteger(days) || days < 1 || days > 90) {
        throw badRequest('days must be an integer 1–90');
      }
      const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
      const orders = await prisma.order.findMany({
        where: { storeId, createdAt: { gte: since } },
        include: { items: true },
      });
      const delivered = orders.filter((o) => o.status === 'DELIVERED');
      const cancelled = orders.filter((o) => o.status === 'CANCELLED' || o.status === 'REFUNDED');
      const totalSalesPaisa = delivered.reduce((s, o) => s + o.totalPaisa, 0);
      const aovPaisa = delivered.length > 0 ? Math.round(totalSalesPaisa / delivered.length) : 0;
      const badOrders = cancelled.length;
      // Dish trends: top products by quantity (OrderItem has no name — key by productId).
      const dishMap = new Map<string, { name: string; qty: number }>();
      for (const o of delivered) {
        for (const item of o.items) {
          const name = short(item.productId);
          const entry = dishMap.get(name) ?? { name, qty: 0 };
          entry.qty += item.quantity;
          dishMap.set(name, entry);
        }
      }
      const dishTrends = [...dishMap.values()].sort((a, b) => b.qty - a.qty).slice(0, 10);
      // Customer funnel
      const uniqueBuyers = new Set(orders.map((o) => o.buyerId)).size;
      const returningBuyers = new Set(
        delivered.filter((o) => orders.filter((x) => x.buyerId === o.buyerId).length > 1).map((o) => o.buyerId),
      ).size;
      res.json({
        days,
        totalOrders: orders.length,
        deliveredOrders: delivered.length,
        cancelledOrders: cancelled.length,
        totalSalesPaisa,
        aovPaisa,
        badOrders,
        dishTrends,
        customerFunnel: { uniqueBuyers, returningBuyers },
      });
    }),
  );

  // PATCH /stores/:storeId/outlet-info — update outlet info (FSSAI, bank details)
  catalogRoutes.patch(
    '/stores/:storeId/outlet-info',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const storeId = req.params['storeId'] as string;
      if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
      if (!(await canManageCatalogStore(user, storeId))) throw forbidden('Not allowed to manage this store');
      const b = req.body as Record<string, unknown>;
      const data: Record<string, unknown> = {};
      if (b.fssaiNumber !== undefined) data.fssaiNumber = String(b.fssaiNumber).slice(0, 20);
      if (b.bankDetails !== undefined) data.bankDetails = b.bankDetails;
      if (b.name !== undefined) data.name = String(b.name).trim().slice(0, 100);
      if (b.location !== undefined) data.location = String(b.location).trim().slice(0, 200);
      const store = await prisma.store.update({ where: { id: storeId }, data });
      res.json(store);
    }),
  );

  // Zomato parity: Help centre (support cases)
  catalogRoutes.get('/stores/:storeId/support-cases', requireAuth, asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const storeId = req.params['storeId'] as string;
    if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
    const allowed = user.role === 'admin' || (await canManageCatalogStore(user, storeId));
    if (!allowed) throw forbidden('Not allowed to manage this store');
    const cases = await prisma.supportCase.findMany({
      where: { storeId },
      orderBy: { createdAt: 'desc' },
      include: { messages: true },
    });
    res.json(cases.map((c) => projectSupportCase(c)));
  }));

  catalogRoutes.post('/stores/:storeId/support-cases', requireAuth, asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const storeId = req.params['storeId'] as string;
    if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
    const allowed = user.role === 'admin' || (await canManageCatalogStore(user, storeId));
    if (!allowed) throw forbidden('Not allowed to manage this store');
    const b = req.body as Record<string, unknown>;
    const subject = String(b.subject ?? b.title ?? '').trim().slice(0, 200);
    const message = typeof b.message === 'string' ? b.message.trim().slice(0, 1000) : '';
    if (!subject) throw badRequest('subject must be a non-empty string');
    const rawKey = String(
      req.headers['idempotency-key'] ?? b.idempotencyKey ?? b.requestKey ?? '',
    ).trim();
    if (rawKey && (rawKey.length > 128 || !/^[A-Za-z0-9._:-]+$/.test(rawKey))) {
      throw badRequest('idempotencyKey must be 1-128 chars of [A-Za-z0-9._:-]');
    }
    const idempotencyKey = rawKey;
    const { createHash } = await import('node:crypto');
    const fingerprint = createHash('sha256')
      .update(JSON.stringify({ subject, message }))
      .digest('hex');
    if (idempotencyKey) {
      const existing = await prisma.supportCase.findFirst({
        where: { storeId, idempotencyKey },
        include: { messages: true },
      });
      if (existing) {
        if (existing.idempotencyHash && existing.idempotencyHash !== fingerprint) {
          throw conflict('Idempotency-Key already used with a different request');
        }
        res.status(200).json(existing);
        return;
      }
    }
    let supportCase;
    try {
      supportCase = await prisma.$transaction(async (tx) => {
        return tx.supportCase.create({
          data: {
            storeId,
            subject,
            status: 'OPEN',
            intent: 'other',
            idempotencyKey: idempotencyKey || null,
            idempotencyHash: idempotencyKey ? fingerprint : null,
            ...(message
              ? { messages: { create: { authorId: user.sub, authorRole: user.role, body: message, idempotencyKey: idempotencyKey || null, idempotencyHash: idempotencyKey ? fingerprint : null } } }
              : {}),
          },
          include: { messages: true },
        });
      });
    } catch (e) {
      // Concurrent create with the same key: read back the winning row.
      if (idempotencyKey && (e as { code?: string })?.code === 'P2002') {
        const existing = await prisma.supportCase.findFirst({
          where: { storeId, idempotencyKey },
          include: { messages: true },
        });
        if (existing) {
          if (existing.idempotencyHash && existing.idempotencyHash !== fingerprint) {
            throw conflict('Idempotency-Key already used with a different request');
          }
          res.status(200).json(projectSupportCase(existing));
          return;
        }
      }
      throw e;
    }
    res.status(201).json(projectSupportCase(supportCase));
  }));

  catalogRoutes.get('/stores/:storeId/support-cases/:id', requireAuth, asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const id = req.params['id'] as string;
    if (!service.isUuid(id)) throw badRequest('id must be a UUID');
    const supportCase = await prisma.supportCase.findUnique({ where: { id }, include: { messages: true } });
    if (!supportCase) throw notFound('SupportCase');
    const allowed = user.role === 'admin' || user.role === 'support' || (await canManageCatalogStore(user, supportCase.storeId));
    if (!allowed) throw forbidden('Not allowed to view this support case');
    res.json(projectSupportCase(supportCase));
  }));

  // Zomato parity: merchant reply thread on a store case (SupportCaseMessage).
  catalogRoutes.post('/stores/:storeId/support-cases/:id/messages', requireAuth, asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const storeId = req.params['storeId'] as string;
    const id = req.params['id'] as string;
    if (!service.isUuid(storeId)) throw badRequest('storeId must be a UUID');
    if (!service.isUuid(id)) throw badRequest('id must be a UUID');
    const supportCase = await prisma.supportCase.findUnique({ where: { id }, include: { messages: true } });
    if (!supportCase) throw notFound('SupportCase');
    if (supportCase.storeId && supportCase.storeId !== storeId) throw forbidden('Store mismatch');
    const allowed = user.role === 'admin' || user.role === 'support' || (await canManageCatalogStore(user, supportCase.storeId));
    if (!allowed) throw forbidden('Not allowed to reply on this support case');
    const message = typeof (req.body ?? {}).message === 'string'
      ? String((req.body as Record<string, unknown>).message).trim().slice(0, 1000)
      : typeof (req.body ?? {}).body === 'string'
        ? String((req.body as Record<string, unknown>).body).trim().slice(0, 1000)
        : '';
    if (!message) throw badRequest('message must be a non-empty string');
    const rawReplyKey = String(
      req.headers['idempotency-key'] ?? (req.body as Record<string, unknown>)?.idempotencyKey ?? '',
    ).trim();
    if (rawReplyKey && (rawReplyKey.length > 128 || !/^[A-Za-z0-9._:-]+$/.test(rawReplyKey))) {
      throw badRequest('idempotencyKey must be 1-128 chars of [A-Za-z0-9._:-]');
    }
    const idempotencyKey = rawReplyKey;
    const { createHash } = await import('node:crypto');
    const fingerprint = createHash('sha256').update(JSON.stringify({ message })).digest('hex');
    if (idempotencyKey) {
      const existing = await prisma.supportCaseMessage.findFirst({
        where: { caseId: id, authorId: user.sub, idempotencyKey },
      });
      if (existing) {
        if (existing.idempotencyHash && existing.idempotencyHash !== fingerprint) {
          throw conflict('Idempotency-Key already used with a different request');
        }
        const refreshed = await prisma.supportCase.findUnique({ where: { id }, include: { messages: true } });
        res.status(200).json(projectSupportCase(refreshed));
        return;
      }
    }
    try {
      await prisma.supportCaseMessage.create({
        data: {
          caseId: id,
          authorId: user.sub,
          authorRole: user.role,
          body: message,
          idempotencyKey: idempotencyKey || null,
          idempotencyHash: idempotencyKey ? fingerprint : null,
        },
      });
    } catch (e) {
      if (idempotencyKey && (e as { code?: string })?.code === 'P2002') {
        const existing = await prisma.supportCaseMessage.findFirst({
          where: { caseId: id, authorId: user.sub, idempotencyKey },
        });
        if (existing) {
          if (existing.idempotencyHash && existing.idempotencyHash !== fingerprint) {
            throw conflict('Idempotency-Key already used with a different request');
          }
          const refreshed = await prisma.supportCase.findUnique({ where: { id }, include: { messages: true } });
          res.status(200).json(projectSupportCase(refreshed));
          return;
        }
      }
      throw e;
    }
    res.status(201).json(
      projectSupportCase(await prisma.supportCase.findUnique({ where: { id }, include: { messages: true } })),
    );
  }));

  catalogRoutes.patch('/stores/:storeId/support-cases/:id', requireAuth, asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const id = req.params['id'] as string;
    if (!service.isUuid(id)) throw badRequest('id must be a UUID');
    const supportCase = await prisma.supportCase.findUnique({ where: { id }, include: { messages: true } });
    if (!supportCase) throw notFound('SupportCase');
    const allowed = user.role === 'admin' || user.role === 'support' || (await canManageCatalogStore(user, supportCase.storeId));
    if (!allowed) throw forbidden('Not allowed to edit this support case');
    const b = req.body as Record<string, unknown>;
    const data: Record<string, unknown> = {};
    if (b.subject !== undefined || b.title !== undefined) {
      data.subject = String(b.subject ?? b.title).trim().slice(0, 200);
    }
    const STATUSES = ['OPEN', 'RESOLVED', 'CLOSED'] as const;
    if (b.status !== undefined) {
      const s = String(b.status);
      if (!STATUSES.includes(s as (typeof STATUSES)[number])) throw badRequest('status must be OPEN, RESOLVED or CLOSED');
      data.status = s;
    }
    const updated = await prisma.$transaction(async (tx) => {
      await lockStoreSupportCase(tx, id);
      const current = await tx.supportCase.findUnique({ where: { id } });
      if (!current) throw notFound('SupportCase');
      if (data.status !== undefined && data.status !== current.status) {
        await assertNoUnresolvedSupportRefund(tx, id);
      }
      return tx.supportCase.update({
        where: { id },
        data,
        include: { messages: true },
      });
    });
    res.json(updated);
  }));

  catalogRoutes.delete('/stores/:storeId/support-cases/:id', requireAuth, asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const id = req.params['id'] as string;
    if (!service.isUuid(id)) throw badRequest('id must be a UUID');
    const supportCase = await prisma.supportCase.findUnique({ where: { id } });
    if (!supportCase) throw notFound('SupportCase');
    const allowed = user.role === 'admin' || user.role === 'support' || (await canManageCatalogStore(user, supportCase.storeId));
    if (!allowed) throw forbidden('Not allowed to delete this support case');
    await prisma.$transaction(async (tx) => {
      await lockStoreSupportCase(tx, id);
      const refundHistory = await tx.refund.findFirst({
        where: { supportCaseId: id },
        select: { id: true },
      });
      if (refundHistory) {
        throw conflict('A support case referenced by a refund ledger row cannot be deleted', {
          code: 'SUPPORT_CASE_REFUND_HISTORY',
          refundId: refundHistory.id,
        });
      }
      await tx.supportCase.delete({ where: { id } });
    });
    res.json({ deleted: true });
  }));

  return catalogRoutes;
}

export const catalogRoutes: ReturnType<typeof Router> = createCatalogRoutes();
