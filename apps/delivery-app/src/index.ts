/**
 * `@faltu/delivery-app` — headless rider domain helpers consumed by
 * delivery-mobile and rider-web. UI-agnostic: pure functions + view models.
 */

/** B1.3 default ping cadence — 15s (server allows 1/5s per rider). */
export const PING_INTERVAL_MS = 15_000;

export { THUMB_ZONE, MIN_TAP_TARGET, insideThumbZone, thumbZoneCss } from './thumb-zone.js';
export { urgencyBorder, URGENCY_WARNING, URGENCY_ERROR } from './urgency.js';
export type { Urgency } from './urgency.js';
export { formatOrderForRider, orderStatusText, orderTotalDisplay } from './order-details.js';
export type { OrderDetail } from './order-details.js';
export {
  deliveryPhase,
  nextAction,
  secondaryActions,
  canReportIssue,
  isActiveDelivery,
  isTerminalStatus,
  requiresServerConfirm,
} from './delivery-phase.js';
export type { DeliveryPhase, PrimaryAction, PrimaryActionId, DeliveryPosition } from './delivery-phase.js';
export {
  offerState,
  isOfferActionable,
  offerSecondsRemaining,
  offerCountdownLabel,
  offerUrgency,
  mergeOffers,
  OFFER_GONE_CODES,
} from './offer-state.js';
export type { OfferState, OfferPending } from './offer-state.js';
export {
  locationState,
  locationLabel,
  isLocationUsable,
  locationRecoveryAction,
  LOCATION_LIVE_MS,
  LOCATION_STALE_MS,
} from './location-state.js';
export type { LocationState, LocationSignals } from './location-state.js';
export { MIN_PING_GAP_MS, IDLE_PING_INTERVAL_MS, shouldPingLocation, pingIntervalMs } from './location-cadence.js';
export type { PingDecisionInput } from './location-cadence.js';
export {
  operationalReduce,
  operationalLabel,
  operationalRecovery,
  isOperationalBlocked,
  isBusy,
  isDispatchOnline,
  OPERATIONAL_INITIAL,
  READY_FIX_MAX_AGE_MS,
  AVAILABILITY_REASSERT_MS,
} from './availability-machine.js';
export type { OperationalState, OperationalEvent, OperationalSnapshot } from './availability-machine.js';
export {
  classifyEarnings,
  countCompletedInWindow,
  reconciliationErrors,
  toSettlementSummary,
} from './earnings-trust.js';
export type { SettlementSummary, HistoryRow, EarningsTrust, PayoutSummaryLike } from './earnings-trust.js';
export {
  IDLE_SYNC,
  beginSync,
  confirmSync,
  failSync,
  isPending,
  syncLabel,
  setAvailability,
  confirmAvailability,
  rejectAvailability,
} from './sync-state.js';
export type { SyncState, SyncStatus, AvailabilityState } from './sync-state.js';
export { timelineSteps, activeStepIndex, DELIVERY_STEP_IDS } from './delivery-timeline.js';
export type { DeliveryStepId, StepState, TimelineStep } from './delivery-timeline.js';
export { formatPaisa, earningsRows, hasEarnings } from './earnings.js';
export type { PayoutSummary, EarningRow } from './earnings.js';
export { errorCopy, localizedErrorCopy, isRetryable } from './error-copy.js';
export { normalizePickupHandoverCode } from './pickup-handover.js';
export type { ErrorCopy, ErrorCopyLocale } from './error-copy.js';
>>>>>>> a11f3142 (feat(rider): export localized error copy helper)
export { routeNotification } from './notification-route.js';
export type { NotificationRoute, NotificationScreen, NotificationLike } from './notification-route.js';
export { chromeCollapsed, CHROME_COLLAPSE_AT, CHROME_EXPAND_DELTA } from './chrome.js';
export { FAILED_DELIVERY_REASONS, failedReasonLabel } from './exception-reasons.js';
export type { FailedReason } from './exception-reasons.js';
export { COD_MIN_PAISA, parseRupeesToPaisa, codCollectError, codRetryOutcome, newCodIdempotencyKey } from './cod-collect.js';
export type { CodRetryOutcome } from './cod-collect.js';
export { ARRIVAL_RADIUS_M, haversineMeters, isWithinArrivalRadius } from './geofence.js';
export type { LatLng } from './geofence.js';
export { createOfflineQueue } from './offline-queue.js';
export type { OfflineQueue, QueuedAction } from './offline-queue.js';
export { EMERGENCY_NUMBER, mapsUrl, shareTripText, sosUrl } from './navigation-links.js';
export type { MapTarget, ShareTripInput } from './navigation-links.js';
export { LOCALES, detectLocale, isLocale, t } from './i18n.js';
export type { Locale } from './i18n.js';
export {
  maskPhone,
  riderDisplayName,
  shortId,
  riderInitials,
  availabilitySummary,
} from './profile-utils.js';
export type { AvailabilitySummary } from './profile-utils.js';

export {
  isValidOffsetInstant,
  validateShiftWindow,
  compareShiftWindows,
  applyAttendanceAction,
} from './shift-attendance.js';
export type {
  ShiftWindow,
  ShiftWindowError,
  ShiftWindowValidation,
  ShiftOverlapResult,
  AttendanceState,
  AttendanceAction,
  AttendanceTransitionError,
  AttendanceTransitionResult,
} from './shift-attendance.js';
