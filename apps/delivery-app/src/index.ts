import { createApiClient, type FaltuApiClient, type Order } from '@faltu/api-client';
import { APP_CONFIG, type AppConfig } from './config.js';
import type { ScreenId } from './screens.js';

/** B1.3 default ping cadence — 15s (server allows 1/5s per rider). */
export const PING_INTERVAL_MS = 15_000;

export type { AppConfig, ScreenId };
export { APP_CONFIG } from './config.js';
export { SCREENS } from './screens.js';
export { THUMB_ZONE, MIN_TAP_TARGET, insideThumbZone, thumbZoneCss } from './thumb-zone.js';
export { urgencyBorder, URGENCY_WARNING, URGENCY_ERROR } from './urgency.js';
export type { Urgency } from './urgency.js';
export { dndReply, DND_SPEED_KMH } from './dnd.js';
export { arrivingSoonLabel, ARRIVING_SOON_METERS } from './arriving.js';
export { formatOrderForRider, orderStatusText, orderTotalDisplay } from './order-details.js';
export type { OrderDetail } from './order-details.js';
export { formatShiftDuration, shiftStatsDisplay, isShiftActive } from './shift.js';
export type { ShiftStats } from './shift.js';
export { unreadCount, sortMessagesByTime, messagePreview } from './inbox.js';
export type { InboxMessage } from './inbox.js';
export { RIDER_FAQ, SUPPORT_EMAIL, faqSearch } from './help.js';
export type { FaqItem } from './help.js';
export { DEFAULT_SETTINGS, settingsDisplay } from './settings.js';
export type { RiderSettings } from './settings.js';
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

export interface CreateAppOptions {
  baseUrl?: string;
  getToken?: () => string | null | Promise<string | null>;
  fetchImpl?: typeof fetch;
}

export interface AppInstance {
  config: AppConfig;
  api: FaltuApiClient;
  bootstrap: () => Promise<{ health: string; screenCount: number }>;
  /** Store-scoped when JWT role=rider + storeId. */
  listOrders: () => ReturnType<FaltuApiClient['listOrders']>;
  transitionOrder: (id: string, status: string) => ReturnType<FaltuApiClient['transitionOrderStatus']>;
  pickUp: (orderId: string) => Promise<Order>;
  startTransit: (orderId: string) => Promise<Order>;
  markDelivered: (orderId: string) => Promise<Order>;
  markFailedDelivery: (orderId: string) => Promise<Order>;
  /**
   * B1.3 location ping loop: POST /dispatch/location every intervalMs
   * (default 15s; server allows 1/5s per rider) while the returned stop
   * fn is not called. Errors are logged and swallowed — ping is best-effort.
   */
  startLocationPing: (
    getLocation: () => Promise<{ lat: number; lng: number }>,
    intervalMs?: number,
  ) => () => void;
}

/**
 * Delivery App — rider shell (Phase 1).
 * UI runtime not bundled; Stage 1 API wiring for delivery transitions.
 */
export function createApp(options: CreateAppOptions = {}): AppInstance {
  const api = createApiClient({
    baseUrl: options.baseUrl ?? APP_CONFIG.defaultApiBaseUrl,
    getToken: options.getToken,
    fetchImpl: options.fetchImpl,
  });

  return {
    config: APP_CONFIG,
    api,
    async bootstrap() {
      const health = await api.health();
      return {
        health: String(health.status ?? 'unknown'),
        screenCount: APP_CONFIG.screens.length,
      };
    },
    listOrders: () => api.listOrders(),
    transitionOrder: (id, status) => api.transitionOrderStatus(id, status),
    pickUp: (orderId) => api.transitionOrderStatus(orderId, 'PICKED_UP'),
    startTransit: (orderId) => api.transitionOrderStatus(orderId, 'IN_TRANSIT'),
    markDelivered: (orderId) => api.transitionOrderStatus(orderId, 'DELIVERED'),
    markFailedDelivery: (orderId) => api.transitionOrderStatus(orderId, 'FAILED_DELIVERY'),
    startLocationPing: (getLocation, intervalMs = PING_INTERVAL_MS) => {
      let stopped = false;
      const tick = async () => {
        if (stopped) return;
        try {
          const { lat, lng } = await getLocation();
          await api.updateDispatchLocation(lat, lng);
        } catch {
          // best-effort; next tick retries
        }
      };
      void tick();
      const timer = setInterval(tick, intervalMs);
      return () => {
        stopped = true;
        clearInterval(timer);
      };
    },
  };
}
