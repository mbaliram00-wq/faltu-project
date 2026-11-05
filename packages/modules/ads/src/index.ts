/**
 * ETERNAL_SPLIT retail media (Zomato ads shape, deliberately small).
 * Campaign CRUD + ingest + rank. The monolith best-effort increments Redis
 * counters; no Flink projection/dedupe job is deployed. Money is integer paisa (ADR-005).
 */
export {
  createCampaign,
  getCampaign,
  listCampaigns,
  setCampaignStatus,
  rankCampaigns,
  relevanceOf,
  RELEVANCE_CAP,
  AD_STATUSES,
} from './service.js';
export type {
  AdCampaignView,
  AdStatus,
  CreateCampaignInput,
  RankInput,
  RankedCampaign,
} from './service.js';
export { createAdsRoutes } from './routes.js';
export type { AdsRouteDeps, AdCounterReader } from './routes.js';
