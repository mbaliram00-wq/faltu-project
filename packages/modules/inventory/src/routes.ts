import { Router } from 'express';
import { validate } from '@faltu/utils/validate';
import { requireAuth } from '@faltu/utils/auth';
import { asyncHandler, forbidden, conflict, badRequest } from '@faltu/utils/error';
import type { AuthPayload } from '@faltu/utils/auth';
import * as service from './service.js';
import { getLevelParamsSchema, storeIdParamsSchema, restockBodySchema, linesBodySchema, countBodySchema } from './validators.js';

export const inventoryRoutes: ReturnType<typeof Router> = Router();

function canManageStore(user: AuthPayload, storeId: string): boolean {
  if (user.role === 'admin') return true;
  if (
    (user.role === 'partner' || user.role === 'manager' || user.role === 'supplier') &&
    user.storeId === storeId
  ) {
    return true;
  }
  return false;
}

// More specific paths first
inventoryRoutes.post(
  '/:storeId/:productId/restock',
  requireAuth,
  validate(getLevelParamsSchema, 'params'),
  validate(restockBodySchema),
  asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const storeId = req.params['storeId'] as string;
    const productId = req.params['productId'] as string;
    if (!canManageStore(user, storeId)) throw forbidden('Not allowed to restock this store');
    const { quantity } = req.body as { quantity: number };
    const ok = await service.restock(productId, storeId, quantity);
    if (!ok) throw conflict('Restock failed', { code: 'RESTOCK_FAILED', storeId, productId });
    const level = await service.getLevel(storeId, productId);
    res.json(level);
  }),
);

inventoryRoutes.post(
  '/:storeId/count',
  requireAuth,
  validate(storeIdParamsSchema, 'params'),
  validate(countBodySchema),
  asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const storeId = req.params['storeId'] as string;
    if (!canManageStore(user, storeId)) throw forbidden('Not allowed to count this store');
    const { lines } = req.body as { lines: { productId: string; countedQty: number }[] };
    const ok = await service.countLines(storeId, lines);
    if (!ok) throw conflict('Count post failed', { code: 'COUNT_FAILED', storeId });
    res.json({ counted: lines.length });
  }),
);

inventoryRoutes.get(
  '/:storeId/adjustments',
  requireAuth,
  validate(storeIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const storeId = req.params['storeId'] as string;
    if (!canManageStore((req as unknown as Record<string, unknown>).user as AuthPayload, storeId)) throw forbidden('Not allowed for this store');
    const limit = Number(req.query['limit'] ?? 50);
    res.json({ adjustments: await service.listAdjustments(storeId, Number.isFinite(limit) ? limit : 50) });
  }),
);

