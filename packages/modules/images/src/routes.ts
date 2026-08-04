/** Image metadata HTTP surface: aspect box for CLS-free layouts. */
import { Router, type Request, type Response } from 'express';
import { ImageService } from './index.js';

export interface ImageRouteDeps {
  service: ImageService;
}

export function imageRoutes(deps: ImageRouteDeps): Router {
  const r = Router();

  r.get('/meta/:productId', async (req: Request, res: Response) => {
    const meta = await deps.service.getMeta(req.params['productId'] as string);
    if (!meta) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'no image meta' } });
      return;
    }
    res.json(meta);
  });

  return r;
}
