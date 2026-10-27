import { Router, type Request, type Router as ExpressRouter } from 'express';
import { requireAuth } from '@faltu/utils/auth';
import type { ReturnStatus } from '@faltu/db';
import { validate } from '@faltu/utils/validate';
import { asyncHandler, badRequest, forbidden } from '@faltu/utils/error';
import type { AuthPayload } from '@faltu/utils/auth';
import * as service from './service.js';
import type { ReturnsServiceDeps } from './service.js';
import {
  createReturnSchema,
  inspectReturnSchema,
  resolveReturnSchema,
} from './validators.js';

const OPS_ROLES = new Set(['admin', 'support']);

export function createReturnRoutes(deps: ReturnsServiceDeps): ReturnType<typeof Router> {
  // Name must stay `returnsRoutes.*` for docs/scripts/check-api-contract.mjs markers.
  const returnsRoutes: ReturnType<typeof Router> = Router();

  const userOf = (req: Request): AuthPayload =>
    (req as unknown as Record<string, unknown>).user as AuthPayload;

  const opsOnly = (req: Request): AuthPayload => {
    const user = userOf(req);
    if (!OPS_ROLES.has(user.role)) {
      throw forbidden('Returns ops not allowed for this role');
    }
    return user;
  };

  returnsRoutes.post(
    '/',
    requireAuth,
    validate(createReturnSchema, 'body'),
    asyncHandler(async (req, res) => {
      const user = userOf(req);
      if (user.role !== 'buyer') throw forbidden('Only a buyer may request a return');
      const body = req.body as {
        orderId: string;
        reasonCode: string;
        description?: string;
        evidenceUrls?: string[];
        orderItemIds?: string[];
      };
      const ret = await service.createReturnRequest(
        {
          orderId: body.orderId,
          buyerId: user.sub,
          reasonCode: body.reasonCode as never,
          description: body.description,
          evidenceUrls: body.evidenceUrls,
          orderItemIds: body.orderItemIds,
        },
        deps,
      );
      res.status(201).json(ret);
    }),
  );

  returnsRoutes.get(
    '/',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = userOf(req);
      const isOps = OPS_ROLES.has(user.role);
      if (!isOps && user.role !== 'buyer') {
        throw forbidden('Returns not allowed for this role');
      }
      let status: ReturnStatus | undefined;
      if (req.query['status'] !== undefined && req.query['status'] !== '') {
        status = String(req.query['status']).toUpperCase() as ReturnStatus;
        if (!['PENDING', 'CANCELLED', 'RESOLVED'].includes(status)) {
          throw badRequest('status must be PENDING, CANCELLED or RESOLVED');
        }
      }
      let limit: number | undefined;
      if (req.query['limit'] !== undefined && req.query['limit'] !== '') {
        const n = Number(req.query['limit']);
        if (!Number.isInteger(n) || n < 1 || n > 200) {
          throw badRequest('limit must be an integer 1–200');
        }
        limit = n;
      }
      const rows = await service.listReturnRequests({
        ...(isOps ? {} : { buyerId: user.sub }),
        status,
        limit,
      });
      res.json(rows);
    }),
  );

  returnsRoutes.get(
    '/:id',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = userOf(req);
      const ret = await service.getReturnRequest(req.params['id'] as string);
      if (!ret || (!OPS_ROLES.has(user.role) && ret.buyerId !== user.sub)) {
        throw forbidden('Return not visible to this user');
      }
      res.json(ret);
    }),
  );

  returnsRoutes.post(
    '/:id/cancel',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = userOf(req);
      const ret = await service.cancelReturnRequest(req.params['id'] as string, user.sub, deps);
      res.json(ret);
    }),
  );

  returnsRoutes.post(
    '/:id/inspect',
    requireAuth,
    validate(inspectReturnSchema, 'body'),
    asyncHandler(async (req, res) => {
      const user = opsOnly(req);
      const ret = await service.inspectReturn(
        req.params['id'] as string,
        user.sub,
        req.body as { verified: boolean; notes?: string; fssaiFlag?: boolean },
        deps,
      );
      res.json(ret);
    }),
  );

  returnsRoutes.post(
    '/:id/resolve',
    requireAuth,
    validate(resolveReturnSchema, 'body'),
    asyncHandler(async (req, res) => {
      const user = opsOnly(req);
      if (user.role !== 'admin') throw forbidden('Only admin may override a resolution');
      const ret = await service.resolveReturn(
        req.params['id'] as string,
        user.sub,
        req.body as { type: 'REFUND' | 'REPLACEMENT' | 'COUPON' | 'REJECTED'; amountPaisa?: number; notes?: string },
        deps,
      );
      res.json(ret);
    }),
  );

  return returnsRoutes;
}

export const returnsRoutes: ExpressRouter = createReturnRoutes({
  requestReturn: async () => null,
  completeReturn: async () => null,
  rejectOrder: async () => null,
});