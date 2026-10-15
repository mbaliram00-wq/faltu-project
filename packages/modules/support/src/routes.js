import { Router } from 'express';
import { requireAuth } from '@faltu/utils/auth';
import { validate } from '@faltu/utils/validate';
import { asyncHandler, badRequest, forbidden } from '@faltu/utils/error';
import * as service from './service.js';
import { createCaseSchema, replySchema, updateCaseSchema } from './validators.js';
const OPS_ROLES = new Set(['admin', 'support']);
const CUSTOMER_ROLES = new Set(['buyer', 'rider']);
export function createSupportRoutes(deps) {
    // Name must stay `supportRoutes.*` for docs/scripts/check-api-contract.mjs markers.
    const supportRoutes = Router();
    const userOf = (req) => req.user;
    const opsOnly = (req) => {
        const user = userOf(req);
        if (!OPS_ROLES.has(user.role)) {
            throw forbidden('Support ops not allowed for this role');
        }
        return user;
    };
    supportRoutes.post('/', requireAuth, validate(createCaseSchema, 'body'), asyncHandler(async (req, res) => {
        const user = userOf(req);
        if (user.role !== 'buyer' && user.role !== 'rider') {
            throw forbidden('Only a buyer or rider may open a support case');
        }
        const body = req.body;
        const created = await service.createCase({
            buyerId: user.role === 'buyer' ? user.sub : undefined,
            riderId: user.role === 'rider' ? user.sub : undefined,
            subject: body.subject,
            message: body.message,
            orderId: body.orderId,
        }, deps);
        res.status(201).json(created);
    }));
    supportRoutes.get('/', requireAuth, asyncHandler(async (req, res) => {
        const user = userOf(req);
        const isOps = OPS_ROLES.has(user.role);
        if (!isOps && !CUSTOMER_ROLES.has(user.role)) {
            throw forbidden('Support cases not allowed for this role');
        }
        let status;
        if (req.query['status'] !== undefined && req.query['status'] !== '') {
            const s = String(req.query['status']).toUpperCase();
            if (!['OPEN', 'RESOLVED', 'CLOSED'].includes(s)) {
                throw badRequest('status must be OPEN, RESOLVED or CLOSED');
            }
            status = s;
        }
        let limit;
        if (req.query['limit'] !== undefined && req.query['limit'] !== '') {
            const n = Number(req.query['limit']);
            if (!Number.isInteger(n) || n < 1 || n > 200) {
                throw badRequest('limit must be an integer 1–200');
            }
            limit = n;
        }
        const rows = await service.listCases({
            ...(isOps
                ? {}
                : user.role === 'buyer'
                    ? { buyerId: user.sub }
                    : { riderId: user.sub }),
            status,
            limit,
        });
        res.json(rows);
    }));
    supportRoutes.get('/:id', requireAuth, asyncHandler(async (req, res) => {
        const user = userOf(req);
        const row = await service.getCase(req.params['id']);
        if (!row ||
            (!OPS_ROLES.has(user.role) &&
                row.buyerId !== user.sub &&
                row.riderId !== user.sub)) {
            throw forbidden('Support case not visible to this user');
        }
        res.json(row);
    }));
    supportRoutes.post('/:id/replies', requireAuth, validate(replySchema, 'body'), asyncHandler(async (req, res) => {
        const user = userOf(req);
        let role;
        if (OPS_ROLES.has(user.role)) {
            role = user.role === 'admin' ? 'admin' : 'support';
        }
        else if (user.role === 'buyer' || user.role === 'rider') {
            role = user.role;
        }
        else {
            throw forbidden('Cannot reply to support cases');
        }
        const body = req.body;
        const msg = await service.replyToCase(req.params['id'], {
            authorId: user.sub,
            authorRole: role,
            body: body.body,
        });
        res.status(201).json(msg);
    }));
    supportRoutes.patch('/:id', requireAuth, validate(updateCaseSchema, 'body'), asyncHandler(async (req, res) => {
        const user = opsOnly(req);
        const body = req.body;
        const updated = await service.updateCase(req.params['id'], {
            ...(body.status ? { status: body.status } : {}),
            ...(body.intent ? { intent: body.intent } : {}),
            agentId: user.sub,
        });
        res.json(updated);
    }));
    return supportRoutes;
}
export { createSupportRoutes as supportRoutes };
//# sourceMappingURL=routes.js.map