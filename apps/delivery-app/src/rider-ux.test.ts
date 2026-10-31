import { describe, expect, it } from 'vitest';
import { formatOrderForRider, orderStatusText, orderTotalDisplay } from './order-details.js';
import {
  localizedLocationLabel,
  localizedSyncLabel,
  localizedOperationalLabel,
  localizedOrderStatusText,
  localizedOfferState,
  localizedCodStatus,
  localizedOfferCountdown,
  localizedFailedReason,
  localizedActionLabel,
  localizedTimelineLabel,
} from './rider-labels.js';
import {
  deliveryPhase,
  nextAction,
  requiresServerConfirm,
  secondaryActions,
  canReportIssue,
  isActiveDelivery,
  isTerminalStatus,
} from './delivery-phase.js';
import {
  offerState,
  isOfferActionable,
  offerSecondsRemaining,
  offerCountdownLabel,
  offerUrgency,
} from './offer-state.js';
import {
  locationState,
  locationLabel,
  isLocationUsable,
  locationRecoveryAction,
  LOCATION_LIVE_MS,
  LOCATION_STALE_MS,
} from './location-state.js';
import {
  IDLE_SYNC,
  beginSync,
  confirmSync,
  failSync,
  isPending,
  syncLabel,
  setAvailability,
  confirmAvailability,
  rejectAvailability,
  type AvailabilityState,
} from './sync-state.js';
import { timelineSteps, activeStepIndex } from './delivery-timeline.js';
import { formatPaisa, earningsRows, hasEarnings, type PayoutSummary } from './earnings.js';
import { errorCopy, isRetryable } from './error-copy.js';
import { routeNotification } from './notification-route.js';
import { FAILED_DELIVERY_REASONS, failedReasonLabel } from './exception-reasons.js';

describe('delivery-phase', () => {
  it('maps backend status + arrival flags to a phase', () => {
    expect(deliveryPhase({ status: 'ASSIGNED' })).toBe('TO_PICKUP');
    expect(deliveryPhase({ status: 'ASSIGNED', atPickup: true })).toBe('AT_PICKUP');
    expect(deliveryPhase({ status: 'PICKED_UP' })).toBe('TO_CUSTOMER');
    expect(deliveryPhase({ status: 'IN_TRANSIT' })).toBe('TO_CUSTOMER');
    expect(deliveryPhase({ status: 'IN_TRANSIT', atCustomer: true })).toBe('AT_DELIVERY');
    expect(deliveryPhase({ status: 'RE_ATTEMPT' })).toBe('TO_CUSTOMER');
    expect(deliveryPhase({ status: 'DELIVERED' })).toBe('COMPLETE');
    expect(deliveryPhase({ status: 'FAILED_DELIVERY' })).toBe('EXCEPTION');
    expect(deliveryPhase({ status: 'WEIRD' })).toBe('ASSIGNMENT');
  });

  it('returns one primary action per status', () => {
    expect(nextAction({ status: 'ASSIGNED' }).id).toBe('NAVIGATE_TO_PICKUP');
    expect(nextAction({ status: 'ASSIGNED', atPickup: true })).toMatchObject({
      id: 'CONFIRM_PICKUP',
      to: 'PICKED_UP',
    });
    expect(nextAction({ status: 'PICKED_UP' }).to).toBe('IN_TRANSIT');
    expect(nextAction({ status: 'IN_TRANSIT' }).id).toBe('ARRIVED_AT_CUSTOMER');
    expect(nextAction({ status: 'IN_TRANSIT', atCustomer: true }).to).toBe('DELIVERED');
    expect(nextAction({ status: 'FAILED_DELIVERY' }).to).toBe('RE_ATTEMPT');
    expect(nextAction({ status: 'DELIVERED' }).id).toBe('NONE');
  });

  it('offers arrival / return as secondary only when relevant', () => {
    expect(secondaryActions({ status: 'ASSIGNED' }).map((a) => a.id)).toEqual(['ARRIVED_AT_PICKUP']);
    expect(secondaryActions({ status: 'ASSIGNED', atPickup: true })).toEqual([]);
    expect(secondaryActions({ status: 'IN_TRANSIT' }).map((a) => a.id)).toEqual(['ARRIVED_AT_CUSTOMER']);
    expect(secondaryActions({ status: 'FAILED_DELIVERY' }).map((a) => a.id)).toEqual(['RETURN_TO_STORE']);
  });

  it('never queues or optimistically shows an outcome transition', () => {
    // Outcome transitions claim money and delivery outcome — server must confirm.
    expect(requiresServerConfirm('PICKED_UP')).toBe(true);
    for (const to of ['DELIVERED', 'RETURNED', 'CANCELLED', 'REFUNDED', 'SETTLED', 'FAILED_DELIVERY']) {
      expect(requiresServerConfirm(to)).toBe(true);
    }
    // Intermediate steps are re-tappable, so queuing them offline is safe.
    for (const to of ['PICKED_UP', 'IN_TRANSIT', 'RE_ATTEMPT']) {
      expect(requiresServerConfirm(to)).toBe(false);
    }
  });

  it('classifies terminal / active / reportable statuses', () => {
    expect(isTerminalStatus('DELIVERED')).toBe(true);
    expect(isTerminalStatus('SETTLED')).toBe(true);
    expect(isTerminalStatus('ASSIGNED')).toBe(false);
    expect(isActiveDelivery('IN_TRANSIT')).toBe(true);
    expect(isActiveDelivery('FAILED_DELIVERY')).toBe(false);
    expect(canReportIssue('IN_TRANSIT')).toBe(true);
    expect(canReportIssue('DELIVERED')).toBe(false);
  });
});

