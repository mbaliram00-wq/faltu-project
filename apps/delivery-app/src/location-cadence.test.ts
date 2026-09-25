import { describe, expect, it } from 'vitest';
import { MIN_PING_GAP_MS, shouldPingLocation, type PingDecisionInput } from './location-cadence.js';

const base: PingDecisionInput = {
  online: true,
  hasActiveDelivery: true,
  permission: 'granted',
  pinging: false,
  lastPingAt: null,
  now: 1_000_000,
};

describe('shouldPingLocation', () => {
  it('pings when online on an active delivery', () => {
    expect(shouldPingLocation(base)).toBe(true);
  });

  it('never pings while offline or without an active delivery', () => {
    expect(shouldPingLocation({ ...base, online: false })).toBe(false);
    expect(shouldPingLocation({ ...base, hasActiveDelivery: false })).toBe(false);
  });

  it('respects a denied permission and in-flight pings', () => {
    expect(shouldPingLocation({ ...base, permission: 'denied' })).toBe(false);
    expect(shouldPingLocation({ ...base, pinging: true })).toBe(false);
  });

  it('rate-limits to the server allowance', () => {
    expect(shouldPingLocation({ ...base, lastPingAt: base.now - MIN_PING_GAP_MS })).toBe(true);
    expect(shouldPingLocation({ ...base, lastPingAt: base.now - MIN_PING_GAP_MS + 1 })).toBe(false);
  });

  it('allows an undetermined permission to try (the OS may still prompt)', () => {
    expect(shouldPingLocation({ ...base, permission: 'undetermined' })).toBe(true);
  });
});
