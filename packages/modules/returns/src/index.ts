export { createReturnRoutes, returnsRoutes } from './routes.js';
export { countStuckReturns, RETURN_STUCK_AFTER_MS } from './metrics.js';
export {
  createReturnRequest,
  getReturnRequest,
  listReturnRequests,
  cancelReturnRequest,
  inspectReturn,
  resolveReturn,
} from './service.js';
export type { ReturnsServiceDeps } from './service.js';
export type {
  ReturnReasonCode,
  ReturnRequest,
  ReturnResolutionType,
  ReturnStatus,
} from './types.js';
export {
  RETURN_REASON_CODES,
  RETURN_RESOLUTION_TYPES,
  RETURN_STATUSES,
} from './types.js';
export {
  createReturnSchema,
  inspectReturnSchema,
  resolveReturnSchema,
} from './validators.js';