describe('offer-state', () => {
  it('maps server status and local pending', () => {
    expect(offerState('OFFERED')).toBe('NEW');
    expect(offerState('ACCEPTED')).toBe('ACCEPTED');
    expect(offerState('DECLINED')).toBe('REJECTED');
    expect(offerState('EXPIRED')).toBe('EXPIRED');
    expect(offerState('WITHDRAWN')).toBe('REASSIGNED');
    expect(offerState('OFFERED', 'ACCEPTING')).toBe('ACCEPTING');
    expect(offerState('OFFERED', 'REJECTING')).toBe('REJECTED');
    expect(offerState('UNKNOWN')).toBe('CANCELLED');
  });

  it('only a fresh offer is actionable', () => {
    expect(isOfferActionable('NEW')).toBe(true);
    expect(isOfferActionable('ACCEPTING')).toBe(false);
    expect(isOfferActionable('ACCEPTED')).toBe(false);
  });

  it('computes countdown from expiry', () => {
    const now = 1_000_000;
    expect(offerSecondsRemaining(new Date(now + 12_400).toISOString(), now)).toBe(12);
    expect(offerSecondsRemaining(new Date(now - 1).toISOString(), now)).toBe(0);
    expect(offerSecondsRemaining('not-a-date', now)).toBe(0);
    expect(offerCountdownLabel(5)).toBe('5s left');
    expect(offerCountdownLabel(0)).toBe('expired');
  });

  it('maps seconds to urgency bands', () => {
    expect(offerUrgency(600)).toBe('amber');
    expect(offerUrgency(60)).toBe('red');
    expect(offerUrgency(240)).toBe('none');
  });
});

