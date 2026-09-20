import { describe, expect, it } from 'vitest';
import { ageSeconds, deriveConnection, wsUrlFromApi, DEFAULT_STALE_AFTER_MS } from './connection';

const NOW = 1_000_000;

describe('ageSeconds', () => {
  it('is null before the first load', () => {
    expect(ageSeconds(null, NOW)).toBeNull();
  });

  it('counts whole seconds and clamps clock skew', () => {
    expect(ageSeconds(NOW - 5_000, NOW)).toBe(5);
    expect(ageSeconds(NOW + 5_000, NOW)).toBe(0);
  });
});

describe('wsUrlFromApi', () => {
  it('moves a plain host to the gateway port and ws scheme', () => {
    expect(wsUrlFromApi('http://localhost:3000')).toBe('ws://localhost:3001');
  });

  it('uses wss for an https API base', () => {
    expect(wsUrlFromApi('https://api.faltu.com')).toBe('wss://api.faltu.com:3001');
  });

  it('keeps a LAN host so physical devices work', () => {
    expect(wsUrlFromApi('http://192.168.1.7:3000')).toBe('ws://192.168.1.7:3001');
  });

  it('falls back to localhost for an unparseable base', () => {
    expect(wsUrlFromApi('nonsense')).toBe('ws://localhost:3001');
  });
});

describe('deriveConnection', () => {
  const base = { hasToken: true, socketOpen: true, lastLoadedAt: NOW, lastAttemptFailed: false, now: NOW };

  it('is IDLE without a token', () => {
    expect(deriveConnection({ ...base, hasToken: false })).toBe('IDLE');
  });

  it('is LIVE when the socket is open and data is fresh', () => {
    expect(deriveConnection(base)).toBe('LIVE');
  });

  it('is RECONNECTING when the socket dropped but data is still fresh', () => {
    expect(deriveConnection({ ...base, socketOpen: false })).toBe('RECONNECTING');
  });

  it('is STALE when data is older than the threshold even if the socket is open', () => {
    expect(deriveConnection({ ...base, now: NOW + DEFAULT_STALE_AFTER_MS + 1 })).toBe('STALE');
  });

  it('is STALE when the last attempt failed but we have previous data', () => {
    expect(deriveConnection({ ...base, lastAttemptFailed: true })).toBe('STALE');
  });

  it('is OFFLINE when the first load failed', () => {
    expect(deriveConnection({ ...base, lastLoadedAt: null, lastAttemptFailed: true })).toBe('OFFLINE');
  });

  it('is RECONNECTING before the first successful load', () => {
    expect(deriveConnection({ ...base, lastLoadedAt: null })).toBe('RECONNECTING');
  });
});
