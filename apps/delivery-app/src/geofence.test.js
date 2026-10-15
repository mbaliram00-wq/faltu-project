import { describe, it, expect } from 'vitest';
import { ARRIVAL_RADIUS_M, haversineMeters, isWithinArrivalRadius } from './geofence.js';
const STORE = { lat: 28.4595, lng: 77.0266 };
describe('haversineMeters', () => {
    it('is zero for the same point', () => {
        expect(haversineMeters(STORE, STORE)).toBe(0);
    });
    it('matches a known short distance (~111m per 0.001 lat)', () => {
        const d = haversineMeters(STORE, { lat: STORE.lat + 0.001, lng: STORE.lng });
        expect(d).toBeGreaterThan(100);
        expect(d).toBeLessThan(120);
    });
});
describe('isWithinArrivalRadius', () => {
    it('true inside the fence', () => {
        expect(isWithinArrivalRadius({ lat: STORE.lat + 0.0005, lng: STORE.lng }, STORE)).toBe(true);
    });
    it('false outside the fence', () => {
        expect(isWithinArrivalRadius({ lat: STORE.lat + 0.01, lng: STORE.lng }, STORE)).toBe(false);
    });
    it('honours a custom radius', () => {
        const far = { lat: STORE.lat + 0.01, lng: STORE.lng };
        expect(isWithinArrivalRadius(far, STORE, 2_000)).toBe(true);
        expect(ARRIVAL_RADIUS_M).toBe(150);
    });
    it('never fires on missing or invalid fixes', () => {
        expect(isWithinArrivalRadius(null, STORE)).toBe(false);
        expect(isWithinArrivalRadius(STORE, null)).toBe(false);
        expect(isWithinArrivalRadius({ lat: NaN, lng: 77 }, STORE)).toBe(false);
        expect(isWithinArrivalRadius(STORE, { lat: 0, lng: NaN })).toBe(false);
    });
});
//# sourceMappingURL=geofence.test.js.map