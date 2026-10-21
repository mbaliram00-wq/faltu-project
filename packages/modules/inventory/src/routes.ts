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
    // Stage 79: optional ?limit= — the only listing option with a consumer;
    // the Stage 85–485 query-filter zoo was deleted (zero consumers ever sent one).
    let limit: number | undefined;
    if (req.query['limit'] !== undefined && req.query['limit'] !== '') {
      const n = Number(req.query['limit']);
      if (!Number.isInteger(n) || n < 1 || n > 500) {
        throw badRequest('limit must be an integer 1–500');
      }
      limit = n;
    }
    const levels = await service.listStoreLevels(req.params['storeId'] as string, { limit });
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
    // Holds belong to the authenticated staff identity, never a shared bucket.
    const ok = await service.promoteLines(storeId, lines, user.sub);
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
    const ok = await service.softReserveLines(storeId, lines, undefined, user.sub);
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
    const ok = await service.releaseSoftLines(storeId, lines, user.sub);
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
