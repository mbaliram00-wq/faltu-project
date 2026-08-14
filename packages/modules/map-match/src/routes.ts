/** Map-match HTTP surface: ops inspects matched tracks + manual replays. */
import { Router, type Request, type Response } from 'express';
import { MapMatchService, WINDOW_MIN_FIXES, type MapPoint } from './index.js';

export interface MapMatchRouteDeps {
  service: MapMatchService;
  /** Valhalla URL configured? (status payload) */
  valhallaUrl?: string;
  /** Broker configured? (status payload) */
  brokerConfigured: boolean;
  actor: (req: Request) => { role: string; sub: string } | null;
}

export function mapMatchRoutes(deps: MapMatchRouteDeps): Router {
  const r = Router();
  const opsOnly = (req: Request, res: Response, next: () => void) => {
    const u = deps.actor(req);
    if (!u || (u.role !== 'ops' && u.role !== 'admin')) {
      res.status(403).json({ error: { code: 'FORBIDDEN', message: 'ops or admin only' } });
      return;
    }
    next();
  };

  r.get('/status', opsOnly, (_req: Request, res: Response) => {
    res.json({
      valhalla: deps.valhallaUrl ? 'on' : 'off',
      broker: deps.brokerConfigured ? 'on' : 'off',
      windowMinFixes: WINDOW_MIN_FIXES,
    });
  });

  r.get('/tracks/:riderId', opsOnly, async (req: Request, res: Response) => {
    res.json(await deps.service.latestTracks(req.params['riderId'] as string));
  });

  r.get('/track/:trackId', opsOnly, async (req: Request, res: Response) => {
    const t = await deps.service.getTrack(req.params['trackId'] as string);
    if (!t) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'track not found' } });
      return;
    }
    res.json(t);
  });

  r.post('/match', opsOnly, async (req: Request, res: Response) => {
    const b = req.body as { riderId?: string; points?: MapPoint[] };
    if (!b.riderId || !Array.isArray(b.points) || b.points.length === 0) {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'riderId, points required' } });
      return;
    }
    res.json(await deps.service.matchTrack(b.riderId, b.points));
  });

  return r;
}