/** Private Labels HTTP surface: ops/admin curate white-label brands + product tags. */
import { Router, type Request, type Response } from 'express';
import { PrivateLabelService, categoryMix } from './index.js';

export interface PrivateLabelRouteDeps {
  service: PrivateLabelService;
  actor: (req: Request) => { role: string; sub: string } | null;
  /** Live sales feed for the mix report: brand vs total per category. */
  provideSales: () => Promise<Record<string, { brandPaisa: number; totalPaisa: number }>>;
}

export function privateLabelRoutes(deps: PrivateLabelRouteDeps): Router {
  const r = Router();
  const ops = (req: Request, res: Response, next: () => void) => {
    const u = deps.actor(req);
    if (!u || (u.role !== 'ops' && u.role !== 'admin')) {
      res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Not allowed' } });
      return;
    }
    next();
  };

  r.post('/brands', ops, async (req: Request, res: Response) => {
    const b = req.body as { name?: string; manufacturer?: string; categories?: string[] };
    if (!b.name || !b.manufacturer || !Array.isArray(b.categories) || b.categories.length === 0) {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'name, manufacturer, categories required' } });
      return;
    }
    res
      .status(201)
      .json(await deps.service.registerBrand({ name: b.name, manufacturer: b.manufacturer, categories: b.categories }));
  });

  r.get('/brands', ops, async (_req: Request, res: Response) => {
    res.json(await deps.service.listBrands());
  });

  r.post('/products', ops, async (req: Request, res: Response) => {
    const b = req.body as {
      productId?: string;
      brandId?: string;
      category?: string;
      costPaisa?: number;
      listPricePaisa?: number;
    };
    if (
      !b.productId ||
      !b.brandId ||
      !b.category ||
      typeof b.costPaisa !== 'number' ||
      typeof b.listPricePaisa !== 'number'
    ) {
      res
        .status(400)
        .json({
          error: { code: 'BAD_REQUEST', message: 'productId, brandId, category, costPaisa, listPricePaisa required' },
        });
      return;
    }
    try {
      res.status(201).json(
        await deps.service.tagProduct({
          productId: b.productId,
          brandId: b.brandId,
          category: b.category,
          costPaisa: b.costPaisa,
          listPricePaisa: b.listPricePaisa,
        }),
      );
    } catch (e) {
      res.status(422).json({ error: { code: 'UNPROCESSABLE', message: String(e) } });
    }
  });

  r.get('/products', ops, async (req: Request, res: Response) => {
    const category = String(req.query['category'] ?? '');
    if (!category) {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'category query required' } });
      return;
    }
    res.json(await deps.service.overlaysByCategory(category));
  });

  r.get('/margin/:brandId', ops, async (req: Request, res: Response) => {
    const stats = await deps.service.marginStats(req.params['brandId'] as string);
    if (!stats) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'brand not found' } });
      return;
    }
    res.json(stats);
  });

  r.get('/mix', ops, async (_req: Request, res: Response) => {
    res.json({ byCategory: categoryMix(await deps.provideSales()) });
  });

  return r;
}
