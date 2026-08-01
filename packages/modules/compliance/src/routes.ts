import { Router, type Request, type Router as ExpressRouter } from 'express';
import { requireAuth } from '@faltu/utils/auth';
import { validate } from '@faltu/utils/validate';
import { asyncHandler, badRequest, forbidden } from '@faltu/utils/error';
import type { AuthPayload } from '@faltu/utils/auth';
import * as service from './service.js';
import { filingBodySchema } from './validators.js';

const OPS_ROLES = new Set(['admin', 'partner', 'manager', 'support']);

export function createComplianceRoutes(): ReturnType<typeof Router> {
  // Name must stay `complianceRoutes.*` for docs/scripts/check-api-contract.mjs markers.
  const complianceRoutes: ReturnType<typeof Router> = Router();

  const opsOnly = (req: Request) => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
    if (!OPS_ROLES.has(user.role)) {
      throw forbidden('Compliance data not allowed for this role');
    }
    return user;
  };

  const quarterParam = (raw: unknown): string => {
    const q = String(raw ?? '');
    if (!/^\d{4}-Q[1-4]$/.test(q)) throw badRequest('quarter must be YYYY-Q1..Q4');
    return q;
  };

  const stateParam = (raw: unknown): string => {
    const s = String(raw ?? '').toUpperCase();
    if (!/^[A-Z]{2,16}$/.test(s)) throw badRequest('state must be an uppercase name');
    return s;
  };

  complianceRoutes.get(
    '/welfare/:state/:quarter',
    requireAuth,
    asyncHandler(async (req, res) => {
      opsOnly(req);
      const summary = await service.getWelfareSummary(
        stateParam(req.params['state']),
        quarterParam(req.params['quarter']),
      );
      res.json(summary);
    }),
  );

  complianceRoutes.post(
    '/welfare/:state/:quarter/filing',
    requireAuth,
    validate(filingBodySchema, 'body'),
    asyncHandler(async (req, res) => {
      const user = opsOnly(req);
      if (user.role !== 'admin' && user.role !== 'support') {
        throw forbidden('Only admin/support may mark a filing deposited');
      }
      const filing = await service.markFilingDeposited(
        stateParam(req.params['state']),
        quarterParam(req.params['quarter']),
        req.body as { depositDate?: string; receiptUrl?: string },
      );
      res.json(filing);
    }),
  );

  /** Rider transparency: own welfare accruals (any role sees own rows). */
  complianceRoutes.get(
    '/welfare/me',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const rows = await service.listAccruals({ riderId: user.sub, limit: 200 });
      const totalPaisa = rows.reduce((sum, r) => sum + r.feePaisa, 0);
      const byQuarter = new Map<string, { rides: number; feePaisa: number }>();
      for (const r of rows) {
        const q = byQuarter.get(r.quarter) ?? { rides: 0, feePaisa: 0 };
        q.rides += 1;
        q.feePaisa += r.feePaisa;
        byQuarter.set(r.quarter, q);
      }
      res.json({
        riderId: user.sub,
        totalRides: rows.length,
        totalPaisa,
        quarters: [...byQuarter.entries()].map(([quarter, v]) => ({ quarter, ...v })),
        rows,
      });
    }),
  );

  complianceRoutes.get(
    '/accruals',
    requireAuth,
    asyncHandler(async (req, res) => {
      opsOnly(req);
      const riderId = req.query['riderId'] != null ? String(req.query['riderId']) : undefined;
      const state = req.query['state'] != null ? stateParam(req.query['state']) : undefined;
      const quarter =
        req.query['quarter'] != null ? quarterParam(req.query['quarter']) : undefined;
      let limit: number | undefined;
      if (req.query['limit'] !== undefined && req.query['limit'] !== '') {
        const n = Number(req.query['limit']);
        if (!Number.isInteger(n) || n < 1 || n > 200) {
          throw badRequest('limit must be an integer 1–200');
        }
        limit = n;
      }
      const rows = await service.listAccruals({ riderId, state, quarter, limit });
      res.json(rows);
    }),
  );

  return complianceRoutes;
}

export const complianceRoutes: ExpressRouter = createComplianceRoutes();
