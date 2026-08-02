/**
 * Pharmacy HTTP surface: Rx-gated medicine ordering. Buyer submits
 * prescriptions + orders; pharmacist reviews; pharmacy staff dispenses.
 * Mounted at /pharmacy in the monolith.
 */

import { Router, type Request, type Response } from 'express';
import { PharmacyService } from './index.js';

export type PharmacyRouteDeps = {
  service: PharmacyService;
  actor: (req: Request) => { role: string; sub: string } | null;
};

const OPS = ['ops', 'admin'];
const PHARMACIST = ['pharmacist', 'ops', 'admin'];
const PHARMACY_STAFF = ['pharmacy', 'pharmacist', 'ops', 'admin'];

export function pharmacyRoutes(deps: PharmacyRouteDeps): Router {
  const r = Router();
  const guard =
    (roles: string[]) =>
    (req: Request, res: Response, next: () => void): void => {
      const u = deps.actor(req);
      if (!u || !roles.includes(u.role)) {
        res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Not allowed' } });
        return;
      }
      next();
    };

  r.get('/pharmacies', async (_req: Request, res: Response) => {
    res.json(await deps.service.listPharmacies());
  });

  r.post(
    '/pharmacies',
    guard(OPS),
    async (req: Request, res: Response) => {
      const b = req.body as { name: string; license: string };
      if (!b.name || !b.license) {
        res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'name and license required' } });
        return;
      }
      res.status(201).json(await deps.service.registerPharmacy({ ...b, status: 'active' }));
    },
  );

  r.post(
    '/pharmacies/:id/items',
    guard(PHARMACY_STAFF),
    async (req: Request, res: Response) => {
      const b = req.body as { name: string; pricePaisa: number; schedule: 'H' | 'S' | 'OTC' };
      if (!b.name || typeof b.pricePaisa !== 'number' || !['H', 'S', 'OTC'].includes(b.schedule)) {
        res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'name, pricePaisa, schedule required' } });
        return;
      }
      res.status(201).json(
        await deps.service.addItem({
          pharmacyId: req.params['id'] as string,
          name: b.name,
          pricePaisa: b.pricePaisa,
          schedule: b.schedule,
          available: true,
        }),
      );
    },
  );

  r.get('/pharmacies/:id/items', guard(['buyer', ...PHARMACY_STAFF]), async (req: Request, res: Response) => {
    res.json(await deps.service.listItems(req.params['id'] as string));
  });

  r.post(
    '/prescriptions',
    guard(['buyer', 'ops']),
    async (req: Request, res: Response) => {
      const u = deps.actor(req)!;
      const b = req.body as { issuedBy: string; expiresAt: string; coversItemIds: string[]; uploadRef?: string };
      if (!b.issuedBy || !b.expiresAt || !b.coversItemIds?.length) {
        res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'issuedBy, expiresAt, coversItemIds required' } });
        return;
      }
      res.status(201).json(
        await deps.service.submitPrescription({
          userId: u.sub,
          issuedBy: b.issuedBy,
          expiresAt: b.expiresAt,
          coversItemIds: b.coversItemIds,
          uploadRef: b.uploadRef,
        }),
      );
    },
  );

  r.get('/prescriptions', guard(PHARMACIST), async (_req: Request, res: Response) => {
    res.json(await deps.service.listAllPrescriptions());
  });

  r.post(
    '/prescriptions/:id/review',
    guard(PHARMACIST),
    async (req: Request, res: Response) => {
      const status = (req.body as { status?: string }).status as 'APPROVED' | 'REJECTED' | undefined;
      if (!status || !['APPROVED', 'REJECTED'].includes(status)) {
        res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'status required' } });
        return;
      }
      const rx = await deps.service.reviewPrescription(req.params['id'] as string, status);
      if (!rx) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'prescription not found or reviewed' } });
        return;
      }
      res.json(rx);
    },
  );

  r.get('/prescriptions/mine', guard(['buyer']), async (req: Request, res: Response) => {
    const u = deps.actor(req)!;
    res.json(await deps.service.listPrescriptions(u.sub));
  });

  r.post(
    '/orders',
    guard(['buyer', 'ops']),
    async (req: Request, res: Response) => {
      const u = deps.actor(req)!;
      const b = req.body as { pharmacyId: string; items: Array<{ itemId: string; quantity: number }> };
      try {
        res.status(201).json(await deps.service.createOrder({ pharmacyId: b.pharmacyId, userId: u.sub, items: b.items }));
      } catch (e) {
        const err = e as Error & { code?: string };
        res.status(err.code === 'RX_GATE_BLOCKED' ? 422 : 409).json({ error: { code: err.code ?? 'CONFLICT', message: err.message } });
      }
    },
  );

  r.post(
    '/orders/:id/transition',
    guard(PHARMACY_STAFF),
    async (req: Request, res: Response) => {
      const to = (req.body as { to?: string }).to as 'DISPENSING' | 'READY' | 'PICKED_UP' | 'REJECTED' | undefined;
      if (!to || !['DISPENSING', 'READY', 'PICKED_UP', 'REJECTED'].includes(to)) {
        res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'to required' } });
        return;
      }
      try {
        const order = await deps.service.transitionOrder(req.params['id'] as string, to);
        if (!order) {
          res.status(404).json({ error: { code: 'NOT_FOUND', message: 'order not found' } });
          return;
        }
        res.json(order);
      } catch (e) {
        res.status(409).json({ error: { code: 'CONFLICT', message: String(e) } });
      }
    },
  );

  return r;
}
