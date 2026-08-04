/** Experimentation HTTP surface: ops runs the 7-agent loop. */
import { Router, type Request, type Response } from 'express';
import { ExperimentationPipeline } from './index.js';

export interface ExperimentsRouteDeps {
  pipeline: ExperimentationPipeline;
}

export function experimentsRoutes(deps: ExperimentsRouteDeps): Router {
  const r = Router();

  r.post('/run', async (req: Request, res: Response) => {
    const b = req.body as { metric: string; baseline: number; variant: string; mdePct?: number };
    if (!b.metric || typeof b.baseline !== 'number' || !b.variant) {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'metric, baseline, variant required' } });
      return;
    }
    res.json(await deps.pipeline.run({ metric: b.metric, baseline: b.baseline, variant: b.variant, mdePct: b.mdePct }));
  });

  return r;
}
