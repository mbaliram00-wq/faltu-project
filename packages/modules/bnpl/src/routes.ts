/** BNPL / Pay Later HTTP surface: buyer checkout flow + ops delinquency. */
import { Router, type Request, type Response } from 'express';
import { BnplService } from './index.js';

export interface BnplRouteDeps {
  service: BnplService;
  actor: (req: Request) => { role: string; sub: string } | null;
  /** Account age in days drives credit line + eligibility (30-day floor). */
  accountAgeDays: (userId: string) => Promise<number>;
}

export function bnplRoutes(deps: BnplRouteDeps): Router {
  const r = Router();
  const buyer = (req: Request, res: Response, next: () => void) => {
    const u = deps.actor(req);
    if (!u || u.role !== 'buyer') {
      res.status(403).json({ error: { code: 'FORBIDDEN', message: 'buyer only' } });
      return;
    }
    next();
  };
  const ops = (req: Request, res: Response, next: () => void) => {
    const u = deps.actor(req);
    if (!u || (u.role !== 'ops' && u.role !== 'admin')) {
      res.status(403).json({ error: { code: 'FORBIDDEN', message: 'ops or admin only' } });
      return;
    }
    next();
  };

  r.get('/account', buyer, async (req: Request, res: Response) => {
    const u = deps.actor(req)!;
    res.json(await deps.service.ensureAccount(u.sub, await deps.accountAgeDays(u.sub)));
  });

  r.post('/approve', buyer, async (req: Request, res: Response) => {
    const u = deps.actor(req)!;
    const b = req.body as { amountPaisa?: number; orderId?: string; schedule?: '3x' | '6x' };
    if (typeof b.amountPaisa !== 'number' || !b.orderId) {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'amountPaisa, orderId required' } });
      return;
    }
    res.json(
      await deps.service.approve({
        userId: u.sub,
        amountPaisa: b.amountPaisa,
        orderId: b.orderId,
        schedule: b.schedule,
        accountAgeDays: await deps.accountAgeDays(u.sub),
      }),
    );
  });

  r.post('/lock', buyer, async (req: Request, res: Response) => {
    const u = deps.actor(req)!;
    const b = req.body as { orderId?: string; amountPaisa?: number };
    if (!b.orderId || typeof b.amountPaisa !== 'number') {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'orderId, amountPaisa required' } });
      return;
    }
    try {
      const decision = await deps.service.approve({
        userId: u.sub,
        amountPaisa: b.amountPaisa,
        orderId: b.orderId,
        accountAgeDays: await deps.accountAgeDays(u.sub),
      });
      if (!decision.approved) {
        res.status(422).json({ error: { code: 'UNPROCESSABLE', message: decision.reason } });
        return;
      }
      const acct = await deps.service.lockCredit(u.sub, b.orderId, b.amountPaisa);
      await deps.service.saveSchedule(u.sub, b.orderId, decision.installments);
      res.json(acct);
    } catch (e) {
      res.status(409).json({ error: { code: 'CONFLICT', message: String(e) } });
    }
  });

  r.get('/installments/:orderId', buyer, async (req: Request, res: Response) => {
    const u = deps.actor(req)!;
    res.json(await deps.service.getInstallments(u.sub, req.params['orderId'] as string));
  });

  r.post('/installments/:orderId/:number/pay', buyer, async (req: Request, res: Response) => {
    const u = deps.actor(req)!;
    const paid = await deps.service.payInstallment(
      u.sub,
      req.params['orderId'] as string,
      Number(req.params['number']),
    );
    if (!paid) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'installment not found or already paid' } });
      return;
    }
    res.status(204).end();
  });

  r.post('/delinquency/record', ops, async (req: Request, res: Response) => {
    const b = req.body as { userId?: string };
    if (!b.userId) {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'userId required' } });
      return;
    }
    await deps.service.recordMissedInstallment(b.userId);
    res.status(204).end();
  });

  return r;
}
