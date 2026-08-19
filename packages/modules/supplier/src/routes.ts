/**
 * Supplier HTTP surface: B2B supply-chain ops + supplier self-service.
 * Mounted at /supplier in the monolith. Roles: ops (create), supplier
 * (transition/statements), finance (markPaid).
 */

import { Router, type Request, type Response } from 'express';
import { SupplierService } from './index.js';

export interface SupplierRouteDeps {
  service: SupplierService;
  /** map AuthPayload role → actor id (sub) for audit; null when role not allowed */
  allowRoles: Record<string, true>;
  actor: (req: Request) => { role: string; sub: string } | null;
}

export function supplierRoutes(deps: SupplierRouteDeps): Router {
  const r = Router();
  const guard =
    (roles: string[]) =>
    (req: Request, res: Response, next: () => void): void => {
      const u = deps.actor(req);
      if (!u || !roles.some((role) => deps.allowRoles[u.role] && roles.includes(u.role))) {
        res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Not allowed' } });
        return;
      }
      next();
    };

  r.post(
    '/suppliers',
    guard(['ops', 'admin']),
    async (req: Request, res: Response) => {
      try {
        const b = req.body as {
          name: string;
          payoutCycle?: 'weekly' | 'fortnightly';
          commissionPct?: number;
          perOrderDeductionPaisa?: number;
          productIds?: string[];
        };
        if (!b.name) {
          res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'name required' } });
          return;
        }
        res.status(201).json(
          await deps.service.registerAccount({
            name: b.name,
            payoutCycle: b.payoutCycle ?? 'weekly',
            commissionPct: b.commissionPct ?? 12,
            perOrderDeductionPaisa: b.perOrderDeductionPaisa ?? 0,
            productIds: b.productIds ?? [],
          }),
        );
      } catch (e) {
        res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Internal error' } });
      }
    },
  );

  r.post(
    '/orders',
    guard(['ops', 'store']),
    async (req: Request, res: Response) => {
      try {
        const b = req.body as {
          supplierId: string;
          storeId: string;
          items: { productId: string; quantity: number }[];
          baseUnitPaisa: Record<string, number>;
          tiers?: { moq: number; unitPaisa: number }[];
        };
        res.status(201).json(await deps.service.createSupplyOrder(b));
      } catch (e) {
        res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Internal error' } });
      }
    },
  );

  r.post(
    '/orders/:id/transition',
    guard(['supplier', 'ops']),
    async (req: Request, res: Response) => {
      try {
        const to = (req.body as { to?: string }).to as 'ACCEPTED' | 'REJECTED' | 'FULFILLED' | undefined;
        if (!to || !['ACCEPTED', 'REJECTED', 'FULFILLED'].includes(to)) {
          res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'to required' } });
          return;
        }
        const order = await deps.service.transitionOrder(req.params['id'] as string, to);
        if (!order) {
          res.status(404).json({ error: { code: 'NOT_FOUND', message: 'order not found' } });
          return;
        }
        res.json(order);
      } catch (e) {
        res.status(409).json({ error: { code: 'CONFLICT', message: String(e) } });
      }
    },
  );

  r.get(
    '/orders',
    guard(['supplier', 'ops', 'finance']),
    async (req: Request, res: Response) => {
      const u = deps.actor(req)!;
      const supplierId = u.role === 'supplier' ? u.sub : (req.query['supplierId'] as string | undefined);
      if (!supplierId) {
        res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'supplierId required' } });
        return;
      }
      res.json(await deps.service.listSupplyOrders(supplierId));
    },
  );

  r.post(
    '/statements/generate',
    guard(['ops', 'finance']),
    async (req: Request, res: Response) => {
      const { supplierId } = req.body as { supplierId: string };
      const statement = await deps.service.generateStatement(supplierId, {});
      if (!statement) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'no fulfillments in cycle' } });
        return;
      }
      res.json(statement);
    },
  );

  r.post(
    '/statements/:id/paid',
    guard(['finance']),
    async (req: Request, res: Response) => {
      const statement = await deps.service.markPaid(req.params['id'] as string);
      if (!statement) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'statement not found' } });
        return;
      }
      res.json(statement);
    },
  );

  r.get(
    '/statements',
    guard(['supplier', 'finance', 'ops']),
    async (req: Request, res: Response) => {
      const u = deps.actor(req)!;
      const supplierId = u.role === 'supplier' ? u.sub : (req.query['supplierId'] as string | undefined);
      if (!supplierId) {
        res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'supplierId required' } });
        return;
      }
      res.json(await deps.service.listStatements(supplierId));
    },
  );

  return r;
}
