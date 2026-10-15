/**
 * Dark Store Location AI HTTP surface (docs/ai-integration-plan.md C.5):
 * ops tooling — recommend candidate sites for expansion planning.
 */
import { Router } from 'express';
import { requireAuth } from '@faltu/utils/auth';
import { asyncHandler, badRequest, forbidden } from '@faltu/utils/error';
import { recommendDarkStores } from './service.js';
const DARKSTORE_ROLES = new Set(['admin', 'ops']);
export function createDarkStoreRoutes(deps) {
    const darkstoreRoutes = Router();
    darkstoreRoutes.get('/recommendations', requireAuth, asyncHandler(async (req, res) => {
        const user = req.user;
        if (!DARKSTORE_ROLES.has(user.role)) {
            throw forbidden('Only admin/ops may view dark store recommendations');
        }
        let minScore;
        if (req.query['minScore'] !== undefined && req.query['minScore'] !== '') {
            const n = Number(req.query['minScore']);
            if (!Number.isFinite(n) || n < 0 || n > 100) {
                throw badRequest('minScore must be a number 0–100');
            }
            minScore = n;
        }
        let limit;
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
    }));
    return darkstoreRoutes;
}
//# sourceMappingURL=routes.js.map