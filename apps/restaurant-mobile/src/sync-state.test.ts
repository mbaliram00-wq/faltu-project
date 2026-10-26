import { describe, expect, it } from 'vitest';
import { isStaleBannerVisible, shouldAttemptRefresh, syncStatusLabel } from './sync-state';

const BASE = {
  connected: false,
  lastSuccessfulRefresh: 0,
  now: 1_000_000,
  syncIssue: '',
  online: true,
};

describe('sync state', () => {
  it('does not show stale banner when data is fresh but socket is closed', () => {
    expect(
      isStaleBannerVisible({ ...BASE, connected: false, lastSuccessfulRefresh: 999_000, now: 1_000_000 }),
    ).toBe(false);
  });

  it('shows stale banner only when data is genuinely old', () => {
    expect(
      isStaleBannerVisible({ ...BASE, connected: false, lastSuccessfulRefresh: 800_000, now: 1_000_000 }),
    ).toBe(true);
  });

  it('shows banner on sync error regardless of freshness', () => {
    expect(
      isStaleBannerVisible({ ...BASE, syncIssue: 'Network error', lastSuccessfulRefresh: 999_000, now: 1_000_000 }),
    ).toBe(true);
  });

  it('does not show banner before first successful refresh', () => {
    expect(isStaleBannerVisible({ ...BASE, lastSuccessfulRefresh: 0 })).toBe(false);
  });

  it('labels connected socket as live', () => {
    expect(syncStatusLabel({ ...BASE, connected: true, lastSuccessfulRefresh: 999_000 })).toBe('live');
  });

  it('labels closed socket with fresh data as reconnecting, not stale', () => {
    expect(syncStatusLabel({ ...BASE, connected: false, lastSuccessfulRefresh: 999_000, now: 1_000_000 })).toBe('fresh');
  });

  it('labels closed socket with old data as stale', () => {
    expect(syncStatusLabel({ ...BASE, connected: false, lastSuccessfulRefresh: 800_000, now: 1_000_000 })).toBe('stale');
  });

  it('labels sync error as error', () => {
    expect(syncStatusLabel({ ...BASE, syncIssue: 'timeout' })).toBe('error');
  });

  it('labels offline as offline', () => {
    expect(syncStatusLabel({ ...BASE, online: false })).toBe('offline');
  });

  it('does not attempt refresh when in flight', () => {
    expect(shouldAttemptRefresh(true, true)).toBe(false);
    expect(shouldAttemptRefresh(false, true)).toBe(true);
    expect(shouldAttemptRefresh(false, false)).toBe(false);
  });
});