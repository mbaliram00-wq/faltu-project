import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '@faltu/utils/auth';
import { validate } from '@faltu/utils/validate';
import { asyncHandler, badRequest } from '@faltu/utils/error';
import * as service from './service.js';
const weeklySettlementSchema = z.object({
    week: z.string().regex(/^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/).optional(),
});
const payoutCreateSchema = z.object({
    payeeId: z.string().uuid().optional(),
    payeeType: z.enum(['rider', 'partner']).optional(),
    settlementId: z.string().uuid().optional(),
    amountPaisa: z.number().int().positive(),
    method: z.enum(['bank', 'upi', 'wallet', 'cash']),
    accountSnapshot: z.record(z.string(), z.unknown()),
    idempotencyKey: z.string().min(1).max(128),
});
const listQuerySchema = z.object({
    limit: z.coerce.number().int().min(1).max(200).optional(),
    payeeId: z.string().uuid().optional(),
    payeeType: z.enum(['rider', 'partner']).optional(),
    /** ops: stale = READY settlements older than `staleDays` with no payout */
    attention: z.enum(['stale']).optional(),
    staleDays: z.coerce.number().int().min(1).max(365).optional(),
});
const clawbackCreateSchema = z.object({
    payoutId: z.string().uuid(),
    amountPaisa: z.number().int().positive(),
    reason: z.enum(['FRAUD_DELIVERY', 'COLLUSION', 'FAKE_ORDERS', 'OTHER']),
    demandNoticeRef: z.string().min(1).max(200).optional(),
});
const clawbackApplySchema = z.object({
    nextPayoutId: z.string().uuid(),
});
const financialSettlementSchema = z.object({
    reportDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    provider: z.string().min(1),
    pspBatchId: z.string().min(1),
    pspGrossPaisa: z.number().int().nonnegative(),
    pspFeesPaisa: z.number().int().nonnegative(),
    pspNetPaisa: z.number().int().nonnegative(),
    rawReport: z.record(z.string(), z.unknown()),
});
export function createPayoutSettlementRoutes(deps = {}) {
    const payoutSettlementRoutes = Router();
    /** C1.2: Admin trigger weekly settlement calculation. */
    payoutSettlementRoutes.post('/weekly', requireAuth, requireRole('admin'), validate(weeklySettlementSchema), asyncHandler(async (req, res) => {
        const { week } = req.body;
        const settlements = await service.calculateWeeklySettlements(week);
        res.status(201).json({ count: settlements.length, settlements });
    }));
    /** C1.4: Get my earnings (rider/partner). */
    payoutSettlementRoutes.get('/earnings/me', requireAuth, requireRole('rider', 'partner'), asyncHandler(async (req, res) => {
        const user = req.user;
        const earnings = await service.getEarnings(user.sub, user.role);
        res.json(earnings);
    }));
    /** C1.3: List my settlements. */
    payoutSettlementRoutes.get('/settlements', requireAuth, requireRole('rider', 'partner', 'admin', 'support'), validate(listQuerySchema, 'query'), asyncHandler(async (req, res) => {
        const user = req.user;
        const isOps = user.role === 'admin' || user.role === 'support';
        const payeeId = isOps ? String(req.query['payeeId'] ?? '') : user.sub;
        const payeeType = isOps ? req.query['payeeType'] : user.role;
        if (!payeeId || !payeeType)
            throw badRequest('payeeId and payeeType required');
        const limit = req.query['limit'] ? Number(req.query['limit']) : 50;
        if (isOps && req.query['attention'] === 'stale') {
            const staleDays = req.query['staleDays'] ? Number(req.query['staleDays']) : 7;
            const stale = await service.getStaleSettlements(staleDays, limit);
            res.json(stale);
            return;
        }
        const settlements = await service.getSettlementsForPayee(payeeId, payeeType, limit);
        res.json(settlements);
    }));
    /** C1.6: Create payout (admin/support) — PSP call when razorpayProvider wired. */
    payoutSettlementRoutes.post('/payout', requireAuth, requireRole('admin', 'support'), validate(payoutCreateSchema), asyncHandler(async (req, res) => {
        const payout = await service.createPayout(req.body, deps.razorpayProvider);
        res.status(201).json(payout);
    }));
    /** C1.5: Create clawback (admin). */
    payoutSettlementRoutes.post('/clawbacks', requireAuth, requireRole('admin'), validate(clawbackCreateSchema), asyncHandler(async (req, res) => {
        const clawback = await service.createClawback(req.body);
        res.status(201).json(clawback);
    }));
    /** C1.5: Apply clawback to next payout (admin). */
    payoutSettlementRoutes.post('/clawbacks/:id/apply', requireAuth, requireRole('admin'), validate(clawbackApplySchema), asyncHandler(async (req, res) => {
        const { id } = req.params;
        const { nextPayoutId } = req.body;
        const clawback = await service.applyClawback(id, nextPayoutId);
        res.json(clawback);
    }));
    /** C2.1: Ingest PSP settlement report (admin). */
    payoutSettlementRoutes.post('/financial-settlement', requireAuth, requireRole('admin'), validate(financialSettlementSchema), asyncHandler(async (req, res) => {
        const result = await service.ingestFinancialSettlement(req.body.reportDate, req.body.provider, req.body.pspBatchId, req.body.pspGrossPaisa, req.body.pspFeesPaisa, req.body.pspNetPaisa, req.body.rawReport);
        res.status(201).json(result);
    }));
    /** C2.2: List reconciliation mismatches (admin/support). */
    payoutSettlementRoutes.get('/mismatches', requireAuth, requireRole('admin', 'support'), validate(listQuerySchema, 'query'), asyncHandler(async (req, res) => {
        const limit = req.query['limit'] ? Number(req.query['limit']) : 50;
        const mismatches = await service.getMismatches(limit);
        res.json(mismatches);
    }));
    return payoutSettlementRoutes;
}
export const payoutSettlementRoutes = createPayoutSettlementRoutes();
//# sourceMappingURL=routes.js.map