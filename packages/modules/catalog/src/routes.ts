import { Router } from 'express';
import { requireAuth } from '@faltu/utils/auth';
import { asyncHandler, badRequest, forbidden, notFound } from '@faltu/utils/error';
import type { AuthPayload } from '@faltu/utils/auth';
import { prisma } from '@faltu/db';
import { signToken } from '@faltu/utils/auth';
import * as service from './service.js';
import { listRecommendations } from './recommendations.js';
import { getHomeFeed } from './feed.js';
import type { CatalogServiceDeps } from './service.js';

export type CatalogRouteDeps = CatalogServiceDeps;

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
  [key: string]: string | number | boolean | string[] | null | undefined;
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
  if (opts.requireName && (out.name === undefined || out.pricePaisa === undefined)) {
    throw badRequest('name and pricePaisa are required');
  }
  return out;
}

/**
 * Catalog routes use absolute paths so they can be mounted at `/`
 * (keeps existing public URLs `/stores…` and adds `/catalog/search`).
 */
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
      const allowed =
        user.role === 'admin' ||
        ((user.role === 'partner' || user.role === 'manager') && user.storeId === storeId);
      if (!allowed) throw forbidden('Not allowed to change this store');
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
      const allowed =
        user.role === 'admin' ||
        ((user.role === 'partner' || user.role === 'manager') && user.storeId === storeId);
      if (!allowed) throw forbidden('Not allowed to change this store');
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
        select: { id: true, name: true, isOpen: true, intakeMode: true },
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
      const token = await signToken(
        { sub: user.sub, role: user.role, storeId: store.id, ...(user.restricted ? { restricted: true } : {}) },
        user.cnf ? { cnf: user.cnf } : {},
      );
      res.json({ token, storeId: store.id, storeName: store.name });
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
          ((user.role === 'partner' || user.role === 'manager') && user.storeId === storeId);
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
      const allowed =
        user.role === 'admin' ||
        user.role === 'support' ||
        ((user.role === 'partner' || user.role === 'manager') && user.storeId === storeId);
      if (!allowed) throw forbidden('Not allowed to view this store');
      const limit =
        req.query['limit'] !== undefined && req.query['limit'] !== ''
          ? Number(req.query['limit'])
          : 20;
      if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
        throw badRequest('limit must be an integer 1–50');
      }
      const rating = (await deps.getStoreRating?.(storeId)) ?? null;
      const items = (await deps.getOrderRatings?.(storeId, limit)) ?? [];
      res.json({ storeId, rating, items });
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
      const allowed =
        user.role === 'admin' ||
        user.role === 'support' ||
        ((user.role === 'partner' || user.role === 'manager') && user.storeId === storeId);
      if (!allowed) throw forbidden('Not allowed to view this store');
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
      };
      res.json({ storeId, ...report });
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
      const allowed =
        user.role === 'admin' ||
        ((user.role === 'partner' || user.role === 'manager') && user.storeId === storeId);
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
        ((user.role === 'partner' || user.role === 'manager') && user.storeId === existing.storeId);
      if (!allowed) throw forbidden('Not allowed to edit this product');
      const data = parseProductWriteBody(req.body, { requireName: false });
      if (Object.keys(data).length === 0) throw badRequest('no updatable fields');
      const product = await prisma.product.update({ where: { id: productId }, data });
      res.json(product);
    }),
  );

  return catalogRoutes;
}

export const catalogRoutes: ReturnType<typeof Router> = createCatalogRoutes();
