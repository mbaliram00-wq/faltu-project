/** AI shopping assistant HTTP surface: POST /plan → cart lines. */
import { Router, type Request, type Response } from 'express';
import { ShoppingAssistantGraph, type AssistantProduct } from './index.js';

export interface AssistantRouteDeps {
  graph: ShoppingAssistantGraph;
  /** catalog search seam (monolith wires catalog module) */
  searchProducts: (query: string) => Promise<AssistantProduct[]>;
}

export function assistantRoutes(deps: AssistantRouteDeps): Router {
  const r = Router();

  r.post('/plan', async (req: Request, res: Response) => {
    const b = req.body as { query?: string; budgetPaisa?: number; vegOnly?: boolean };
    if (!b.query || typeof b.budgetPaisa !== 'number') {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'query and budgetPaisa required' } });
      return;
    }
    const products = await deps.searchProducts(b.query);
    const stock: Record<string, number> = {};
    for (const p of products) stock[p.id] = p.available;
    const result = await deps.graph.run({
      userId: 'assistant',
      query: b.query,
      budgetPaisa: b.budgetPaisa,
      stock,
      vegOnly: b.vegOnly,
    });
    res.json(result);
  });

  return r;
}
