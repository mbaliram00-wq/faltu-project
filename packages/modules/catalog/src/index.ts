export { createCatalogRoutes, catalogRoutes } from './routes.js';
export type { CatalogRouteDeps } from './routes.js';
export {
  listStores,
  getStore,
  listStoreProducts,
  searchProducts,
  parseProductSort,
  attachAvailableStock,
  reindexProductsToTypesense,
  isUuid,
} from './service.js';
export type { ProductQuery, CatalogServiceDeps } from './service.js';
export { listRecommendations } from './recommendations.js';
export type {
  Store,
  StoreProduct,
  StoreRating,
  ProductSearchResult,
  CategoryFacet,
} from './types.js';
export { getTypesenseConfig, ensureProductsCollection, upsertProducts } from './typesense.js';