inventoryRoutes.get(
  '/:storeId',
  requireAuth,
  validate(storeIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    // Stage 79: optional ?limit=
    let limit: number | undefined;
    if (req.query['limit'] !== undefined && req.query['limit'] !== '') {
      const n = Number(req.query['limit']);
      if (!Number.isInteger(n) || n < 1 || n > 500) {
        throw badRequest('limit must be an integer 1–500');
      }
      limit = n;
    }
    // Stage 85: optional ?inStock=true
    const rawIn = String(req.query['inStock'] ?? '').toLowerCase();
    const inStock = rawIn === 'true' || rawIn === '1' || rawIn === 'yes';
    // Stage 453
    const rawNIS = String(req.query['notInStock'] ?? '').toLowerCase();
    const notInStock = rawNIS === 'true' || rawNIS === '1' || rawNIS === 'yes';
    // Stage 478/483/484
    let exactTotal: number | undefined;
    if (req.query['exactTotal'] !== undefined && req.query['exactTotal'] !== '') {
      const n = Number(req.query['exactTotal']);
      if (!Number.isInteger(n) || n < 0) throw badRequest('exactTotal must be a non-negative integer');
      exactTotal = n;
    }
    let exactReserved: number | undefined;
    if (req.query['exactReserved'] !== undefined && req.query['exactReserved'] !== '') {
      const n = Number(req.query['exactReserved']);
      if (!Number.isInteger(n) || n < 0) throw badRequest('exactReserved must be a non-negative integer');
      exactReserved = n;
    }
    let exactAvailable: number | undefined;
    if (req.query['exactAvailable'] !== undefined && req.query['exactAvailable'] !== '') {
      const n = Number(req.query['exactAvailable']);
      if (!Number.isInteger(n) || n < 0) throw badRequest('exactAvailable must be a non-negative integer');
      exactAvailable = n;
    }
    // Stage 485
    let exactConsumed: number | undefined;
    if (req.query['exactConsumed'] !== undefined && req.query['exactConsumed'] !== '') {
      const n = Number(req.query['exactConsumed']);
      if (!Number.isInteger(n) || n < 0) throw badRequest('exactConsumed must be a non-negative integer');
      exactConsumed = n;
    }
    // Stage 273/281
    const rawZero = String(req.query['zeroAvailable'] ?? '').toLowerCase();
    const zeroAvailable = rawZero === 'true' || rawZero === '1' || rawZero === 'yes';
    const rawZR = String(req.query['zeroReserved'] ?? '').toLowerCase();
    const zeroReserved = rawZR === 'true' || rawZR === '1' || rawZR === 'yes';
    // Stage 293
    const rawZC = String(req.query['zeroConsumed'] ?? '').toLowerCase();
    const zeroConsumed = rawZC === 'true' || rawZC === '1' || rawZC === 'yes';
    // Stage 353
    const rawZT = String(req.query['zeroTotal'] ?? '').toLowerCase();
    const zeroTotal = rawZT === 'true' || rawZT === '1' || rawZT === 'yes';
    // Stage 373
    const rawHS = String(req.query['hasStock'] ?? '').toLowerCase();
    const hasStock = rawHS === 'true' || rawHS === '1' || rawHS === 'yes';
    // Stage 393/401
    const rawPA = String(req.query['positiveAvailable'] ?? '').toLowerCase();
    const positiveAvailable = rawPA === 'true' || rawPA === '1' || rawPA === 'yes';
    const rawPR = String(req.query['positiveReserved'] ?? '').toLowerCase();
    const positiveReserved = rawPR === 'true' || rawPR === '1' || rawPR === 'yes';
    // Stage 413/422
    let minTotal: number | undefined;
    if (req.query['minTotal'] !== undefined && req.query['minTotal'] !== '') {
      const n = Number(req.query['minTotal']);
      if (!Number.isInteger(n) || n < 0) throw badRequest('minTotal must be a non-negative integer');
      minTotal = n;
    }
    let maxTotal: number | undefined;
    if (req.query['maxTotal'] !== undefined && req.query['maxTotal'] !== '') {
      const n = Number(req.query['maxTotal']);
      if (!Number.isInteger(n) || n < 0) throw badRequest('maxTotal must be a non-negative integer');
      maxTotal = n;
    }
    // Stage 433
    const productIdContains =
      req.query['productIdContains'] !== undefined &&
      req.query['productIdContains'] !== ''
        ? String(req.query['productIdContains']).slice(0, 64)
        : undefined;
    // Stage 92: optional ?maxAvailable=
    let maxAvailable: number | undefined;
    if (req.query['maxAvailable'] !== undefined && req.query['maxAvailable'] !== '') {
      const n = Number(req.query['maxAvailable']);
      if (!Number.isInteger(n) || n < 0 || n > 1_000_000) {
        throw badRequest('maxAvailable must be an integer 0–1000000');
      }
      maxAvailable = n;
    }
    // Stage 109: optional ?minAvailable=
    let minAvailable: number | undefined;
    if (req.query['minAvailable'] !== undefined && req.query['minAvailable'] !== '') {
      const n = Number(req.query['minAvailable']);
      if (!Number.isInteger(n) || n < 0 || n > 1_000_000) {
        throw badRequest('minAvailable must be an integer 0–1000000');
      }
      minAvailable = n;
    }
    // Stage 123: optional ?reservedOnly=true
    const rawRes = String(req.query['reservedOnly'] ?? '').toLowerCase();
    const reservedOnly = rawRes === 'true' || rawRes === '1' || rawRes === 'yes';
    // Stage 223
    const rawCons = String(req.query['consumedOnly'] ?? '').toLowerCase();
    const consumedOnly = rawCons === 'true' || rawCons === '1' || rawCons === 'yes';
    // Stage 243/253
    let minConsumed: number | undefined;
    if (req.query['minConsumed'] !== undefined && req.query['minConsumed'] !== '') {
      const n = Number(req.query['minConsumed']);
      if (!Number.isInteger(n) || n < 0) {
        throw badRequest('minConsumed must be a non-negative integer');
      }
      minConsumed = n;
    }
    let maxConsumed: number | undefined;
    if (req.query['maxConsumed'] !== undefined && req.query['maxConsumed'] !== '') {
      const n = Number(req.query['maxConsumed']);
      if (!Number.isInteger(n) || n < 0) {
        throw badRequest('maxConsumed must be a non-negative integer');
      }
      maxConsumed = n;
    }
    // Stage 263: optional productId exact
    const productId =
      req.query['productId'] !== undefined && req.query['productId'] !== ''
        ? String(req.query['productId']).slice(0, 64)
        : undefined;
    // Stage 301
    const excludeProductId =
      !productId &&
      req.query['excludeProductId'] !== undefined &&
      req.query['excludeProductId'] !== ''
        ? String(req.query['excludeProductId']).slice(0, 64)
        : undefined;
    // Stage 313/321
    const excludeProductIdPrefix =
      !productId &&
      !excludeProductId &&
      req.query['excludeProductIdPrefix'] !== undefined &&
      req.query['excludeProductIdPrefix'] !== ''
        ? String(req.query['excludeProductIdPrefix']).slice(0, 64)
        : undefined;
    const excludeProductIdSuffix =
      !productId &&
      !excludeProductId &&
      !excludeProductIdPrefix &&
      req.query['excludeProductIdSuffix'] !== undefined &&
      req.query['excludeProductIdSuffix'] !== ''
        ? String(req.query['excludeProductIdSuffix']).slice(0, 64)
        : undefined;
    // Stage 333
    const excludeProductIdContains =
      !productId &&
      !excludeProductId &&
      !excludeProductIdPrefix &&
      !excludeProductIdSuffix &&
      req.query['excludeProductIdContains'] !== undefined &&
      req.query['excludeProductIdContains'] !== ''
        ? String(req.query['excludeProductIdContains']).slice(0, 64)
        : undefined;
    // Stage 132: optional productIdPrefix
    const productIdPrefix =
      !productId &&
      req.query['productIdPrefix'] !== undefined &&
      req.query['productIdPrefix'] !== ''
        ? String(req.query['productIdPrefix']).slice(0, 64)
        : undefined;
    // Stage 142: optional sort
    let sort:
      | 'available_asc'
      | 'available_desc'
      | 'reserved_desc'
      | 'reserved_asc'
      | 'productId_asc'
      | 'productId_desc'
      | 'consumed_asc'
      | 'consumed_desc'
      | 'total_asc'
      | 'total_desc'
      | undefined;
    if (req.query['sort'] !== undefined && req.query['sort'] !== '') {
      const s = String(req.query['sort']);
      if (
        s !== 'available_asc' &&
        s !== 'available_desc' &&
        s !== 'reserved_desc' &&
        s !== 'reserved_asc' &&
        s !== 'productId_asc' &&
        s !== 'productId_desc' &&
        s !== 'consumed_asc' &&
        s !== 'consumed_desc' &&
        s !== 'total_asc' &&
        s !== 'total_desc'
      ) {
        throw badRequest(
          'sort must be available_asc, available_desc, reserved_asc, reserved_desc, productId_asc, productId_desc, consumed_asc, consumed_desc, total_asc, or total_desc',
        );
      }
      sort = s;
    }
    // Stage 152: optional offset
    let offset: number | undefined;
    if (req.query['offset'] !== undefined && req.query['offset'] !== '') {
      const n = Number(req.query['offset']);
      if (!Number.isInteger(n) || n < 0 || n > 10_000) {
        throw badRequest('offset must be an integer 0–10000');
      }
      offset = n;
    }
    // Stage 162/170: reserved bounds
    let maxReserved: number | undefined;
    if (req.query['maxReserved'] !== undefined && req.query['maxReserved'] !== '') {
      const n = Number(req.query['maxReserved']);
      if (!Number.isInteger(n) || n < 0) {
        throw badRequest('maxReserved must be a non-negative integer');
      }
      maxReserved = n;
    }
    let minReserved: number | undefined;
    if (req.query['minReserved'] !== undefined && req.query['minReserved'] !== '') {
      const n = Number(req.query['minReserved']);
      if (!Number.isInteger(n) || n < 0) {
        throw badRequest('minReserved must be a non-negative integer');
      }
      minReserved = n;
    }
    // Stage 173
    const q =
      req.query['q'] !== undefined && req.query['q'] !== ''
        ? String(req.query['q']).slice(0, 64)
        : undefined;
    // Stage 213
    const productIdSuffix =
      req.query['productIdSuffix'] !== undefined && req.query['productIdSuffix'] !== ''
        ? String(req.query['productIdSuffix']).slice(0, 64)
        : undefined;
    const levels = await service.listStoreLevels(req.params['storeId'] as string, {
      limit,
      inStock,
      notInStock,
      exactTotal,
      exactReserved,
      exactAvailable,
      exactConsumed,
      zeroAvailable,
      zeroReserved,
      zeroConsumed,
      zeroTotal,
      hasStock,
      positiveAvailable,
      positiveReserved,
      minTotal,
      maxTotal,
      productIdContains,
      excludeProductId,
      excludeProductIdPrefix,
      excludeProductIdSuffix,
      excludeProductIdContains,
      maxAvailable,
      minAvailable,
      reservedOnly,
      productId,
      productIdPrefix,
      sort,
      offset,
      maxReserved,
      minReserved,
      q,
      productIdSuffix,
      consumedOnly,
      minConsumed,
      maxConsumed,
    });
    res.json(levels);
  }),
);

