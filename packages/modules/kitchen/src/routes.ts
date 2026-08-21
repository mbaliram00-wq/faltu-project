/**
 * Kitchen HTTP surface: ops manage kitchens + menus; kitchen staff route,
 * confirm, prep, mark ready; buyer checkout routes via ops/store seam.
 * Mounted at /kitchen in the monolith.
 */

import { Router, type Request, type Response } from 'express';
import { KitchenService } from './index.js';

export interface KitchenRouteDeps {
  service: KitchenService;
  actor: (req: Request) => { role: string; sub: string } | null;
}

const OPS = ['ops', 'admin', 'manager'];
const KITCHEN = ['kitchen', 'ops', 'admin', 'manager'];

export function kitchenRoutes(deps: KitchenRouteDeps): Router {
  const r = Router();
  const guard =
    (roles: string[]) =>
    (req: Request, res: Response, next: () => void): void => {
      const u = deps.actor(req);
      if (!u || !roles.includes(u.role)) {
        res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Not allowed' } });
        return;
      }
      next();
    };

  r.post(
    '/kitchens',
    guard(OPS),
    async (req: Request, res: Response) => {
      const b = req.body as { name: string; cuisine: string; commissionPct?: number; prepSlaMin?: number; hours: { open: string; close: string }; citySlug?: string };
      if (!b.name || !b.hours) {
        res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'name and hours required' } });
        return;
      }
      res.status(201).json(
        await deps.service.registerKitchen({
          name: b.name,
          cuisine: b.cuisine ?? 'multi',
          commissionPct: b.commissionPct ?? 18,
          prepSlaMin: b.prepSlaMin ?? 25,
          hours: b.hours,
          ...(b.citySlug ? { citySlug: b.citySlug } : {}),
          status: 'active',
        }),
      );
    },
  );

  r.post(
    '/kitchens/:id/menu',
    guard(KITCHEN),
    async (req: Request, res: Response) => {
      const b = req.body as { name: string; pricePaisa: number; veg?: boolean; prepMinutes?: number };
      if (!b.name || typeof b.pricePaisa !== 'number') {
        res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'name and pricePaisa required' } });
        return;
      }
      res.status(201).json(
        await deps.service.addMenuItem({
          kitchenId: req.params['id'] as string,
          name: b.name,
          pricePaisa: b.pricePaisa,
          veg: b.veg ?? false,
          available: true,
          prepMinutes: b.prepMinutes ?? 10,
        }),
      );
    },
  );

  r.get('/kitchens/:id/menu', guard(KITCHEN), async (req: Request, res: Response) => {
    res.json(await deps.service.listMenu(req.params['id'] as string));
  });

  r.post(
    '/orders',
    guard(OPS),
    async (req: Request, res: Response) => {
      const b = req.body as { kitchenId: string; buyerOrderId: string; items: { menuItemId: string; quantity: number }[] };
      try {
        res.status(201).json(await deps.service.routeOrder(b));
      } catch (e) {
        res.status(409).json({ error: { code: 'CONFLICT', message: String(e) } });
      }
    },
  );

  r.post(
    '/orders/:id/transition',
    guard(KITCHEN),
    async (req: Request, res: Response) => {
      const to = (req.body as { to?: string }).to as 'CONFIRMED' | 'REJECTED' | 'PREPARING' | 'READY' | 'PICKED_UP' | undefined;
      if (!to || !['CONFIRMED', 'REJECTED', 'PREPARING', 'READY', 'PICKED_UP'].includes(to)) {
        res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'to required' } });
        return;
      }
      try {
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

  r.get('/orders/:id', guard(KITCHEN), async (req: Request, res: Response) => {
    const order = await deps.service.getOrder(req.params['id'] as string);
    if (!order) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'order not found' } });
      return;
    }
    res.json(order);
  });

  return r;
}
