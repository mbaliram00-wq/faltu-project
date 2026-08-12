/**
 * Dark Store Location AI HTTP surface (docs/ai-integration-plan.md C.5):
 * ops tooling — recommend candidate sites for expansion planning.
 */

import { Router } from 'express';
import { requireAuth } from '@faltu/utils/auth';
import type { AuthPayload } from '@faltu/utils/auth';
import { asyncHandler, badRequest, forbidden } from '@faltu/utils/error';
import { recommendDarkStores, type DarkStoreDeps } from './service.js';

const DARKSTORE_ROLES = new Set(['admin', 'ops']);

export type DarkStoreRouteDeps = DarkStoreDeps;

export function createDarkStoreRoutes(deps: DarkStoreDeps): ReturnType<typeof Router> {
  const darkstoreRoutes: ReturnType<typeof Router> = Router();

  darkstoreRoutes.get(
    '/recommendations',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (!DARKSTORE_ROLES.has(user.role)) {
        throw forbidden('Only admin/ops may view dark store recommendations');
      }
      let minScore: number | undefined;
      if (req.query['minScore'] !== undefined && req.query['minScore'] !== '') {
        const n = Number(req.query['minScore']);
        if (!Number.isFinite(n) || n < 0 || n > 100) {
          throw badRequest('minScore must be a number 0–100');
        }
        minScore = n;
      }
      let limit: number | undefined;
      if (req.query['limit'] !== undefined && req.query['limit'] !== '') {
        const n = Number(req.query['limit']);
        if (!Number.isInteger(n) || n < 1 || n > 100) {
          throw badRequest('limit must be an integer 1–100');
        }
        limit = n;
      }
      res.json({
        recommendations: await recommendDarkStores(deps, { minScore, limit }),
      });
    }),
  );

  return darkstoreRoutes;
}