inventoryRoutes.post(
  '/:storeId/reserve',
  requireAuth,
  validate(storeIdParamsSchema, 'params'),
  validate(linesBodySchema),
  asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const storeId = req.params['storeId'] as string;
    if (!canManageStore(user, storeId)) throw forbidden('Not allowed to reserve stock for this store');
    const { lines } = req.body as { lines: { productId: string; quantity: number }[] };
    const ok = await service.reserveLines(storeId, lines);
    if (!ok) throw conflict('Reserve failed', { code: 'RESERVE_FAILED', storeId });
    res.json({ success: true });
  }),
);

inventoryRoutes.post(
  '/:storeId/release',
  requireAuth,
  validate(storeIdParamsSchema, 'params'),
  validate(linesBodySchema),
  asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const storeId = req.params['storeId'] as string;
    if (!canManageStore(user, storeId)) throw forbidden('Not allowed to release stock for this store');
    const { lines } = req.body as { lines: { productId: string; quantity: number }[] };
    const ok = await service.releaseLines(storeId, lines);
    if (!ok) throw conflict('Release failed', { code: 'RELEASE_FAILED', storeId });
    res.json({ success: true });
  }),
);

inventoryRoutes.post(
  '/:storeId/consume',
  requireAuth,
  validate(storeIdParamsSchema, 'params'),
  validate(linesBodySchema),
  asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const storeId = req.params['storeId'] as string;
    if (!canManageStore(user, storeId)) throw forbidden('Not allowed to consume stock for this store');
    const { lines } = req.body as { lines: { productId: string; quantity: number }[] };
    const ok = await service.consumeLines(storeId, lines);
    if (!ok) throw conflict('Consume failed', { code: 'CONSUME_FAILED', storeId });
    res.json({ success: true });
  }),
);

