import { describe, expect, it, vi } from 'vitest';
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
} from './rider-labels.js';
import type { DeliveryStepId } from './delivery-timeline.js';
import type { PrimaryActionId } from './delivery-phase.js';
import type { LocationState } from './location-state.js';
import type { SyncStatus } from './sync-state.js';

const translate = vi.fn((key: string, vars?: Record<string, string | number>) =>
  vars && vars['seconds'] !== undefined ? `${key}(${vars['seconds']})` : key,
);

describe('localized rider labels', () => {
  it('maps every location state to its i18n key', () => {
    const expected: Record<LocationState, string> = {
      LIVE: 'location.live',
      UPDATING: 'location.updating',
      STALE: 'location.stale',
      UNAVAILABLE: 'location.unavailable',
      GPS_DISABLED: 'location.gpsDisabled',
      PERMISSION_DENIED: 'location.permissionDenied',
    };
    for (const state of Object.keys(expected) as LocationState[]) {
      expect(localizedLocationLabel(state, translate)).toBe(expected[state]);
    }
    expect(translate).toHaveBeenCalledWith('location.permissionDenied');
  });

  it('maps all four sync statuses, including the FAILED key', () => {
    const states = ['SYNCING', 'CONFIRMED', 'FAILED', 'LOCAL'];
    for (const state of states) {
      expect(localizedSyncLabel({ state } as SyncStatus, translate)).toBe(`sync.${state.toLowerCase()}`);
    }
    expect(translate).toHaveBeenCalledWith('sync.syncing');
    expect(translate).toHaveBeenCalledWith('sync.failed');
  });

  it('maps operational states to ops.* keys', () => {
    expect(localizedOperationalLabel('ONLINE', translate)).toBe('ops.online');
    expect(localizedOperationalLabel('PERMISSION_REQUIRED', translate)).toBe('ops.permissionRequired');
    expect(localizedOperationalLabel('RECONNECTING', translate)).toBe('ops.reconnecting');
  });

  it('routes known order statuses and falls back to unknown', () => {
    expect(localizedOrderStatusText('ASSIGNED', translate)).toBe('orderStatus.assigned');
    expect(localizedOrderStatusText('DELIVERED', translate)).toBe('orderStatus.delivered');
    expect(localizedOrderStatusText('SOME_FUTURE_STATUS', translate)).toBe('orderStatus.unknown');
  });

  it('routes offer states and COD statuses, defaulting COD to pending', () => {
    for (const state of [
      'NEW',
      'ACCEPTING',
      'ACCEPTED',
      'REJECTED',
      'EXPIRED',
      'REASSIGNED',
      'CANCELLED',
    ] as const) {
      localizedOfferState(state, translate);
    }
    expect(translate).toHaveBeenLastCalledWith('offerState.cancelled');
    expect(localizedCodStatus('PAID', translate)).toBe('cod.statusPaid');
    expect(localizedCodStatus('UNRECOGNIZED', translate)).toBe('cod.statusPending');
  });

  it('counts down an offer, and reports expiry at zero or below', () => {
    expect(localizedOfferCountdown(59, translate)).toBe('offers.secondsLeft(59)');
    expect(localizedOfferCountdown(0, translate)).toBe('offers.expired');
    expect(localizedOfferCountdown(-1, translate)).toBe('offers.expired');
  });

  it('falls back to failedReason.other for unknown failure codes', () => {
    expect(localizedFailedReason('CUSTOMER_UNAVAILABLE', translate)).toBe(
      'failedReason.customerUnavailable',
    );
    expect(localizedFailedReason('MARKET_FIRESALE', translate)).toBe('failedReason.other');
  });

  it('maps primary actions and timeline steps to i18n keys', () => {
    expect(localizedActionLabel('NAVIGATE_TO_PICKUP' as PrimaryActionId, translate)).toBe(
      'action.navigateToPickup',
    );
    expect(localizedActionLabel('NONE' as PrimaryActionId, translate)).toBe('action.none');
    for (const id of ['ASSIGNED', 'PICKED_UP', 'DELIVERED'] as const) {
      const key = id === 'PICKED_UP' ? 'timeline.pickedUp' : `timeline.${id.toLowerCase()}`;
      expect(localizedTimelineLabel(id as DeliveryStepId, translate)).toBe(key);
    }
  });
});
