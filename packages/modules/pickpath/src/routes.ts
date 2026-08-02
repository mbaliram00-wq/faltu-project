/** Pick-path HTTP surface: ops generates picker worklists. */
import { Router, type Request, type Response } from 'express';
import { batchOrders, sequenceByZone, type Layout, type PickItem } from './index.js';

export type PickpathRouteDeps = {
  layout: Layout;
  /** orders with item positions (monolith wires store layout + order items) */
  ordersForBatch: () => Promise<Array<{ orderId: string; items: PickItem[] }>>;
};

export function pickpathRoutes(deps: PickpathRouteDeps): Router {
  const r = Router();

  r.post('/batch', async (_req: Request, res: Response) => {
    const orders = await deps.ordersForBatch();
    res.json(batchOrders({ layout: deps.layout, orders }));
  });

  r.post('/sequence', async (req: Request, res: Response) => {
    const items = (req.body as { items?: PickItem[] }).items;
    if (!items?.length) {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'items required' } });
      return;
    }
    res.json(sequenceByZone(deps.layout, items));
  });

  return r;
}
