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

  it('is UPDATING while a refresh is in flight', () => {
    expect(deriveFreshness({ ...base, refreshing: true })).toBe('UPDATING');
  });

  it('is UPDATING when the socket dropped but data is still fresh', () => {
    expect(deriveFreshness({ ...base, socketOpen: false })).toBe('UPDATING');
  });

  it('is STALE past the threshold even with a healthy socket', () => {
    expect(deriveFreshness({ ...base, now: NOW + DEFAULT_STALE_AFTER_MS + 1 })).toBe('STALE');
  });

  it('is STALE when the last attempt failed but we still have data', () => {
    expect(deriveFreshness({ ...base, lastAttemptFailed: true })).toBe('STALE');
  });

  it('is OFFLINE only when nothing loaded and the attempt failed', () => {
    expect(deriveFreshness({ ...base, nothingLoaded: true, lastAttemptFailed: true })).toBe('OFFLINE');
  });

  it('is UNKNOWN when nothing loaded and nothing failed yet', () => {
    expect(deriveFreshness({ ...base, nothingLoaded: true })).toBe('UNKNOWN');
  });

  it('prefers a failed attempt over an in-flight refresh', () => {
    expect(deriveFreshness({ ...base, refreshing: true, lastAttemptFailed: true })).toBe('STALE');
  });
});
