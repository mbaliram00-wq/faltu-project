import { describe, expect, it } from 'vitest';
import { LOCALES, t } from './copy.js';
import {
  canIssuePickupHandover,
  livePickupHandoverCode,
  pickupHandoverFlagEnabled,
} from './pickup-handover.js';

describe('pickupHandoverFlagEnabled', () => {
  it('keeps the control hidden for the default-off flag', () => {
    expect(pickupHandoverFlagEnabled({ enabled: false, killSwitch: false })).toBe(false);
  });

  it('shows the control only for an enabled, unrestricted full rollout', () => {
    expect(pickupHandoverFlagEnabled({ enabled: true, killSwitch: false })).toBe(true);
    expect(pickupHandoverFlagEnabled({ enabled: true, killSwitch: true })).toBe(false);
    expect(pickupHandoverFlagEnabled({ enabled: true, killSwitch: false, rolloutPercentage: 25 })).toBe(false);
    expect(pickupHandoverFlagEnabled({ enabled: true, killSwitch: false, userIds: ['rider-1'] })).toBe(false);
    expect(pickupHandoverFlagEnabled({ enabled: true, killSwitch: false, geoAreas: [{ lat: 25, lng: 85, radiusKm: 10 }] })).toBe(false);
  });

  it('honours an elapsed afterDate, as the backend evaluator does', () => {
    expect(pickupHandoverFlagEnabled({
      enabled: false,
      killSwitch: false,
      afterDate: '2026-10-01T00:00:00.000Z',
    }, Date.parse('2026-10-31T00:00:00.000Z'))).toBe(true);
    expect(pickupHandoverFlagEnabled({
      enabled: false,
      killSwitch: false,
      afterDate: '2026-11-01T00:00:00.000Z',
    }, Date.parse('2026-10-31T00:00:00.000Z'))).toBe(false);
  });
});

describe('livePickupHandoverCode', () => {
  const issued = {
    orderId: 'order-1',
    handoverCode: ' ab12cd ',
    expiresAt: '2026-10-31T10:10:00.000Z',
  };

  it('normalizes and returns an unexpired code for the selected order only', () => {
    expect(livePickupHandoverCode(issued, 'order-1', Date.parse('2026-10-31T10:05:00.000Z'))).toBe('AB12CD');
    expect(livePickupHandoverCode(issued, 'order-2', Date.parse('2026-10-31T10:05:00.000Z'))).toBeNull();
  });

  it('hides expired, malformed or non-six-character codes', () => {
    expect(livePickupHandoverCode(issued, 'order-1', Date.parse('2026-10-31T10:10:00.000Z'))).toBeNull();
    expect(livePickupHandoverCode({ ...issued, handoverCode: 'ABC' }, 'order-1', Date.parse('2026-10-31T10:05:00.000Z'))).toBeNull();
    expect(livePickupHandoverCode({ ...issued, expiresAt: 'bad-date' }, 'order-1')).toBeNull();
  });
});

describe('canIssuePickupHandover', () => {
  it('matches backend-allowed store roles', () => {
    for (const role of ['admin', 'partner', 'manager', 'kitchen', 'picker', 'packer']) {
      expect(canIssuePickupHandover(role)).toBe(true);
    }
  });

  it('rejects rider, buyer, support and unknown roles', () => {
    for (const role of ['rider', 'buyer', 'support', undefined, null]) {
      expect(canIssuePickupHandover(role)).toBe(false);
    }
  });
});

describe('pickup handover copy', () => {
  it('provides issue, confirmation and instruction copy in every store locale', () => {
    const keys = ['handoverTitle', 'handoverIssued', 'handoverGenerate', 'handoverInstruction'] as const;
    for (const locale of LOCALES) {
      for (const key of keys) {
        expect(t(locale.id, key).trim().length).toBeGreaterThan(0);
        if (locale.id !== 'en') expect(t(locale.id, key)).not.toBe(t('en', key));
      }
    }
  });
});
