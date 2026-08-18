export { orderRoutes, createOrderRoutes, listFilter } from './routes.js';
export type { OrderRouteDeps } from './routes.js';
export { cxIntent, cxReply } from './cx.js';
export type { CxIntent, CxReplyDeps, CxReplyResult } from './cx.js';
export { rankCandidates, memPairStatsKv, dietaryRerank, vegFit, llmRankReorder } from './acceptance.js';
export type { PairStatsKv, PairStats, SubstitutionCandidate } from './acceptance.js';
export type { Order, CreateOrderInput } from './types.js';
// re-export validators for tests
export {
  createOrderSchema,
  updateStatusSchema,
  addItemsSchema,
  requestReturnSchema,
  rateOrderSchema,
  cancelOrderSchema,
  updateDeliveryNoteSchema,
  addTipExtraSchema,
  substituteSchema,
  cxSchema,
} from './validators.js';
export type {
  CreateOrderDeps,
  OrderServiceDeps,
  ReserveLines,
  StockLines,
  CreatedOrder,
  AddItemsResult,
  SubstituteResult,
  RequestReturnResult,
  CompleteReturnResult,
  CancelOrderResult,
  OrderRefundMeta,
  ListOrdersFilter,
  OrderRating,
  RatingKv,
  RateOrderInput,
  StoreRatingSummary,
  UpdateDeliveryNoteResult,
} from './service.js';
export {
  canAccessOrder,
  canRequestTransition,
  listsStoreOrders,
  listsAllOrders,
} from './access.js';
export {
  createOrder,
  applyDeliveryFee,
  normalizeTipPaisa,
  MAX_TIP_PAISA,
  addItemsToPaidOrder,
  ADD_ITEMS_WINDOW_MS,
  requestReturn,
  completeReturn,
  rejectOrder,
  cancelOrder,
  settleOrder,
  getOrderTimeline,
  updateDeliveryNote,
  addOrderTipExtra,
  updateOrderTipExtra,
  deleteOrderTipExtra,
  rateOrder,
  getOrderRating,
  deleteOrderRating,
  updateOrderRating,
  getStoreRatingSummary,
  estimateEtaMinutes,
  orderPhase,
  RETURN_WINDOW_MS,
  getOrder,
  listOrders,
  listOrdersByStore,
  listOrderEvents,
  transitionOrder,
  substituteOrderItem,
  suggestSubstituteCandidates,
  advanceToPaymentConfirmed,
  advanceToRefunded,
  advanceToSettled,
} from './service.js';
export type { OrderTimeline, OrderTimelineActions } from './service.js';
export {
  isRateableStatus,
  clearMemoryRatings,
  readRating,
  saveRating,
  deleteRating,
  readStoreRating,
  applyStoreRating,
  reverseStoreRating,
} from './rating.js';
export {
  readDeliveryNote,
  readDeliveryNoteMeta,
  saveDeliveryNote,
  saveDeliveryNoteMeta,
  clearDeliveryNote,
  isNoteEditableStatus,
  readCancelReason,
  readCancelMeta,
  saveCancelReason,
  saveCancelMeta,
  readReturnMeta,
  saveReturnMeta,
  readTipExtra,
  saveTipExtra,
  clearMemoryNotes,
  MAX_DELIVERY_NOTE_LEN,
  MAX_CANCEL_REASON_LEN,
  MAX_RETURN_REASON_LEN,
  CANCEL_REASON_CODES,
  RETURN_REASON_CODES,
  DELIVERY_NOTE_CODES,
  NOTE_EDITABLE_STATUSES,
  normalizeDeliveryNote,
  normalizeDeliveryNoteMeta,
  normalizeCancelReason,
  normalizeCancelMeta,
  normalizeReturnMeta,
  formatCancelReason,
  formatReturnReason,
  formatDeliveryNote,
  cancelReasonLabel,
  returnReasonLabel,
  deliveryNoteLabel,
  isCancelReasonCode,
  isReturnReasonCode,
  isDeliveryNoteCode,
} from './note.js';
export type {
  CancelReasonCode,
  CancelReasonMeta,
  ReturnReasonCode,
  ReturnReasonMeta,
  DeliveryNoteCode,
  DeliveryNoteMeta,
} from './note.js';

export { returnFraudGuard, AUTO_APPROVE_PAISA, BLACKLIST_FRAUD_COUNT } from './return-fraud-guard.js';
export type { ReturnGuardAction, ReturnGuardInput, ReturnGuardOutput } from './return-fraud-guard.js';
export { createFraudTracker } from './fraud-tracker.js';
export type { FraudTracker, FraudTrackerKv } from './fraud-tracker.js';