describe('location-state', () => {
  it('permission and GPS come first', () => {
    expect(locationState({ lastPingAt: null, now: 0, permission: 'denied' })).toBe('PERMISSION_DENIED');
    expect(locationState({ lastPingAt: null, now: 0, gpsEnabled: false })).toBe('GPS_DISABLED');
    expect(locationState({ lastPingAt: 1, now: 2, pinging: true })).toBe('UPDATING');
    expect(locationState({ lastPingAt: null, now: 0 })).toBe('UNAVAILABLE');
  });

  it('classifies freshness by age', () => {
    const now = 1_000_000;
    expect(locationState({ lastPingAt: now - 1, now })).toBe('LIVE');
    expect(locationState({ lastPingAt: now - LOCATION_LIVE_MS, now })).toBe('LIVE');
    expect(locationState({ lastPingAt: now - LOCATION_LIVE_MS - 1, now })).toBe('STALE');
    expect(locationState({ lastPingAt: now - LOCATION_STALE_MS, now })).toBe('STALE');
    expect(locationState({ lastPingAt: now - LOCATION_STALE_MS - 1, now })).toBe('UNAVAILABLE');
  });

  it('labels and recovery actions', () => {
    expect(locationLabel('LIVE')).toBe('Location live');
    expect(locationLabel('STALE')).toBe('Location stale');
    expect(locationLabel('UPDATING')).toBe('Updating location');
    expect(locationLabel('GPS_DISABLED')).toBe('GPS off');
    expect(locationLabel('UNAVAILABLE')).toBe('Location unavailable');
    expect(locationLabel('PERMISSION_DENIED')).toContain('denied');
    expect(isLocationUsable('STALE')).toBe(true);
    expect(isLocationUsable('UNAVAILABLE')).toBe(false);
    expect(locationRecoveryAction('GPS_DISABLED')).toBe('ENABLE_LOCATION');
    expect(locationRecoveryAction('LIVE')).toBeNull();
  });
});

describe('sync-state', () => {
  it('builds statuses and labels', () => {
    expect(IDLE_SYNC.state).toBe('LOCAL');
    expect(beginSync().state).toBe('SYNCING');
    expect(confirmSync().state).toBe('CONFIRMED');
    expect(failSync('nope')).toEqual({ state: 'FAILED', error: 'nope' });
    expect(isPending(beginSync())).toBe(true);
    expect(syncLabel(beginSync())).toBe('Syncing…');
    expect(syncLabel(confirmSync())).toBe('Confirmed');
    expect(syncLabel(failSync('nope'))).toBe('nope');
    expect(syncLabel(IDLE_SYNC)).toBe('On this device');
  });

  it('keeps availability optimistic then confirmed/reverted', () => {
    const initial: AvailabilityState = { online: false, status: IDLE_SYNC };
    const pending = setAvailability(initial, true);
    expect(pending.online).toBe(true);
    expect(pending.status.state).toBe('SYNCING');
    expect(confirmAvailability(true)).toEqual({ online: true, status: confirmSync() });
    const reverted = rejectAvailability(initial, 'server said no');
    expect(reverted.online).toBe(false);
    expect(reverted.status.state).toBe('FAILED');
  });
});

describe('delivery-timeline', () => {
  it('tracks the active step from real status', () => {
    expect(activeStepIndex({ status: 'ASSIGNED' })).toBe(1);
    expect(activeStepIndex({ status: 'ASSIGNED', atPickup: true })).toBe(2);
    expect(activeStepIndex({ status: 'PICKED_UP' })).toBe(3);
    expect(activeStepIndex({ status: 'IN_TRANSIT' })).toBe(4);
    expect(activeStepIndex({ status: 'IN_TRANSIT', atCustomer: true })).toBe(5);
    expect(activeStepIndex({ status: 'DELIVERED' })).toBe(-1);
  });

  it('marks done/current/upcoming', () => {
    const steps = timelineSteps({ status: 'IN_TRANSIT', atCustomer: true });
    expect(steps).toHaveLength(7);
    expect(steps[4]!.state).toBe('done');
    expect(steps[5]!.state).toBe('current');
    expect(steps[6]!.state).toBe('upcoming');
  });

  it('marks every step done once delivered', () => {
    expect(timelineSteps({ status: 'DELIVERED' }).every((s) => s.state === 'done')).toBe(true);
  });

  it('keeps assigned done on an exception', () => {
    const steps = timelineSteps({ status: 'FAILED_DELIVERY' });
    expect(steps[0]!.state).toBe('done');
    expect(steps[1]!.state).toBe('upcoming');
  });
});

