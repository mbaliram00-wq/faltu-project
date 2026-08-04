/** DR controller HTTP surface: ops status + manual tick. */
import { Router, type Request, type Response } from 'express';
import { DrController } from './index.js';

export interface DrRouteDeps {
  controller: DrController;
}

export function drRoutes(deps: DrRouteDeps): Router {
  const r = Router();

  r.get('/status', async (_req: Request, res: Response) => {
    res.json(await deps.controller.getStatus());
  });

  r.post('/tick', async (_req: Request, res: Response) => {
    res.json(await deps.controller.tick());
  });

  r.post('/reset', async (req: Request, res: Response) => {
    const reason = (req.body as { reason?: string }).reason;
    res.json(await deps.controller.reset(reason));
  });

  return r;
}
