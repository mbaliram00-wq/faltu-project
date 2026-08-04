/** Subscription HTTP surface: ops issues invites, buyers claim + use. */
import { Router, type Request, type Response } from 'express';
import { SubscriptionService } from './index.js';

export interface SubscriptionRouteDeps {
  service: SubscriptionService;
  actor: (req: Request) => { role: string; sub: string } | null;
}

export function subscriptionRoutes(deps: SubscriptionRouteDeps): Router {
  const r = Router();
  const ops = (req: Request, res: Response, next: () => void) => {
    const u = deps.actor(req);
    if (!u || (u.role !== 'ops' && u.role !== 'admin')) {
      res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Not allowed' } });
      return;
    }
    next();
  };

  r.post('/invites', ops, async (req: Request, res: Response) => {
    const b = req.body as { code: string; maxUses?: number };
    if (!b.code) {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'code required' } });
      return;
    }
    res.status(201).json(await deps.service.issueInvite({ code: b.code, issuedBy: deps.actor(req)!.sub, maxUses: b.maxUses }));
  });

  r.post('/claim', async (req: Request, res: Response) => {
    const u = deps.actor(req);
    if (!u) {
      res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'login required' } });
      return;
    }
    const { code } = req.body as { code?: string };
    if (!code) {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'code required' } });
      return;
    }
    try {
      res.status(201).json(await deps.service.grantViaInvite({ userId: u.sub, code }));
    } catch (e) {
      res.status(409).json({ error: { code: 'CONFLICT', message: String(e) } });
    }
  });

  r.get('/me', async (req: Request, res: Response) => {
    const u = deps.actor(req);
    if (!u) {
      res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'login required' } });
      return;
    }
    res.json(await deps.service.getMembership(u.sub));
  });

  r.get('/coins', async (req: Request, res: Response) => {
    const u = deps.actor(req);
    if (!u) {
      res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'login required' } });
      return;
    }
    res.json(await deps.service.getCoins(u.sub));
  });

  r.post('/coins/redeem', async (req: Request, res: Response) => {
    const u = deps.actor(req);
    if (!u) {
      res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'login required' } });
      return;
    }
    const { amountPaisa } = req.body as { amountPaisa?: number };
    if (typeof amountPaisa !== 'number') {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'amountPaisa required' } });
      return;
    }
    res.json(await deps.service.redeemCoins(u.sub, amountPaisa));
  });

  r.post('/renew', async (req: Request, res: Response) => {
    const u = deps.actor(req);
    if (!u) {
      res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'login required' } });
      return;
    }
    try {
      res.json(await deps.service.renew(u.sub));
    } catch (e) {
      res.status(409).json({ error: { code: 'CONFLICT', message: String(e) } });
    }
  });

  return r;
}
