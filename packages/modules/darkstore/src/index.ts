/**
 * Dark Store Location AI (docs/ai-integration-plan.md C.5): demand-heatmap
 * scoring that recommends dark-store sites. Deterministic weighted scoring
 * over caller-supplied seams (orders/GMV per zone, demographics/competition);
 * no ML models.
 */

export { scoreCell, recommendDarkStores, DARKSTORE_WEIGHTS } from './service.js';
export type {
  DarkStoreScoreInput,
  DarkStoreRecommendation,
  DarkStoreMeta,
  DarkStoreDeps,
} from './service.js';
export { createDarkStoreRoutes } from './routes.js';
export type { DarkStoreRouteDeps } from './routes.js';