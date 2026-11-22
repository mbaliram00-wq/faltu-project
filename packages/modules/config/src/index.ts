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
  STORE_GEO_INDEX_DIRTY_KEY,
  rebuildServiceabilityIndex,
  setStoreGeo,
  storeGeoOf,
  isOpenAt,
  defaultCitySlugs,
  defaultFlagKeys,
  REDIS_FLAGS_KEY,
  REDIS_PROMOS_KEY,
  FLAG_INVALIDATE_CHANNEL,
  resetFlagCache,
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
export {
  STORE_GEO_PRECISION,
  STORE_GEO_FALLBACK_PRECISION,
  geoIndexStoreCoverage,
  geoIndexStoreCoverages,
  geoRemoveStoreCoverage,
  findCoveredStoreIds,
  memStoreGeoKv,
} from './store-geo.js';
export type { StoreGeoKv, StoreCoverage } from './store-geo.js';

export { parseCityLaunchDraft, createCityLaunchDraft, getCityLaunchDraft } from './city-launch.js';
export type { CityLaunchDraftInput, CityLaunchDraftRow, CityLaunchDraftDb } from './city-launch.js';
