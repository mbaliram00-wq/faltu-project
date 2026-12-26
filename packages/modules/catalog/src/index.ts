export { createCatalogRoutes, catalogRoutes } from './routes.js';
export type { CatalogRouteDeps } from './routes.js';
export { getHomeFeed } from './feed.js';
export type { FeedStore, HomeSection, FeedBanner, HomeFeed } from './feed.js';
export {
  listStores,
  getStore,
  listStoreProducts,
  searchProducts,
  searchGlobal,
  getProductById,
  parseProductSort,
  attachAvailableStock,
  reindexProductsToTypesense,
  isUuid,
  assertRestaurantProductsSellable,
} from './service.js';
export type {
  ProductQuery,
  CatalogServiceDeps,
  StoreCore,
  GlobalSearchOpts,
  GlobalSearchResult,
} from './service.js';
export { listRecommendations } from './recommendations.js';
export type {
  Store,
  StoreFulfillment,
  StoreProduct,
  StoreRating,
  ProductSearchResult,
  CategoryFacet,
} from './types.js';
export { getTypesenseConfig, ensureProductsCollection, upsertProducts } from './typesense.js';
