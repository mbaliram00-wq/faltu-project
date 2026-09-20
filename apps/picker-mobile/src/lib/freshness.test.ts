import { describe, expect, it } from 'vitest';
import { ageMs, deriveFreshness, DEFAULT_STALE_AFTER_MS } from './freshness';

const NOW = 1_000_000;
const base = {
  hasToken: true,
  socketOpen: true,
  lastLoadedAt: NOW,
  refreshing: false,
  lastAttemptFailed: false,
  nothingLoaded: false,
  now: NOW,
};

describe('ageMs', () => {
  it('is null before the first load and clamps skew', () => {
    expect(ageMs(null, NOW)).toBeNull();
    expect(ageMs(NOW - 5000, NOW)).toBe(5000);
    expect(ageMs(NOW + 5000, NOW)).toBe(0);
  });
});

describe('deriveFreshness', () => {
  it('is IDLE without a token', () => {
    expect(deriveFreshness({ ...base, hasToken: false })).toBe('IDLE');
  });

  it('is LIVE when the socket is open and data is fresh', () => {
    expect(deriveFreshness(base)).toBe('LIVE');
  });

  it('is UPDATING while refreshing or when the socket is down', () => {
    expect(deriveFreshness({ ...base, refreshing: true })).toBe('UPDATING');
    expect(deriveFreshness({ ...base, socketOpen: false })).toBe('UPDATING');
  });

  it('is STALE past the threshold or after a failed attempt', () => {
    expect(deriveFreshness({ ...base, now: NOW + DEFAULT_STALE_AFTER_MS + 1 })).toBe('STALE');
    expect(deriveFreshness({ ...base, lastAttemptFailed: true })).toBe('STALE');
  });

  it('is OFFLINE only when nothing loaded and the attempt failed', () => {
    expect(deriveFreshness({ ...base, nothingLoaded: true, lastAttemptFailed: true })).toBe('OFFLINE');
  });

  it('is UNKNOWN when nothing has loaded and nothing has failed', () => {
    expect(deriveFreshness({ ...base, nothingLoaded: true })).toBe('UNKNOWN');
  });

  it('goes stale sooner than the admin console because stock moves faster', () => {
    expect(DEFAULT_STALE_AFTER_MS).toBeLessThanOrEqual(45_000);
  });
});
