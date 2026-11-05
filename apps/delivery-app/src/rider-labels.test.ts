import { describe, expect, it } from 'vitest';
import { LOCALES, t } from './i18n.js';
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

function translator(locale: (typeof LOCALES)[number]): RiderTranslate {
  return (key, vars) => t(locale, key, vars);
}

describe('localized rider state labels', () => {
  for (const locale of LOCALES) {
    const tr = translator(locale);

    it(`localizes all location states in ${locale}`, () => {
      for (const state of ['LIVE', 'UPDATING', 'STALE', 'UNAVAILABLE', 'GPS_DISABLED', 'PERMISSION_DENIED'] as const) {
        expect(localizedLocationLabel(state, tr)).not.toMatch(/^location\./);
      }
    });

    it(`localizes all operational and sync states in ${locale}`, () => {
      for (const state of [
        'OFFLINE', 'CHECKING', 'PERMISSION_REQUIRED', 'GPS_DISABLED', 'ACQUIRING',
        'READY', 'GOING_ONLINE', 'ONLINE', 'RECONNECTING', 'GOING_OFFLINE', 'FAILED',
      ] as const) {
        expect(localizedOperationalLabel(state, tr)).not.toMatch(/^ops\./);
      }
      for (const state of ['LOCAL', 'SYNCING', 'CONFIRMED', 'FAILED'] as const) {
        expect(localizedSyncLabel({ state }, tr)).not.toMatch(/^sync\./);
      }
    });

    it(`localizes COD collection states in ${locale}`, () => {
      for (const status of ['PAID', 'PARTIAL', 'FAILED', 'NONE', 'UNKNOWN']) {
        expect(localizedCodStatus(status, tr)).not.toMatch(/^cod\./);
      }
    });

    it(`localizes order and offer states in ${locale}`, () => {
      for (const status of ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'FAILED_DELIVERY', 'RETURNED', 'FUTURE_STATUS']) {
        expect(localizedOrderStatusText(status, tr)).not.toMatch(/^orderStatus\./);
      }
      for (const state of ['NEW', 'ACCEPTING', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'REASSIGNED', 'CANCELLED'] as const) {
        expect(localizedOfferState(state, tr)).not.toMatch(/^offerState\./);
      }
      expect(localizedOfferCountdown(12, tr)).not.toMatch(/^offers\./);
      expect(localizedOfferCountdown(0, tr)).not.toMatch(/^offers\./);
    });

    it(`localizes failure reasons, primary actions and timeline steps in ${locale}`, () => {
      for (const reason of [
        'CUSTOMER_UNAVAILABLE', 'WRONG_ADDRESS', 'CUSTOMER_REFUSED',
        'PAYMENT_ISSUE', 'OPERATIONAL_ISSUE', 'UNKNOWN',
      ]) {
        expect(localizedFailedReason(reason, tr)).not.toMatch(/^failedReason\./);
      }
      for (const action of [
        'NAVIGATE_TO_PICKUP', 'ARRIVED_AT_PICKUP', 'CONFIRM_PICKUP',
        'START_DELIVERY', 'ARRIVED_AT_CUSTOMER', 'COMPLETE_DELIVERY',
        'RE_ATTEMPT', 'RETURN_TO_STORE', 'NONE',
      ] as const) {
        expect(localizedActionLabel(action, tr)).not.toMatch(/^action\./);
      }
      for (const step of [
        'ASSIGNED', 'GOING_TO_PICKUP', 'ARRIVED_PICKUP', 'PICKED_UP',
        'IN_TRANSIT', 'ARRIVED_CUSTOMER', 'DELIVERED',
      ] as const) {
        expect(localizedTimelineLabel(step, tr)).not.toMatch(/^timeline\./);
      }
    });
  }
});
