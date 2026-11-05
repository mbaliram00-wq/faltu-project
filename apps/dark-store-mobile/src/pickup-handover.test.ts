import { describe, expect, it } from 'vitest';
import { canIssuePickupHandover, isPickupHandoverDisplayCodeActive, pickupHandoverFlagEnabled } from './pickup-handover.js';

describe('isPickupHandoverDisplayCodeActive', () => {
  const code = { code: 'ABC123', expiresAt: '2026-10-31T10:10:00.000Z' };
  const expiry = Date.parse(code.expiresAt);

  it('shows a valid code before the server-provided expiry', () => {
    expect(isPickupHandoverDisplayCodeActive(code, expiry - 1)).toBe(true);
  });

  it('hides a code at and after expiry', () => {
    expect(isPickupHandoverDisplayCodeActive(code, expiry)).toBe(false);
    expect(isPickupHandoverDisplayCodeActive(code, expiry + 1)).toBe(false);
  });

  it('fails closed for missing, blank or malformed codes', () => {
    expect(isPickupHandoverDisplayCodeActive(null, expiry - 1)).toBe(false);
    expect(isPickupHandoverDisplayCodeActive({ code: ' ', expiresAt: code.expiresAt }, expiry - 1)).toBe(false);
    expect(isPickupHandoverDisplayCodeActive({ code: 'ABC', expiresAt: code.expiresAt }, expiry - 1)).toBe(false);
    expect(isPickupHandoverDisplayCodeActive({ code: 'ABC123', expiresAt: 'not-a-date' }, expiry - 1)).toBe(false);
  });
});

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

  it('honours an elapsed afterDate, but not a future one', () => {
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

describe('canIssuePickupHandover', () => {
  it('matches the store roles authorized by the backend route', () => {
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
