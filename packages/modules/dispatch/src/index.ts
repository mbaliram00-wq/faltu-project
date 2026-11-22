export { createDispatchRoutes, dispatchRoutes } from './routes.js';
export type { DispatchRouteDeps } from './routes.js';
export {
  listQueue,
  getAssignment,
  riderAssignedToBuyer,
  listMyAssignments,
  listMyHistory,
  listRiderLoads,
  listPoolLocations,
  updateRiderLocation,
  getRiderLocation,
  assignOrder,
  autoAssignPacked,
  createOffers,
  acceptOffer,
  declineOffer,
  listMyOffers,
  expireStaleOffers,
  reofferStuckOrders,
  reconcileStalledAssignments,
  sweepOfflineDeliveries,
  OFFLINE_RIDER_GRACE_MS,
  listEscalations,
  recordEscalation,
  ESCALATIONS_KEY,
  currentSurgeStatus,
  zoneSurgeStatus,
  suggestRepositioning,
  enqueueBatchAssignment,
  flushBatchAssignments,
  batchCollectorStatus,
  setBatchPeakOverride,
  PEAK_BATCH_SURGE,
  OFFER_TTL_MS,
  pickLeastLoaded,
  DEFAULT_STORE_ANCHOR,
} from './service.js';
export type { SurgeStatus, SurgeCacheKv, DispatchSignal } from './service.js';
export type { AssignmentReconcileResult } from './service.js';
export type { RiderHistoryItem } from './service.js';
export type { RepositionSuggestion } from './service.js';
export { precomputeZoneSurgeCache } from './service.js';
export { computeSurgeMultiplier, peakHourMultiplier, SURGE_CAP, DEFAULT_PEAK_BANDS } from './surge.js';
export type { SurgeInput, PeakBand } from './surge.js';
export { createHttpWeatherProvider } from './weather.js';
export type { WeatherProvider, WeatherReading } from './weather.js';
export type {
  DispatchServiceDeps,
  TransitionOrder,
  RiderLoad,
  LatLng,
  LocationKv,
  RiderLocation,
} from './service.js';
export { pickBestRider, scoreRider, MAX_RIDER_SPEED_KMH, assertPingAllowed, LOCATION_PING_MIN_INTERVAL_SEC, LOCATION_BATCH_MIN_INTERVAL_SEC } from './location.js';
export type { LocationExtra } from './location.js';
export {
  setRiderAvailability,
  getRiderAvailability,
  isRiderAvailable,
  filterAvailableRiders,
  memAvailabilityKv,
  AVAILABILITY_TTL_SEC,
} from './availability.js';
export type { RiderAvailability, AvailabilityKv, AvailablePool } from './availability.js';
export {
  scoreCandidates,
  rankCandidates,
  kmToEtaMin,
  CITY_SPEED_KMH,
  MIN_DISPATCH_SCORE,
  GOOD_MATCH_SCORE,
} from './matching.js';
export type { RiderFactorInput, RiderScore, RiderScoreFactors } from './matching.js';
export {
  geoIndexUpsert,
  findNearbyRiders,
  memGeoBucketKv,
  GEO_CELL_PRECISION,
} from './geo-index.js';
export type { GeoBucketKv } from './geo-index.js';
export {
  h3IndexUpsert,
  findNearestRidersH3,
  findNearestRidersH3WithFallback,
  H3_DISPATCH_RESOLUTION,
  H3_MAX_K_RING,
} from './h3-index.js';
export { hungarian, solveBatchAssignment, MAX_BATCH_RIDERS } from './batch.js';
export { createBatchCollector } from './collector.js';
export type { BatchCollector, BatchCollectorDeps, BatchJob, BatchStatus } from './collector.js';
export type { DispatchAssignment, DispatchOffer, QueueOrder } from './types.js';
export {
  assignBodySchema,
  autoAssignBodySchema,
  locationBodySchema,
  createOffersBodySchema,
  acceptOfferBodySchema,
  availabilityBodySchema,
} from './validators.js';

export {
  createExotelLeadAssistAllocator,
  deallocateExotelLeadAssistAllocation,
  normalizeIndiaE164,
  isValidMaskedIndiaNumber,
  isMaskedContactOrderStatus,
} from './masked-contact.js';
export type {
  ExotelLeadAssistOptions,
  ExotelLeadAssistAllocationInput,
  ExotelLeadAssistAllocation,
} from './masked-contact.js';
