export { inventoryRoutes, createInventoryRoutes, canManageStore } from './routes.js';
export type { InventoryIdempotencyKv, InventoryRouteDeps } from './routes.js';
export type { ReconciliationReport, ReconciliationDiscrepancy } from './service.js';
export { reconcileStore } from './service.js';
export type { InventoryLevel, StockSlot } from './types.js';
export { getLevelParamsSchema, storeIdParamsSchema, restockBodySchema } from './validators.js';
export { sumAvailable, sumReserved, sumConsumed, toInventoryLevel } from './aggregate.js';
export type { StockGroupRow } from './aggregate.js';
export {
  getLevel,
  getBuyerStock,
  listStoreLevels,
  storeInventorySummary,
  reserve,
  reserveLines,
  reserveCheckoutLines,
  hasCheckoutReservation,
  reserveOrderLines,
  swapOrderStockInTransaction,
  release,
  releaseLines,
  restock,
  restockLines,
  consume,
  consumeLines,
  ensureBuyerHold,
  prepareBuyerHoldRelease,
  softReserveLines,
  promoteLines,
  releaseSoftLines,
  expireSoftReservations,
  SOFT_HOLD_MS,
} from './service.js';

