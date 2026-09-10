import { Router } from 'express';
import { requireAuth } from '@faltu/utils/auth';
import { validate } from '@faltu/utils/validate';
import { asyncHandler, badRequest } from '@faltu/utils/error';
import type { AuthPayload } from '@faltu/utils/auth';
import { z } from 'zod';
import * as favorites from './favorites.js';
import * as service from './service.js';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const addFavoriteBodySchema = z.object({
  storeId: z.string().uuid(),
  productId: z.string().uuid(),
});

/** Stage 23/42/45/48: product filter, clear, store picker, quantity. */
export const favoritesToCartBodySchema = z
  .object({
    productId: z.string().uuid().optional(),
    /** Stage 42: empty favorites after successful add */
    clear: z.boolean().optional(),
    /** Stage 45: which store's favorites to add */
    storeId: z.string().uuid().optional(),
    /** Stage 48: qty per favorite (default 1) */
    quantity: z.number().int().min(1).max(99).optional(),
  })
  .default({});

export interface FavoritesRouteDeps {
  /** Stage 36: resolve product display names for list. */
  resolveProductNames?: favorites.ProductNameResolver;
  /** Stage 48: stock-aware add (same deps as cart routes). */
  cartDeps?: service.CartServiceDeps;
}

/**
 * Stage 19: favorites routes — mount at `/favorites`.
 * Name `favoritesRoutes.*` for docs/scripts/check-api-contract.mjs markers.
 */