describe('earnings', () => {
  it('formats paisa without losing money', () => {
    expect(formatPaisa(500)).toBe('₹5');
    expect(formatPaisa(1250)).toBe('₹12.50');
    expect(formatPaisa(0)).toBe('₹0');
    expect(formatPaisa(-250)).toBe('-₹2.50');
  });

  it('builds rows from a payout summary', () => {
    const p: PayoutSummary = {
      currentWeek: { grossPaisa: 48_000, netPaisa: 40_800, orderCount: 12 },
      lastSettledWeek: { week: '2026-W32', netPaisa: 36_000 },
      pendingPayouts: 5_000,
    };
    const rows = earningsRows(p);
    expect(rows).toHaveLength(5);
    expect(rows[0]!.value).toBe('₹480');
    expect(rows[4]!.value).toContain('2026-W32');
    expect(earningsRows(null)).toEqual([]);
  });

  it('detects whether there is anything to show', () => {
    expect(hasEarnings(null)).toBe(false);
    expect(
      hasEarnings({
        currentWeek: { grossPaisa: 0, netPaisa: 0, orderCount: 0 },
        lastSettledWeek: null,
        pendingPayouts: 0,
      }),
    ).toBe(false);
    expect(
      hasEarnings({
        currentWeek: { grossPaisa: 0, netPaisa: 0, orderCount: 1 },
        lastSettledWeek: null,
        pendingPayouts: 0,
      }),
    ).toBe(true);
  });
});

describe('error-copy', () => {
  it('returns known copy', () => {
    const c = errorCopy('OFFER_EXPIRED');
    expect(c.title).toBe('Offer expired');
    expect(c.safe.length).toBeGreaterThan(0);
    expect(c.next.length).toBeGreaterThan(0);
  });

  it('falls back to the message then generic', () => {
    expect(errorCopy('NOPE', 'Server exploded').title).toBe('Server exploded');
    expect(errorCopy('NOPE').title).toBe('Something went wrong');
    expect(errorCopy(undefined).title).toBe('Something went wrong');
  });

  it('flags retryable codes', () => {
    expect(isRetryable('NETWORK')).toBe(true);
    expect(isRetryable('RATE_LIMITED')).toBe(true);
    expect(isRetryable('FORBIDDEN')).toBe(false);
  });
});

describe('notification-route', () => {
  it('deep-links assignment to the active delivery', () => {
    expect(routeNotification({ event: 'dispatch.assigned', data: { orderId: 'o1' } })).toEqual({
      screen: 'ActiveDelivery',
      orderId: 'o1',
    });
    expect(routeNotification({ type: 'DISPATCH' })).toEqual({ screen: 'Offers' });
  });

  it('routes payment and order events', () => {
    expect(routeNotification({ type: 'PAYMENT_FAILED' })).toEqual({ screen: 'Earnings' });
    expect(routeNotification({ type: 'ORDER', data: { orderId: 'o2' } })).toEqual({
      screen: 'ActiveDelivery',
      orderId: 'o2',
    });
    expect(routeNotification({ type: 'CANCELLATION' })).toEqual({ screen: 'Home' });
    expect(routeNotification({})).toEqual({ screen: 'Inbox' });
  });
});

describe('exception-reasons', () => {
  it('has short structured reasons', () => {
    expect(FAILED_DELIVERY_REASONS.length).toBeGreaterThan(3);
    expect(failedReasonLabel('WRONG_ADDRESS')).toBe('Wrong address');
    expect(failedReasonLabel('???')).toBe('Other');
  });
});


