import { describe, expect, it } from 'vitest';
import { IDLE_PING_INTERVAL_MS, MIN_PING_GAP_MS, pingIntervalMs, shouldPingLocation, } from './location-cadence.js';
const base = {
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
    it('pings when online with no active delivery (idle-online keeps dispatch locatable)', () => {
        expect(shouldPingLocation({ ...base, hasActiveDelivery: false })).toBe(true);
    });
    it('never pings while offline', () => {
        expect(shouldPingLocation({ ...base, online: false })).toBe(false);
    });
    it('respects a denied permission and in-flight pings', () => {
        expect(shouldPingLocation({ ...base, permission: 'denied' })).toBe(false);
        expect(shouldPingLocation({ ...base, pinging: true })).toBe(false);
    });
    it('rate-limits active-delivery pings to the server allowance', () => {
        expect(shouldPingLocation({ ...base, lastPingAt: base.now - MIN_PING_GAP_MS })).toBe(true);
        expect(shouldPingLocation({ ...base, lastPingAt: base.now - MIN_PING_GAP_MS + 1 })).toBe(false);
    });
    it('rate-limits idle pings to the idle cadence', () => {
        const idle = { ...base, hasActiveDelivery: false };
        expect(shouldPingLocation({ ...idle, lastPingAt: idle.now - IDLE_PING_INTERVAL_MS })).toBe(true);
        expect(shouldPingLocation({ ...idle, lastPingAt: idle.now - IDLE_PING_INTERVAL_MS + 1 })).toBe(false);
        // A recent active ping still suppresses an idle ping sooner than 60s
        expect(shouldPingLocation({ ...idle, lastPingAt: idle.now - 5_000 })).toBe(false);
    });
    it('allows an undetermined permission to try (the OS may still prompt)', () => {
        expect(shouldPingLocation({ ...base, permission: 'undetermined' })).toBe(true);
    });
    it('picks cadence by delivery state', () => {
        expect(pingIntervalMs(true)).toBe(15_000);
        expect(pingIntervalMs(false)).toBe(IDLE_PING_INTERVAL_MS);
    });
});
//# sourceMappingURL=location-cadence.test.js.map