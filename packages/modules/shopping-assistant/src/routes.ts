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
    const b = req.body as {
      query?: string;
      budgetPaisa?: number;
      vegOnly?: boolean;
      priorQuery?: string;
      priorLines?: unknown;
    };
    if (
      !b.query ||
      typeof b.budgetPaisa !== 'number' ||
      !Number.isFinite(b.budgetPaisa) ||
      !Number.isInteger(b.budgetPaisa) ||
      b.budgetPaisa < 0
    ) {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'query and non-negative integer budgetPaisa (paisa) required' } });
      return;
    }
    const products = await deps.searchProducts(b.query);
    const stock: Record<string, number> = {};
    for (const p of products) stock[p.id] = p.available;
    const priorLines = Array.isArray(b.priorLines)
      ? b.priorLines
          .filter((l): l is { productId: string; quantity: number } => {
            if (typeof l !== 'object' || l == null) return false;
            const pid = (l as { productId?: unknown }).productId;
            const q = (l as { quantity?: unknown }).quantity;
            return typeof pid === 'string' && pid.length > 0 && typeof q === 'number' && Number.isInteger(q) && q > 0;
          })
          .map((l) => ({ productId: l.productId, quantity: l.quantity }))
      : undefined;
    const result = await deps.graph.run({
      userId: 'assistant',
      query: b.query,
      budgetPaisa: b.budgetPaisa,
      stock,
      vegOnly: b.vegOnly,
      priorQuery: b.priorQuery,
      priorLines,
    });
    res.json(result);
  });

  return r;
}
