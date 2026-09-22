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
} from './delivery-phase.js';
export type { DeliveryPhase, PrimaryAction, PrimaryActionId, DeliveryPosition } from './delivery-phase.js';
export {
  offerState,
  isOfferActionable,
  offerSecondsRemaining,
  offerCountdownLabel,
  offerUrgency,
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
export { errorCopy, isRetryable } from './error-copy.js';
export type { ErrorCopy } from './error-copy.js';
export { routeNotification } from './notification-route.js';
export type { NotificationRoute, NotificationScreen, NotificationLike } from './notification-route.js';
export { FAILED_DELIVERY_REASONS, failedReasonLabel } from './exception-reasons.js';
export type { FailedReason } from './exception-reasons.js';