export function createFavoritesRoutes(
  deps: FavoritesRouteDeps = {},
): ReturnType<typeof Router> {
  const favoritesRoutes: ReturnType<typeof Router> = Router();

  favoritesRoutes.get(
    '/',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      // Stage 47: optional ?storeId=
      const storeId = req.query['storeId'] ? String(req.query['storeId']) : undefined;
      if (storeId && !UUID_RE.test(storeId)) throw badRequest('storeId must be a UUID');
      // Stage 61: optional ?limit=
      let limit: number | undefined;
      if (req.query['limit'] !== undefined && req.query['limit'] !== '') {
        const n = Number(req.query['limit']);
        if (!Number.isInteger(n) || n < 1 || n > 200) {
          throw badRequest('limit must be an integer 1–200');
        }
        limit = n;
      }
      // Stage 69: optional ?offset=
      let offset: number | undefined;
      if (req.query['offset'] !== undefined && req.query['offset'] !== '') {
        const n = Number(req.query['offset']);
        if (!Number.isInteger(n) || n < 0 || n > 10_000) {
          throw badRequest('offset must be an integer 0–10000');
        }
        offset = n;
      }
      // Stage 97: optional ?q= name/productId contains
      const q =
        req.query['q'] !== undefined && req.query['q'] !== ''
          ? String(req.query['q']).slice(0, 64)
          : undefined;
      // Stage 113: optional ?sort=
      let sort:
        | 'newest'
        | 'productId_asc'
        | 'productId_desc'
        | 'storeId_asc'
        | 'storeId_desc'
        | 'addedAt_asc'
        | 'addedAt_desc'
        | undefined;
      if (req.query['sort'] !== undefined && req.query['sort'] !== '') {
        const s = String(req.query['sort']);
        if (
          s !== 'newest' &&
          s !== 'productId_asc' &&
          s !== 'productId_desc' &&
          s !== 'storeId_asc' &&
          s !== 'storeId_desc' &&
          s !== 'addedAt_asc' &&
          s !== 'addedAt_desc'
        ) {
          throw badRequest(
            'sort must be newest, productId_asc, productId_desc, storeId_asc, storeId_desc, addedAt_asc, or addedAt_desc',
          );
        }
        sort = s;
      }
      // Stage 151/254/274: productId
      const productId =
        req.query['productId'] !== undefined && req.query['productId'] !== ''
          ? String(req.query['productId']).slice(0, 64)
          : undefined;
      // Stage 174: storeIdPrefix
      const storeIdPrefix =
        !storeId &&
        req.query['storeIdPrefix'] !== undefined &&
        req.query['storeIdPrefix'] !== ''
          ? String(req.query['storeIdPrefix']).slice(0, 64)
          : undefined;
      // Exclude filters
      const excludeProductId =
        req.query['excludeProductId'] !== undefined && req.query['excludeProductId'] !== ''
          ? String(req.query['excludeProductId']).slice(0, 64)
          : undefined;
      const excludeStoreId =
        req.query['excludeStoreId'] !== undefined && req.query['excludeStoreId'] !== ''
          ? String(req.query['excludeStoreId']).slice(0, 64)
          : undefined;
      const excludeStoreIdPrefix =
        req.query['excludeStoreIdPrefix'] !== undefined && req.query['excludeStoreIdPrefix'] !== ''
          ? String(req.query['excludeStoreIdPrefix']).slice(0, 64)
          : undefined;
      const excludeStoreIdSuffix =
        req.query['excludeStoreIdSuffix'] !== undefined && req.query['excludeStoreIdSuffix'] !== ''
          ? String(req.query['excludeStoreIdSuffix']).slice(0, 64)
          : undefined;
      const excludeStoreIdContains =
        req.query['excludeStoreIdContains'] !== undefined && req.query['excludeStoreIdContains'] !== ''
          ? String(req.query['excludeStoreIdContains']).slice(0, 64)
          : undefined;
      const excludeProductIdPrefix =
        req.query['excludeProductIdPrefix'] !== undefined && req.query['excludeProductIdPrefix'] !== ''
          ? String(req.query['excludeProductIdPrefix']).slice(0, 64)
          : undefined;
      const excludeProductIdSuffix =
        req.query['excludeProductIdSuffix'] !== undefined && req.query['excludeProductIdSuffix'] !== ''
          ? String(req.query['excludeProductIdSuffix']).slice(0, 64)
          : undefined;
      const excludeProductIdContains =
        req.query['excludeProductIdContains'] !== undefined && req.query['excludeProductIdContains'] !== ''
          ? String(req.query['excludeProductIdContains']).slice(0, 64)
          : undefined;
      res.json(
        await favorites.listFavoritesWithNames(user.sub, deps.resolveProductNames, {
          storeId,
          limit,
          offset,
          q,
          sort,
          productId,
          storeIdPrefix,
          excludeProductId,
          excludeStoreId,
          excludeStoreIdPrefix,
          excludeStoreIdSuffix,
          excludeStoreIdContains,
          excludeProductIdPrefix,
          excludeProductIdSuffix,
          excludeProductIdContains,
        }),
      );
    }),
  );

  favoritesRoutes.post(
    '/',
    requireAuth,
    validate(addFavoriteBodySchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const { storeId, productId } = req.body as { storeId: string; productId: string };
      const list = await favorites.addFavorite(user.sub, storeId, productId);
      res.status(201).json(list);
    }),
  );

  /** Stage 23: must be before /:productId so "to-cart" is not treated as an id. */
  favoritesRoutes.post(
    '/to-cart',
    requireAuth,
    validate(favoritesToCartBodySchema),
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const body = (req.body ?? {}) as {
        productId?: string;
        clear?: boolean;
        storeId?: string;
        quantity?: number;
      };
      const result = await service.favoritesToCart(
        user.sub,
        {
          productId: body.productId,
          clear: body.clear,
          storeId: body.storeId,
          quantity: body.quantity,
        },
        deps.cartDeps,
      );
      res.status(200).json(result);
    }),
  );

  /** Stage 30: clear entire favorites list (before /:productId). */
  favoritesRoutes.delete(
    '/',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      res.json(await favorites.clearFavorites(user.sub));
    }),
  );

  favoritesRoutes.delete(
    '/:productId',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const productId = req.params['productId'] as string;
      if (!UUID_RE.test(productId)) throw badRequest('productId must be a UUID');
      res.json(await favorites.removeFavorite(user.sub, productId));
    }),
  );

  return favoritesRoutes;
}

export const favoritesRoutes: ReturnType<typeof Router> = createFavoritesRoutes();
