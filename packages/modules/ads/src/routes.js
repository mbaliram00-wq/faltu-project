/**
 * Retail media HTTP surface (ETERNAL_SPLIT, Zomato ads shape).
 *
 * The counters `rankCampaigns` reads are written by the Flink SQL jobs in
 * infra/flink/, so this module only exposes campaign CRUD + event ingest.
 * Redis is injected — this package never opens its own connection.
 */
import { Router } from 'express';
import { requireAuth } from '@faltu/utils/auth';
import { asyncHandler, badRequest } from '@faltu/utils/error';
import { randomUUID } from 'node:crypto';
import { createCampaign, listCampaigns, setCampaignStatus, rankCampaigns, relevanceOf, AD_STATUSES, } from './service.js';
const ADS_ROLES = new Set(['partner', 'admin']);
export function createAdsRoutes(deps = {}) {
    const adsRoutes = Router();
    adsRoutes.get('/campaigns', requireAuth, asyncHandler(async (req, res) => {
        const storeId = req.query['storeId'];
        const status = req.query['status'];
        if (status !== undefined && !AD_STATUSES.includes(String(status).toUpperCase())) {
            throw badRequest(`status must be one of ${AD_STATUSES.join(', ')}`);
        }
        res.json({
            campaigns: await listCampaigns({
                storeId: storeId ? String(storeId) : undefined,
                status: status ? String(status).toUpperCase() : undefined,
            }),
        });
    }));
    adsRoutes.post('/campaigns', requireAuth, asyncHandler(async (req, res) => {
        const user = req.user;
        if (!ADS_ROLES.has(user.role))
            throw badRequest('Only a partner or admin may create campaigns');
        const body = (req.body ?? {});
        res.status(201).json({
            campaign: await createCampaign({
                storeId: String(body['storeId'] ?? ''),
                productId: String(body['productId'] ?? ''),
                bidPaisa: Number(body['bidPaisa']),
            }),
        });
    }));
    adsRoutes.patch('/campaigns/:id', requireAuth, asyncHandler(async (req, res) => {
        const body = (req.body ?? {});
        res.json({ campaign: await setCampaignStatus(String(req.params['id']), String(body['status'] ?? '')) });
    }));
    adsRoutes.post('/events', requireAuth, asyncHandler(async (req, res) => {
        const body = (req.body ?? {});
        const type = String(body['type'] ?? '');
        if (type !== 'impression' && type !== 'click') {
            throw badRequest('type must be impression or click');
        }
        const campaignId = String(body['campaignId'] ?? '');
        if (!campaignId)
            throw badRequest('campaignId is required');
        const eventId = randomUUID();
        if (deps.onAdEvent) {
            // Fire-and-forget: an analytics hiccup must not fail the buyer request.
            void deps.onAdEvent(`ads:${type}`, { campaignId, userId: body['userId'] ?? null, eventId })
                .catch(() => undefined);
        }
        res.status(202).json({ accepted: true, eventId });
    }));
    adsRoutes.get('/rank', requireAuth, asyncHandler(async (req, res) => {
        const storeId = String(req.query['storeId'] ?? '');
        if (!storeId)
            throw badRequest('storeId is required');
        let counts;
        if (deps.counters) {
            try {
                counts = await deps.counters(storeId);
            }
            catch {
                counts = undefined; // Redis down → rank by bid only, never 500
            }
        }
        const campaigns = await listCampaigns({ storeId, status: 'ACTIVE' });
        res.json({ ranked: rankCampaigns(campaigns, { storeId, counts }) });
    }));
    return adsRoutes;
}
//# sourceMappingURL=routes.js.map