/**
 * Retail media HTTP surface (ETERNAL_SPLIT, Zomato ads shape).
 *
 * The monolith best-effort increments Redis counters during event ingest;
 * no Flink projection, deduplication, or reconciliation consumer is deployed.
 * Redis is injected — this package never opens its own connection.
 *
 * Campaign management is private to the owning partner (or admin); buyer
 * ranking and event ingest are read/telemetry paths.
 */
import { Router } from 'express';
import { requireAuth } from '@faltu/utils/auth';
import type { AuthPayload } from '@faltu/utils/auth';
import { asyncHandler, badRequest, forbidden, notFound } from '@faltu/utils/error';
import { randomUUID } from 'node:crypto';
import {
  createCampaign,
  getCampaign,
  listCampaigns,
  setCampaignStatus,
  rankCampaigns,
  AD_STATUSES,
  type RankInput,
} from './service.js';

const ADS_ROLES = new Set(['partner', 'admin']);

export type AdCounterReader = (
  storeId: string,
) => Promise<Record<string, { impression: number; click: number }>>;

export interface AdsRouteDeps {
  /** Database-backed store authorization; missing dependency fails closed. */
  canManageStore?: (user: AuthPayload, storeId: string) => Promise<boolean>;
  /** Redis counter reader — absent Redis degrades rank to bid-only ordering. */
  counters?: AdCounterReader;
  /** Optional analytics sink; the monolith also best-effort increments Redis counters. */
  onAdEvent?: (event: string, data: Record<string, unknown>) => Promise<void>;
}

async function canManageCampaignStore(
  user: AuthPayload,
  storeId: string,
  deps: AdsRouteDeps,
): Promise<boolean> {
  if (user.role === 'admin') return true;
  if (user.role !== 'partner' || !deps.canManageStore || !storeId) return false;
  return deps.canManageStore(user, storeId);
}

export function createAdsRoutes(deps: AdsRouteDeps = {}): ReturnType<typeof Router> {
  const adsRoutes: ReturnType<typeof Router> = Router();

  adsRoutes.get(
    '/campaigns',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (!ADS_ROLES.has(user.role)) throw forbidden('Campaign management not allowed for this role');
      const storeId = req.query['storeId'] ? String(req.query['storeId']) : undefined;
      if (user.role !== 'admin') {
        if (!storeId || !(await canManageCampaignStore(user, storeId, deps))) {
          throw forbidden('Not allowed to view campaigns for this store');
        }
      }
      const status = req.query['status'];
      if (status !== undefined && !AD_STATUSES.includes(String(status).toUpperCase() as never)) {
        throw badRequest(`status must be one of ${AD_STATUSES.join(', ')}`);
      }
      res.json({
        campaigns: await listCampaigns({
          storeId,
          status: status ? String(status).toUpperCase() : undefined,
        }),
      });
    }),
  );

  adsRoutes.post(
    '/campaigns',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (!ADS_ROLES.has(user.role)) throw forbidden('Only a partner or admin may create campaigns');
      const body = (req.body ?? {}) as Record<string, unknown>;
      const storeId = String(body['storeId'] ?? '');
      const productId = String(body['productId'] ?? '');
      if (!storeId || !productId) throw badRequest('storeId and productId are required');
      if (!(await canManageCampaignStore(user, storeId, deps))) {
        throw forbidden('Not allowed to create campaigns for this store');
      }
      res.status(201).json({
        campaign: await createCampaign({
          storeId,
          productId,
          bidPaisa: Number(body['bidPaisa']),
        }),
      });
    }),
  );

  adsRoutes.patch(
    '/campaigns/:id',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (!ADS_ROLES.has(user.role)) throw forbidden('Campaign management not allowed for this role');
      const campaign = await getCampaign(String(req.params['id']));
      if (!campaign) throw notFound('Ad campaign');
      if (!(await canManageCampaignStore(user, campaign.storeId, deps))) {
        throw forbidden('Not allowed to update this campaign');
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      res.json({
        campaign: await setCampaignStatus(campaign.id, String(body['status'] ?? '')),
      });
    }),
  );

  adsRoutes.post(
    '/events',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      if (user.role !== 'buyer') throw forbidden('Only buyers may submit ad engagement events');
      const body = (req.body ?? {}) as Record<string, unknown>;
      const type = String(body['type'] ?? '');
      if (type !== 'impression' && type !== 'click') {
        throw badRequest('type must be impression or click');
      }
      const campaignId = String(body['campaignId'] ?? '');
      if (!campaignId) throw badRequest('campaignId is required');
      const campaign = await getCampaign(campaignId);
      if (!campaign || campaign.status !== 'ACTIVE') throw notFound('Active ad campaign');
      const eventId = randomUUID();
      if (deps.onAdEvent) {
        // Identity comes from the verified session, never from the request body.
        void deps.onAdEvent(`ads:${type}`, { campaignId, userId: user.sub, eventId })
          .catch(() => undefined);
      }
      res.status(202).json({ accepted: true, eventId });
    }),
  );

  adsRoutes.get(
    '/rank',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const storeId = String(req.query['storeId'] ?? '');
      if (user.role !== 'buyer' && user.role !== 'admin' && user.role !== 'partner') {
        throw forbidden('Ad ranking not allowed for this role');
      }
      if (user.role === 'partner' && !(await canManageCampaignStore(user, storeId, deps))) {
        throw forbidden('Not allowed to view ranked campaigns for this store');
      }
      if (!storeId) throw badRequest('storeId is required');
      let counts: RankInput['counts'];
      if (deps.counters) {
        try {
          counts = await deps.counters(storeId);
        } catch {
          counts = undefined; // Redis down → rank by bid only, never 500
        }
      }
      const campaigns = await listCampaigns({ storeId, status: 'ACTIVE' });
      res.json({ ranked: rankCampaigns(campaigns, { storeId, counts }) });
    }),
  );

  return adsRoutes;
}
