/**
 * ETERNAL_SPLIT supply (Hyperpure-shaped): replenishment requests raised by
 * partners, and inbound receipts that are the only writer of retail stock.
 * The stock write is injected by the monolith so this module never imports a
 * sibling domain module (ADR-013).
 */
export { createReplenishment, listReplenishments, receiveReplenishment, replenishmentStatusAfter, REPLENISHMENT_STATUSES, } from './service.js';
export { createSupplierRoutes } from './routes.js';
//# sourceMappingURL=index.js.map