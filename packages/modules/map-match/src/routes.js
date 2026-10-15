/** Map-match HTTP surface: ops inspects matched tracks + manual replays. */
import { Router } from 'express';
import { MapMatchService, WINDOW_MIN_FIXES } from './index.js';
export function mapMatchRoutes(deps) {
    const r = Router();
    const opsOnly = (req, res, next) => {
        const u = deps.actor(req);
        if (!u || (u.role !== 'ops' && u.role !== 'admin')) {
            res.status(403).json({ error: { code: 'FORBIDDEN', message: 'ops or admin only' } });
            return;
        }
        next();
    };
    r.get('/status', opsOnly, (_req, res) => {
        res.json({
            valhalla: deps.valhallaUrl ? 'on' : 'off',
            broker: deps.brokerConfigured ? 'on' : 'off',
            windowMinFixes: WINDOW_MIN_FIXES,
        });
    });
    r.get('/tracks/:riderId', opsOnly, async (req, res) => {
        res.json(await deps.service.latestTracks(req.params['riderId']));
    });
    r.get('/track/:trackId', opsOnly, async (req, res) => {
        const t = await deps.service.getTrack(req.params['trackId']);
        if (!t) {
            res.status(404).json({ error: { code: 'NOT_FOUND', message: 'track not found' } });
            return;
        }
        res.json(t);
    });
    r.post('/match', opsOnly, async (req, res) => {
        const b = req.body;
        if (!b.riderId || !Array.isArray(b.points) || b.points.length === 0) {
            res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'riderId, points required' } });
            return;
        }
        res.json(await deps.service.matchTrack(b.riderId, b.points));
    });
    return r;
}
//# sourceMappingURL=routes.js.map