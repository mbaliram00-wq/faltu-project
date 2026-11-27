export { createOrderRoutes, listFilter } from './routes.js';
export { dietaryRerank, llmRankReorder } from './acceptance.js';
export type { Order, CreateOrderInput } from './types.js';
export type {
  CreateOrderDeps,
  OrderServiceDeps,
  ReserveLines,
  StockLines,
  CreatedOrder,
  OrderPricingQuote,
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
  canListStoreOrdersSecure,
  canRequestTransition,
  listsStoreOrders,
  listsAllOrders,
  pickFloorBlocked,
  kitchenFloorBlocked,
  reattemptBlocked,
  MAX_FAILED_DELIVERIES,
} from './access.js';
export {
  createOrder,
  quoteOrderPricing,
  requestReturn,
  completeReturn,
  rejectOrder,
  cancelReturnRequest,
  cancelOrder,
  merchantRejectOrder,
  requestMerchantCancel,
  decideMerchantCancel,
  expireUnacceptedOrders,
  MAC_PENDING_STATUSES,
  ACCEPT_TIMEOUT_MS,
  getOrder,
  listOrders,
  listOrdersByStore,
  listOrdersByStores,
  listOrdersByStoresPage,
  listPartnerStoreIds,
  resolveOutletScope,
  listOrderEvents,
  transitionOrder,
  substituteOrderItem,
  reconcileCommittedStockEffects,
  advanceToPaymentConfirmed,
  advanceToRefunded,
  advanceToSettled,
} from './service.js';
export {
  readStoreRating,
  readRating,
  saveRating,
  RATEABLE_STATUSES,
} from './rating.js';
export { buildStoreReport, buildTodayOpsSummary, startOfLocalDay } from './report.js';
export type { StoreReport, StoreReportBucket, TodayOpsSummary, TodayStatusAggregate } from './report.js';
export { buyerOrderCounts, topProducts } from './repository.js';
export { countGrocerySubstitutionWindow, SUBSTITUTION_WINDOW_MS } from './metrics.js';
export type { SubstitutionWindowCounts } from './metrics.js';
export {
  requestDeliveryOtp,
  submitDeliveryProof,
  getDeliveryProof,
  hashOtp,
  generateOtp,
  DELIVERY_OTP_LENGTH,
  MAX_PROOF_ATTEMPTS,
} from './proof.js';
export type { ProofDeps, ProofType, DeliveryOtpNotice, RequestOtpResult, SubmitProofInput, SubmitProofResult } from './proof.js';
export { codView, getCod, collectCod, failCod } from './cod.js';
export type { CodView, CodStatus } from './cod.js';
export {
  claimCheckoutOrder,
  commitCheckoutOrder,
  releaseCheckoutOrder,
  recoverCheckoutOrder,
  lookupCommittedCheckoutOrder,
} from './checkout-idem.js';
export type { CheckoutClaimResult } from './checkout-idem.js';

export { decodeProofImage, MAX_PROOF_IMAGE_BYTES } from './proof-evidence.js';
export type { DecodedProofImage } from './proof-evidence.js';