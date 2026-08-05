export { createConfigRoutes, configRoutes } from './routes.js';
export type { ConfigRouteDeps } from './routes.js';
export {
  listCities,
  getCity,
  listFlags,
  getFlag,
  isFlagEnabled,
  updateFlag,
  evaluateFlag,
  listPromos,
  getPromo,
  resolvePromo,
  updatePromo,
  checkServiceability,
  haversineKm,
  isOpenAt,
  localTimeHm,
  defaultCitySlugs,
  defaultFlagKeys,
  REDIS_FLAGS_KEY,
  REDIS_PROMOS_KEY,
} from './service.js';
export type { ConfigServiceDeps, CheckServiceabilityOpts, ResolvedPromo } from './service.js';
export type {
  CityConfig,
  CityConfigKv,
  FeatureFlag,
  FeatureFlagKv,
  FlagEvalContext,
  UpdateFlagInput,
  PromoCode,
  PromoKind,
  UpdatePromoInput,
  ServiceabilityHit,
  ServiceabilityResult,
} from './types.js';
export { DEFAULT_CITIES, DEFAULT_FLAGS, DEFAULT_PROMOS } from './defaults.js';
