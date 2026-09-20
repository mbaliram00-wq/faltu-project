import { describe, expect, it } from 'vitest';
import {
  canPing,
  deriveLocationState,
  displayFix,
  fixAge,
  locationLabel,
  locationRecovery,
  STALE_FIX_MS,
  type LocationInput,
  type RiderFix,
} from './location';

const NOW = 1_000_000;
const fix = (at: number): RiderFix => ({ lat: 28.46, lng: 77.02, at, accuracyM: 12 });

const base: LocationInput = {
  permission: 'granted',
  servicesEnabled: true,
  fix: fix(NOW - 5_000),
  acquiring: false,
  now: NOW,
};

describe('deriveLocationState', () => {
  it('is DENIED when permission was refused', () => {
    expect(deriveLocationState({ ...base, permission: 'denied', fix: null })).toBe('DENIED');
  });

  it('is DISABLED when the device location service is off', () => {
    expect(deriveLocationState({ ...base, servicesEnabled: false })).toBe('DISABLED');
  });

  it('is LIVE with a fresh fix', () => {
    expect(deriveLocationState(base)).toBe('LIVE');
  });

  it('is UPDATING while acquiring with a fresh fix', () => {
    expect(deriveLocationState({ ...base, acquiring: true })).toBe('UPDATING');
  });

  it('is STALE once the fix ages out', () => {
    expect(deriveLocationState({ ...base, now: NOW + STALE_FIX_MS + 1 })).toBe('STALE');
  });

  it('is UNAVAILABLE with no fix and no acquisition', () => {
    expect(deriveLocationState({ ...base, fix: null })).toBe('UNAVAILABLE');
  });

  it('is UPDATING with no fix while acquiring', () => {
    expect(deriveLocationState({ ...base, fix: null, acquiring: true })).toBe('UPDATING');
  });

  it('prefers DENIED over every other condition', () => {
    expect(deriveLocationState({ ...base, permission: 'denied', servicesEnabled: false, fix: null })).toBe('DENIED');
  });
});

describe('canPing', () => {
  it('only allows a ping with a usable position', () => {
    expect(canPing('LIVE')).toBe(true);
    expect(canPing('UPDATING')).toBe(true);
    for (const s of ['STALE', 'UNAVAILABLE', 'DISABLED', 'DENIED', 'IDLE'] as const) {
      expect(canPing(s), s).toBe(false);
    }
  });
});

describe('locationRecovery', () => {
  it('offers a way out of every blocking state', () => {
    expect(locationRecovery('DENIED')).toBe('enable');
    expect(locationRecovery('DISABLED')).toBe('enable');
    expect(locationRecovery('UNAVAILABLE')).toBe('retry');
    expect(locationRecovery('STALE')).toBe('retry');
  });

  it('offers nothing when location is healthy', () => {
    expect(locationRecovery('LIVE')).toBeNull();
    expect(locationRecovery('UPDATING')).toBeNull();
  });
});

describe('fixAge', () => {
  it('is null without a fix and clamps skew', () => {
    expect(fixAge(null, NOW)).toBeNull();
    expect(fixAge(fix(NOW - 3000), NOW)).toBe(3000);
    expect(fixAge(fix(NOW + 3000), NOW)).toBe(0);
  });
});

describe('displayFix', () => {
  it('returns a real fix and rejects a non-finite one', () => {
    expect(displayFix(fix(NOW))).not.toBeNull();
    expect(displayFix({ lat: Number.NaN, lng: 77, at: NOW })).toBeNull();
    expect(displayFix(null)).toBeNull();
  });
});

describe('locationLabel', () => {
  it('labels every state in plain language', () => {
    expect(locationLabel('LIVE')).toBe('Location live');
    expect(locationLabel('DENIED')).toBe('Location permission denied');
    expect(locationLabel('DISABLED')).toBe('Location off');
    expect(locationLabel('STALE')).toBe('Location stale');
    expect(locationLabel('UNAVAILABLE')).toBe('No location');
  });
});