describe('order-details', () => {
  it('formats complete and minimal order payloads for the rider', () => {
    expect(formatOrderForRider({ id: 'o-min', status: 'ASSIGNED' })).toEqual({
      id: 'o-min',
      status: 'ASSIGNED',
      storeName: 'Store',
      storeAddress: '',
      customerName: 'Customer',
      customerAddress: '',
      items: [],
      totalPaisa: 0,
      deliveryFeePaisa: 0,
      tipPaisa: 0,
      distanceKm: 0,
      etaMinutes: 0,
    });

    expect(formatOrderForRider({
      id: 'o-full',
      status: 'IN_TRANSIT',
      storeName: 'Patna Mart',
      storeAddress: 'Boring Road',
      customerName: 'Asha',
      customerAddress: 'Kankarbagh',
      items: [
        { name: 'Rice', quantity: 2, unitPricePaisa: 4_500 },
        { quantity: 1 },
      ],
      totalPaisa: 9_000,
      deliveryFeePaisa: 1_000,
      tipPaisa: 500,
      distanceKm: 3.2,
      etaMinutes: 18,
    })).toMatchObject({
      storeName: 'Patna Mart',
      customerName: 'Asha',
      items: [
        { name: 'Rice', quantity: 2, pricePaisa: 4_500 },
        { name: 'Item', quantity: 1, pricePaisa: 0 },
      ],
      totalPaisa: 9_000,
      deliveryFeePaisa: 1_000,
      tipPaisa: 500,
      distanceKm: 3.2,
      etaMinutes: 18,
    });
  });

  it('keeps rider-facing status and rupee formatting deterministic', () => {
    expect(orderStatusText('ASSIGNED')).toBe('Pickup ready');
    expect(orderStatusText('PICKED_UP')).toBe('Picked up');
    expect(orderStatusText('IN_TRANSIT')).toBe('On the way');
    expect(orderStatusText('DELIVERED')).toBe('Delivered');
    expect(orderStatusText('FAILED_DELIVERY')).toBe('Failed');
    expect(orderStatusText('RETURNED')).toBe('Returned');
    expect(orderStatusText('NEW_STATUS')).toBe('NEW_STATUS');
    expect(orderTotalDisplay(12_500)).toBe('₹125');
  });
});