inventoryRoutes.post(
  '/:storeId/promote',
  requireAuth,
  validate(storeIdParamsSchema, 'params'),
  validate(linesBodySchema),
  asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const storeId = req.params['storeId'] as string;
    if (!canManageStore(user, storeId)) throw forbidden('Not allowed to promote stock for this store');
    const { lines } = req.body as { lines: { productId: string; quantity: number }[] };
    const ok = await service.promoteLines(storeId, lines);
    if (!ok) throw conflict('Promote failed', { code: 'PROMOTE_FAILED', storeId });
    res.json({ success: true });
  }),
);

inventoryRoutes.post(
  '/:storeId/soft-reserve',
  requireAuth,
  validate(storeIdParamsSchema, 'params'),
  validate(linesBodySchema),
  asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const storeId = req.params['storeId'] as string;
    if (!canManageStore(user, storeId)) throw forbidden('Not allowed to soft-reserve stock for this store');
    const { lines } = req.body as { lines: { productId: string; quantity: number }[] };
    const ok = await service.softReserveLines(storeId, lines);
    if (!ok) throw conflict('Soft reserve failed', { code: 'SOFT_RESERVE_FAILED', storeId });
    res.json({ success: true });
  }),
);

inventoryRoutes.post(
  '/:storeId/release-soft',
  requireAuth,
  validate(storeIdParamsSchema, 'params'),
  validate(linesBodySchema),
  asyncHandler(async (req, res) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    const storeId = req.params['storeId'] as string;
    if (!canManageStore(user, storeId)) throw forbidden('Not allowed to release soft hold for this store');
    const { lines } = req.body as { lines: { productId: string; quantity: number }[] };
    const ok = await service.releaseSoftLines(storeId, lines);
    if (!ok) throw conflict('Release soft failed', { code: 'RELEASE_SOFT_FAILED', storeId });
    res.json({ success: true });
  }),
);

inventoryRoutes.get(
  '/:storeId/:productId',
  requireAuth,
  validate(getLevelParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const level = await service.getLevel(req.params['storeId'] as string, req.params['productId'] as string);
    res.json(level);
  }),
);
