import type { DeliveryStepId } from './delivery-timeline.js';
import type { PrimaryActionId } from './delivery-phase.js';
import type { OperationalState } from './availability-machine.js';
import type { LocationState } from './location-state.js';
import type { SyncStatus } from './sync-state.js';
import type { OfferState } from './offer-state.js';

export type RiderTranslate = (key: string, vars?: Record<string, string | number>) => string;

const LOCATION_KEYS: Record<LocationState, string> = {
  LIVE: 'location.live',
  UPDATING: 'location.updating',
  STALE: 'location.stale',
  UNAVAILABLE: 'location.unavailable',
  GPS_DISABLED: 'location.gpsDisabled',
  PERMISSION_DENIED: 'location.permissionDenied',
};

export function localizedLocationLabel(state: LocationState, t: RiderTranslate): string {
  return t(LOCATION_KEYS[state]);
}

export function localizedSyncLabel(status: SyncStatus, t: RiderTranslate): string {
  switch (status.state) {
    case 'SYNCING': return t('sync.syncing');
    case 'CONFIRMED': return t('sync.confirmed');
    case 'FAILED': return t('sync.failed');
    case 'LOCAL':
    default: return t('sync.local');
  }
}

const OPERATIONAL_KEYS: Record<OperationalState, string> = {
  OFFLINE: 'ops.offline',
  CHECKING: 'ops.checking',
  PERMISSION_REQUIRED: 'ops.permissionRequired',
  GPS_DISABLED: 'ops.gpsDisabled',
  ACQUIRING: 'ops.acquiring',
  READY: 'ops.ready',
  GOING_ONLINE: 'ops.goingOnline',
  ONLINE: 'ops.online',
  RECONNECTING: 'ops.reconnecting',
  GOING_OFFLINE: 'ops.goingOffline',
  FAILED: 'ops.failed',
};

export function localizedOperationalLabel(state: OperationalState, t: RiderTranslate): string {
  return t(OPERATIONAL_KEYS[state]);
}

const ORDER_STATUS_KEYS: Record<string, string> = {
  ASSIGNED: 'orderStatus.assigned',
  PICKED_UP: 'orderStatus.pickedUp',
  IN_TRANSIT: 'orderStatus.inTransit',
  DELIVERED: 'orderStatus.delivered',
  FAILED_DELIVERY: 'orderStatus.failed',
  RETURNED: 'orderStatus.returned',
};

export function localizedOrderStatusText(status: string, t: RiderTranslate): string {
  return t(ORDER_STATUS_KEYS[status] ?? 'orderStatus.unknown');
}

const OFFER_STATE_KEYS: Record<OfferState, string> = {
  NEW: 'offerState.new',
  ACCEPTING: 'offerState.accepting',
  ACCEPTED: 'offerState.accepted',
  REJECTED: 'offerState.rejected',
  EXPIRED: 'offerState.expired',
  REASSIGNED: 'offerState.reassigned',
  CANCELLED: 'offerState.cancelled',
};

export function localizedOfferState(state: OfferState, t: RiderTranslate): string {
  return t(OFFER_STATE_KEYS[state]);
}

export function localizedCodStatus(status: string, t: RiderTranslate): string {
  const keys: Record<string, string> = {
    PAID: 'cod.statusPaid',
    PARTIAL: 'cod.statusPartial',
    FAILED: 'cod.statusFailed',
    NONE: 'cod.statusNone',
  };
  return t(keys[status] ?? 'cod.statusPending');
}

export function localizedOfferCountdown(seconds: number, t: RiderTranslate): string {
  return seconds > 0 ? t('offers.secondsLeft', { seconds }) : t('offers.expired');
}

const FAILED_REASON_KEYS: Record<string, string> = {
  CUSTOMER_UNAVAILABLE: 'failedReason.customerUnavailable',
  WRONG_ADDRESS: 'failedReason.wrongAddress',
  CUSTOMER_REFUSED: 'failedReason.customerRefused',
  PAYMENT_ISSUE: 'failedReason.paymentIssue',
  OPERATIONAL_ISSUE: 'failedReason.operationalIssue',
};

export function localizedFailedReason(code: string, t: RiderTranslate): string {
  return t(FAILED_REASON_KEYS[code] ?? 'failedReason.other');
}

const ACTION_KEYS: Record<PrimaryActionId, string> = {
  NAVIGATE_TO_PICKUP: 'action.navigateToPickup',
  ARRIVED_AT_PICKUP: 'action.arrivedAtPickup',
  CONFIRM_PICKUP: 'action.confirmPickup',
  START_DELIVERY: 'action.startDelivery',
  ARRIVED_AT_CUSTOMER: 'action.arrivedAtCustomer',
  COMPLETE_DELIVERY: 'action.completeDelivery',
  RE_ATTEMPT: 'action.reAttempt',
  RETURN_TO_STORE: 'action.returnToStore',
  NONE: 'action.none',
};

export function localizedActionLabel(id: PrimaryActionId, t: RiderTranslate): string {
  return t(ACTION_KEYS[id]);
}

const TIMELINE_KEYS: Record<DeliveryStepId, string> = {
  ASSIGNED: 'timeline.assigned',
  GOING_TO_PICKUP: 'timeline.goingToPickup',
  ARRIVED_PICKUP: 'timeline.arrivedPickup',
  PICKED_UP: 'timeline.pickedUp',
  IN_TRANSIT: 'timeline.inTransit',
  ARRIVED_CUSTOMER: 'timeline.arrivedCustomer',
  DELIVERED: 'timeline.delivered',
};

export function localizedTimelineLabel(id: DeliveryStepId, t: RiderTranslate): string {
  return t(TIMELINE_KEYS[id]);
}