describe('rider-labels', () => {
  it('translates every rider state and falls back safely for unknown codes', () => {
    const t = (key: string, vars?: Record<string, string | number>) =>
      vars ? `${key}:${JSON.stringify(vars)}` : key;

    expect(localizedLocationLabel('LIVE', t)).toBe('location.live');
    expect(localizedLocationLabel('UPDATING', t)).toBe('location.updating');
    expect(localizedLocationLabel('STALE', t)).toBe('location.stale');
    expect(localizedLocationLabel('UNAVAILABLE', t)).toBe('location.unavailable');
    expect(localizedLocationLabel('GPS_DISABLED', t)).toBe('location.gpsDisabled');
    expect(localizedLocationLabel('PERMISSION_DENIED', t)).toBe('location.permissionDenied');

    for (const [state, key] of [
      ['LOCAL', 'sync.local'],
      ['SYNCING', 'sync.syncing'],
      ['CONFIRMED', 'sync.confirmed'],
      ['FAILED', 'sync.failed'],
    ] as const) {
      expect(localizedSyncLabel({ state }, t)).toBe(key);
    }

    for (const [state, key] of [
      ['OFFLINE', 'ops.offline'],
      ['CHECKING', 'ops.checking'],
      ['PERMISSION_REQUIRED', 'ops.permissionRequired'],
      ['GPS_DISABLED', 'ops.gpsDisabled'],
      ['ACQUIRING', 'ops.acquiring'],
      ['READY', 'ops.ready'],
      ['GOING_ONLINE', 'ops.goingOnline'],
      ['ONLINE', 'ops.online'],
      ['RECONNECTING', 'ops.reconnecting'],
      ['GOING_OFFLINE', 'ops.goingOffline'],
      ['FAILED', 'ops.failed'],
    ] as const) {
      expect(localizedOperationalLabel(state, t)).toBe(key);
    }

    for (const [status, key] of [
      ['ASSIGNED', 'orderStatus.assigned'],
      ['PICKED_UP', 'orderStatus.pickedUp'],
      ['IN_TRANSIT', 'orderStatus.inTransit'],
      ['DELIVERED', 'orderStatus.delivered'],
      ['FAILED_DELIVERY', 'orderStatus.failed'],
      ['RETURNED', 'orderStatus.returned'],
    ] as const) {
      expect(localizedOrderStatusText(status, t)).toBe(key);
    }
    expect(localizedOrderStatusText('UNRECOGNIZED', t)).toBe('orderStatus.unknown');

    for (const [state, key] of [
      ['NEW', 'offerState.new'],
      ['ACCEPTING', 'offerState.accepting'],
      ['ACCEPTED', 'offerState.accepted'],
      ['REJECTED', 'offerState.rejected'],
      ['EXPIRED', 'offerState.expired'],
      ['REASSIGNED', 'offerState.reassigned'],
      ['CANCELLED', 'offerState.cancelled'],
    ] as const) {
      expect(localizedOfferState(state, t)).toBe(key);
    }

    expect(localizedCodStatus('PAID', t)).toBe('cod.statusPaid');
    expect(localizedCodStatus('PARTIAL', t)).toBe('cod.statusPartial');
    expect(localizedCodStatus('FAILED', t)).toBe('cod.statusFailed');
    expect(localizedCodStatus('NONE', t)).toBe('cod.statusNone');
    expect(localizedCodStatus('PENDING', t)).toBe('cod.statusPending');
    expect(localizedOfferCountdown(8, t)).toBe('offers.secondsLeft:{"seconds":8}');
    expect(localizedOfferCountdown(0, t)).toBe('offers.expired');

    for (const [code, key] of [
      ['CUSTOMER_UNAVAILABLE', 'failedReason.customerUnavailable'],
      ['WRONG_ADDRESS', 'failedReason.wrongAddress'],
      ['CUSTOMER_REFUSED', 'failedReason.customerRefused'],
      ['PAYMENT_ISSUE', 'failedReason.paymentIssue'],
      ['OPERATIONAL_ISSUE', 'failedReason.operationalIssue'],
    ] as const) {
      expect(localizedFailedReason(code, t)).toBe(key);
    }
    expect(localizedFailedReason('OTHER', t)).toBe('failedReason.other');

    for (const [id, key] of [
      ['NAVIGATE_TO_PICKUP', 'action.navigateToPickup'],
      ['ARRIVED_AT_PICKUP', 'action.arrivedAtPickup'],
      ['CONFIRM_PICKUP', 'action.confirmPickup'],
      ['START_DELIVERY', 'action.startDelivery'],
      ['ARRIVED_AT_CUSTOMER', 'action.arrivedAtCustomer'],
      ['COMPLETE_DELIVERY', 'action.completeDelivery'],
      ['RE_ATTEMPT', 'action.reAttempt'],
      ['RETURN_TO_STORE', 'action.returnToStore'],
      ['NONE', 'action.none'],
    ] as const) {
      expect(localizedActionLabel(id, t)).toBe(key);
    }

    for (const [id, key] of [
      ['ASSIGNED', 'timeline.assigned'],
      ['GOING_TO_PICKUP', 'timeline.goingToPickup'],
      ['ARRIVED_PICKUP', 'timeline.arrivedPickup'],
      ['PICKED_UP', 'timeline.pickedUp'],
      ['IN_TRANSIT', 'timeline.inTransit'],
      ['ARRIVED_CUSTOMER', 'timeline.arrivedCustomer'],
      ['DELIVERED', 'timeline.delivered'],
    ] as const) {
      expect(localizedTimelineLabel(id, t)).toBe(key);
    }
  });
});
