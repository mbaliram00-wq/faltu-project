import { describe, expect, it } from 'vitest';
import {
  localizedActionLabel,
  localizedCodStatus,
  localizedFailedReason,
  localizedLocationLabel,
  localizedOfferCountdown,
  localizedOfferState,
  localizedOperationalLabel,
  localizedOrderStatusText,
  localizedSyncLabel,
  localizedTimelineLabel,
  type RiderTranslate,
} from './rider-labels.js';

describe('localized rider labels', () => {
  const t: RiderTranslate = (key, vars) =>
    vars ? `${key}:${JSON.stringify(vars)}` : key;

  it('maps every location state', () => {
    for (const state of ['LIVE', 'UPDATING', 'STALE', 'UNAVAILABLE', 'GPS_DISABLED', 'PERMISSION_DENIED'] as const) {
      expect(localizedLocationLabel(state, t)).toMatch(/^location\./);
    }
  });

  it('maps sync states including the safe default', () => {
    expect(localizedSyncLabel({ state: 'SYNCING' }, t)).toBe('sync.syncing');
    expect(localizedSyncLabel({ state: 'CONFIRMED' }, t)).toBe('sync.confirmed');
    expect(localizedSyncLabel({ state: 'FAILED', error: 'offline' }, t)).toBe('sync.failed');
    expect(localizedSyncLabel({ state: 'LOCAL' }, t)).toBe('sync.local');
  });

  it('maps every operational state', () => {
    for (const state of ['OFFLINE', 'CHECKING', 'PERMISSION_REQUIRED', 'GPS_DISABLED', 'ACQUIRING', 'READY', 'GOING_ONLINE', 'ONLINE', 'RECONNECTING', 'GOING_OFFLINE', 'FAILED'] as const) {
      expect(localizedOperationalLabel(state, t)).toMatch(/^ops\./);
    }
  });

  it('maps known and unknown order statuses', () => {
    expect(localizedOrderStatusText('ASSIGNED', t)).toBe('orderStatus.assigned');
    expect(localizedOrderStatusText('PICKED_UP', t)).toBe('orderStatus.pickedUp');
    expect(localizedOrderStatusText('IN_TRANSIT', t)).toBe('orderStatus.inTransit');
    expect(localizedOrderStatusText('DELIVERED', t)).toBe('orderStatus.delivered');
    expect(localizedOrderStatusText('FAILED_DELIVERY', t)).toBe('orderStatus.failed');
    expect(localizedOrderStatusText('RETURNED', t)).toBe('orderStatus.returned');
    expect(localizedOrderStatusText('FUTURE_STATUS', t)).toBe('orderStatus.unknown');
  });

  it('maps all offer states and countdown boundaries', () => {
    for (const state of ['NEW', 'ACCEPTING', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'REASSIGNED', 'CANCELLED'] as const) {
      expect(localizedOfferState(state, t)).toMatch(/^offerState\./);
    }
    expect(localizedOfferCountdown(12, t)).toBe('offers.secondsLeft:{"seconds":12}');
    expect(localizedOfferCountdown(0, t)).toBe('offers.expired');
  });

  it('maps COD states with a pending fallback', () => {
    expect(localizedCodStatus('PAID', t)).toBe('cod.statusPaid');
    expect(localizedCodStatus('PARTIAL', t)).toBe('cod.statusPartial');
    expect(localizedCodStatus('FAILED', t)).toBe('cod.statusFailed');
    expect(localizedCodStatus('NONE', t)).toBe('cod.statusNone');
    expect(localizedCodStatus('UNKNOWN', t)).toBe('cod.statusPending');
  });

  it('maps failed delivery reasons with an other fallback', () => {
    for (const reason of ['CUSTOMER_UNAVAILABLE', 'WRONG_ADDRESS', 'CUSTOMER_REFUSED', 'PAYMENT_ISSUE', 'OPERATIONAL_ISSUE']) {
      expect(localizedFailedReason(reason, t)).toMatch(/^failedReason\./);
    }
    expect(localizedFailedReason('UNRECOGNIZED', t)).toBe('failedReason.other');
  });

  it('maps every primary action and timeline step', () => {
    for (const action of ['NAVIGATE_TO_PICKUP', 'ARRIVED_AT_PICKUP', 'CONFIRM_PICKUP', 'START_DELIVERY', 'ARRIVED_AT_CUSTOMER', 'COMPLETE_DELIVERY', 'RE_ATTEMPT', 'RETURN_TO_STORE', 'NONE'] as const) {
      expect(localizedActionLabel(action, t)).toMatch(/^action\./);
    }
    for (const step of ['ASSIGNED', 'GOING_TO_PICKUP', 'ARRIVED_PICKUP', 'PICKED_UP', 'IN_TRANSIT', 'ARRIVED_CUSTOMER', 'DELIVERED'] as const) {
      expect(localizedTimelineLabel(step, t)).toMatch(/^timeline\./);
    }
  });
});
