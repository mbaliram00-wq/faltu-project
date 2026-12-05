import { Router, type Request } from 'express';
import { requireAuth } from '@faltu/utils/auth';
import { validate } from '@faltu/utils/validate';
import { asyncHandler, badRequest, forbidden } from '@faltu/utils/error';
import type { AuthPayload } from '@faltu/utils/auth';
import * as service from './service.js';
import type { SupportServiceDeps } from './service.js';
import { createCaseSchema, replySchema, updateCaseSchema } from './validators.js';
import type { SupportAuthorRole, SupportCaseStatus } from './types.js';

const OPS_ROLES = new Set(['admin', 'support']);
const CUSTOMER_ROLES = new Set(['buyer', 'rider']);

export function createSupportRoutes(deps: SupportServiceDeps): ReturnType<typeof Router> {
  // Name must stay `supportRoutes.*` for docs/scripts/check-api-contract.mjs markers.
  const supportRoutes: ReturnType<typeof Router> = Router();

  const userOf = (req: Request): AuthPayload =>
    (req as unknown as Record<string, unknown>).user as AuthPayload;

  const opsOnly = (req: Request): AuthPayload => {
    const user = userOf(req);
    if (!OPS_ROLES.has(user.role)) {
      throw forbidden('Support ops not allowed for this role');
    }
    return user;
  };

  supportRoutes.post(
    '/',
    requireAuth,
    validate(createCaseSchema, 'body'),
    asyncHandler(async (req, res) => {
      const user = userOf(req);
      if (user.role !== 'buyer' && user.role !== 'rider') {
        throw forbidden('Only a buyer or rider may open a support case');
      }
      const body = req.body as { subject: string; message: string; orderId?: string };
      const idemKey =
        (req.headers['idempotency-key'] as string | undefined) ??
        (req.headers['x-idempotency-key'] as string | undefined);
      const created = await service.createCase(
        {
          viewer: { role: user.role, id: user.sub },
          buyerId: user.role === 'buyer' ? user.sub : undefined,
          riderId: user.role === 'rider' ? user.sub : undefined,
          subject: body.subject,
          message: body.message,
          orderId: body.orderId,
          ...(idemKey ? { idempotencyKey: idemKey } : {}),
        },
        deps,
      );
      res.status(201).json(created);
    }),
  );

  supportRoutes.get(
    '/',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = userOf(req);
      const isOps = OPS_ROLES.has(user.role);
      if (!isOps && !CUSTOMER_ROLES.has(user.role)) {
        throw forbidden('Support cases not allowed for this role');
      }
      let status: SupportCaseStatus | undefined;
      if (req.query['status'] !== undefined && req.query['status'] !== '') {
        const s = String(req.query['status']).toUpperCase();
        if (!['OPEN', 'RESOLVED', 'CLOSED'].includes(s)) {
          throw badRequest('status must be OPEN, RESOLVED or CLOSED');
        }
        status = s as SupportCaseStatus;
      }
      let limit: number | undefined;
      if (req.query['limit'] !== undefined && req.query['limit'] !== '') {
        const n = Number(req.query['limit']);
        if (!Number.isInteger(n) || n < 1 || n > 200) {
          throw badRequest('limit must be an integer 1–200');
        }
        limit = n;
      }
      const rawOrderId = req.query['orderId'];
      const orderId = rawOrderId === undefined ? undefined : String(rawOrderId).trim();
      if (
        rawOrderId !== undefined &&
        (!orderId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(orderId))
      ) {
        throw badRequest('orderId must be a UUID');
      }
      const rows = await service.listCases({
        ...(isOps
          ? {}
          : user.role === 'buyer'
            ? { buyerId: user.sub }
            : { riderId: user.sub }),
        ...(orderId ? { orderId } : {}),
        status,
        limit,
      });
      res.json(rows);
    }),
  );

  supportRoutes.get(
    '/:id',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = userOf(req);
      const row = await service.getCase(req.params['id'] as string);
      if (
        !row ||
        (!OPS_ROLES.has(user.role) &&
          row.buyerId !== user.sub &&
          row.riderId !== user.sub)
      ) {
        throw forbidden('Support case not visible to this user');
      }
      res.json(row);
    }),
  );

  /** Stage 1 W7: the case timeline — case messages + the order's event trail. */
  supportRoutes.get(
    '/:id/timeline',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = userOf(req);
      const row = await service.getCase(req.params['id'] as string);
      if (
        !row ||
        (!OPS_ROLES.has(user.role) &&
          row.buyerId !== user.sub &&
          row.riderId !== user.sub)
      ) {
        throw forbidden('Support case not visible to this user');
      }
      res.json(
        await service.getCaseTimeline(req.params['id'] as string, deps, {
          role: user.role,
          id: user.sub,
        }),
      );
    }),
  );

  supportRoutes.post(
    '/:id/replies',
    requireAuth,
    validate(replySchema, 'body'),
    asyncHandler(async (req, res) => {
      const user = userOf(req);
      let role: SupportAuthorRole;
      if (OPS_ROLES.has(user.role)) {
        role = user.role === 'admin' ? 'admin' : 'support';
      } else if (user.role === 'buyer' || user.role === 'rider') {
        role = user.role;
      } else {
        throw forbidden('Cannot reply to support cases');
      }
      const body = req.body as { body: string };
      const idemKey =
        (req.headers['idempotency-key'] as string | undefined) ??
        (req.headers['x-idempotency-key'] as string | undefined);
      const msg = await service.replyToCase(req.params['id'] as string, {
        authorId: user.sub,
        authorRole: role,
        body: body.body,
        ...(idemKey ? { idempotencyKey: idemKey } : {}),
      });
      res.status(201).json(msg);
    }),
  );

  supportRoutes.patch(
    '/:id',
    requireAuth,
    validate(updateCaseSchema, 'body'),
    asyncHandler(async (req, res) => {
      const user = opsOnly(req);
      const body = req.body as { status?: SupportCaseStatus; intent?: string };
      const updated = await service.updateCase(req.params['id'] as string, {
        ...(body.status ? { status: body.status } : {}),
        ...(body.intent ? { intent: body.intent as never } : {}),
        agentId: user.sub,
      });
      res.json(updated);
    }),
  );

  return supportRoutes;
}

export { createSupportRoutes as supportRoutes };
