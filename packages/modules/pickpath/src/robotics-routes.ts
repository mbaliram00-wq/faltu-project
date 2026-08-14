/** Robotics HTTP surface: ops manages AMR fleet + demand plans. */
import { Router, type Request, type Response } from 'express';
import { AmrFleetService } from './robotics.js';

export interface RoboticsRouteDeps {
  service: AmrFleetService;
  actor: (req: Request) => { role: string; sub: string } | null;
}

export function roboticsRoutes(deps: RoboticsRouteDeps): Router {
  const r = Router();
  const opsOnly = (req: Request, res: Response, next: () => void) => {
    const u = deps.actor(req);
    if (!u || (u.role !== 'ops' && u.role !== 'admin')) {
      res.status(403).json({ error: { code: 'FORBIDDEN', message: 'ops or admin only' } });
      return;
    }
    next();
  };

  r.post('/robots', opsOnly, async (req: Request, res: Response) => {
    const b = req.body as { id?: string; maxPicksHr?: number };
    if (!b.id || typeof b.maxPicksHr !== 'number') {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'id, maxPicksHr required' } });
      return;
    }
    res.status(201).json(await deps.service.registerRobot({ id: b.id, maxPicksHr: b.maxPicksHr }));
  });

  r.get('/robots', opsOnly, async (_req: Request, res: Response) => {
    res.json(await deps.service.listRobots());
  });

  r.post('/robots/:id/telemetry', opsOnly, async (req: Request, res: Response) => {
    const b = req.body as { batteryPct?: number; motorOk?: boolean; lidarOk?: boolean };
    if (typeof b.batteryPct !== 'number' || typeof b.motorOk !== 'boolean' || typeof b.lidarOk !== 'boolean') {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'batteryPct, motorOk, lidarOk required' } });
      return;
    }
    try {
      res.json(
        await deps.service.telemetry(req.params['id'] as string, {
          batteryPct: b.batteryPct as number,
          motorOk: b.motorOk as boolean,
          lidarOk: b.lidarOk as boolean,
        }),
      );
    } catch (e) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: String(e) } });
    }
  });

  r.get('/robots/:id/maintenance', opsOnly, async (req: Request, res: Response) => {
    res.json(await deps.service.maintenanceLog(req.params['id'] as string));
  });

  r.get('/fleet/status', opsOnly, async (_req: Request, res: Response) => {
    res.json(await deps.service.fleetStatus());
  });

  r.post('/fleet/plan', opsOnly, async (req: Request, res: Response) => {
    const b = req.body as { ordersPerDay?: number; picksPerOrder?: number; shiftHours?: number };
    if (typeof b.ordersPerDay !== 'number' || typeof b.picksPerOrder !== 'number' || typeof b.shiftHours !== 'number') {
      res
        .status(400)
        .json({ error: { code: 'BAD_REQUEST', message: 'ordersPerDay, picksPerOrder, shiftHours required' } });
      return;
    }
    res.json(
      await deps.service.planForDemand({
        ordersPerDay: b.ordersPerDay as number,
        picksPerOrder: b.picksPerOrder as number,
        shiftHours: b.shiftHours as number,
      }),
    );
  });

  return r;
}
