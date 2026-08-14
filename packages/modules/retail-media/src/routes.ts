/** Retail Media HTTP surface: self-serve campaign builder for brands. */
import { Router, type Request, type Response } from 'express';
import {
  RetailMediaService,
  expectedImpressions,
  expectedClicks,
  expectedConversions,
  type AdFormat,
  type CampaignStatus,
} from './index.js';

export interface RetailMediaRouteDeps {
  service: RetailMediaService;
  actor: (req: Request) => { role: string; sub: string } | null;
  /** Budget projection check: impression/click/clicks-per-order at 5% CVR. */
  projectedDelivery: (
    budgetPaisa: number,
    cpcPaisa: number,
    cpmPaisa: number,
  ) => {
    impressions: number;
    clicks: number;
    ordersAt5pctCvr: number;
  };
}

export function retailMediaRoutes(deps: RetailMediaRouteDeps): Router {
  const r = Router();
  const brandOnly = (req: Request, res: Response, next: () => void) => {
    const u = deps.actor(req);
    if (!u || (u.role !== 'brand' && u.role !== 'admin')) {
      res.status(403).json({ error: { code: 'FORBIDDEN', message: 'brand or admin only' } });
      return;
    }
    next();
  };

  r.post('/campaigns', brandOnly, async (req: Request, res: Response) => {
    const b = req.body as {
      name?: string;
      format?: AdFormat;
      budgetPaisa?: number;
      cpcBidPaisa?: number;
      cpmBidPaisa?: number;
    };
    const u = deps.actor(req)!;
    if (
      !b.name ||
      !b.format ||
      typeof b.budgetPaisa !== 'number' ||
      typeof b.cpcBidPaisa !== 'number' ||
      typeof b.cpmBidPaisa !== 'number'
    ) {
      res
        .status(400)
        .json({
          error: { code: 'BAD_REQUEST', message: 'name, format, budgetPaisa, cpcBidPaisa, cpmBidPaisa required' },
        });
      return;
    }
    try {
      const c = await deps.service.createCampaign({
        advertiserId: u.sub,
        name: b.name,
        format: b.format,
        budgetPaisa: b.budgetPaisa,
        cpcBidPaisa: b.cpcBidPaisa,
        cpmBidPaisa: b.cpmBidPaisa,
      });
      res
        .status(201)
        .json({ campaign: c, projectedDelivery: deps.projectedDelivery(c.budgetPaisa, c.cpcBidPaisa, c.cpmBidPaisa) });
    } catch (e) {
      res.status(422).json({ error: { code: 'UNPROCESSABLE', message: String(e) } });
    }
  });

  r.get('/campaigns', brandOnly, async (req: Request, res: Response) => {
    const u = deps.actor(req)!;
    res.json(await deps.service.listCampaigns(u.sub));
  });

  r.post('/campaigns/:id/transition', brandOnly, async (req: Request, res: Response) => {
    const to = String((req.body as { status?: string }).status ?? '') as CampaignStatus;
    try {
      res.json(await deps.service.transition(req.params['id'] as string, to));
    } catch (e) {
      res.status(422).json({ error: { code: 'UNPROCESSABLE', message: String(e) } });
    }
  });

  r.post('/campaigns/:id/delivery', brandOnly, async (req: Request, res: Response) => {
    const b = req.body as {
      impressions?: number;
      clicks?: number;
      spendPaisa?: number;
      netRevenuePaisa?: number;
      mrpRevenuePaisa?: number;
    };
    if (
      typeof b.impressions !== 'number' ||
      typeof b.clicks !== 'number' ||
      typeof b.spendPaisa !== 'number' ||
      typeof b.netRevenuePaisa !== 'number' ||
      typeof b.mrpRevenuePaisa !== 'number'
    ) {
      res
        .status(400)
        .json({
          error: {
            code: 'BAD_REQUEST',
            message: 'impressions, clicks, spendPaisa, netRevenuePaisa, mrpRevenuePaisa required',
          },
        });
      return;
    }
    try {
      await deps.service.recordDelivery(req.params['id'] as string, {
        impressions: b.impressions,
        clicks: b.clicks,
        spendPaisa: b.spendPaisa,
        netRevenuePaisa: b.netRevenuePaisa,
        mrpRevenuePaisa: b.mrpRevenuePaisa,
      });
      res.status(204).end();
    } catch (e) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: String(e) } });
    }
  });

  r.get('/campaigns/:id/stats', brandOnly, async (req: Request, res: Response) => {
    const s = await deps.service.campaignStats(req.params['id'] as string);
    if (!s) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'campaign not found' } });
      return;
    }
    res.json(s);
  });

  return r;
}

export function defaultProjectedDelivery(budgetPaisa: number, cpcPaisa: number, cpmPaisa: number) {
  const clicks = expectedClicks(budgetPaisa, cpcPaisa);
  return {
    impressions: expectedImpressions(budgetPaisa, cpmPaisa),
    clicks,
    ordersAt5pctCvr: expectedConversions(clicks, 0.05),
  };
}
