/** Gourmet HTTP surface: curated section for buyer app + ops curation. */
import { Router, type Request, type Response } from 'express';
import { GourmetService, curatedSection, type GourmetOverlay, type CurationInput } from './index.js';

export interface GourmetRouteDeps {
  service: GourmetService;
  /** catalog products for the section (monolith wires catalog lookup) */
  catalogForSection: () => Promise<CurationInput[]>;
}

export function gourmetRoutes(deps: GourmetRouteDeps): Router {
  const r = Router();

  r.get('/section', async (_req: Request, res: Response) => {
    const products = await deps.catalogForSection();
    const ids = products.map((p) => p.id);
    const overlay: Record<string, GourmetOverlay> = {};
    for (const id of ids) {
      const o = await deps.service.getOverlay(id);
      if (o) overlay[id] = o;
    }
    res.json(curatedSection(products, overlay));
  });

  r.post('/curate', async (req: Request, res: Response) => {
    const b = req.body as { productId: string; rank: number; badge?: string; pricePaisa?: number };
    if (!b.productId || typeof b.rank !== 'number') {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'productId and rank required' } });
      return;
    }
    res.status(201).json(await deps.service.curate(b));
  });

  return r;
}
