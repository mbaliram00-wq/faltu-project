import { describe, it, expect } from 'vitest';
import { EMERGENCY_NUMBER, mapsUrl, shareTripText, sosUrl } from './navigation-links.js';
describe('mapsUrl', () => {
    it('prefers coordinates and uses the platform scheme', () => {
        const target = { lat: 28.4595, lng: 77.0266, address: 'Tower B, Sector 44' };
        expect(mapsUrl(target, 'android')).toBe('geo:28.4595,77.0266?q=28.4595,77.0266(Tower%20B%2C%20Sector%2044)');
        expect(mapsUrl(target, 'ios')).toBe('maps://?daddr=28.4595,77.0266&q=Tower%20B%2C%20Sector%2044');
        expect(mapsUrl(target, 'web')).toBe('https://www.google.com/maps/dir/?api=1&destination=28.4595,77.0266');
    });
    it('falls back to geocoding the address when coords are missing', () => {
        expect(mapsUrl({ address: 'Tower B, Sector 44' }, 'android')).toBe('geo:0,0?q=Tower%20B%2C%20Sector%2044');
        expect(mapsUrl({ address: 'Tower B' }, 'ios')).toBe('maps://?q=Tower%20B');
        expect(mapsUrl({ address: 'Tower B' }, 'web')).toBe('https://www.google.com/maps/search/?api=1&query=Tower%20B');
    });
    it('returns null when there is nothing to navigate to', () => {
        expect(mapsUrl({}, 'android')).toBeNull();
        expect(mapsUrl({ address: '   ' }, 'ios')).toBeNull();
        expect(mapsUrl({ lat: NaN, lng: 77 }, 'web')).toBeNull();
    });
});
describe('safety links', () => {
    it('dials the emergency number', () => {
        expect(sosUrl()).toBe(`tel:${EMERGENCY_NUMBER}`);
        expect(sosUrl('100')).toBe('tel:100');
    });
    it('builds a shareable trip summary', () => {
        expect(shareTripText({ orderId: 'dc8ad8df-0000-0000-0000-000000000000', status: 'IN_TRANSIT', destination: 'Sector 44' })).toBe("I'm delivering order dc8ad8df to Sector 44 (in transit)");
        expect(shareTripText({ orderId: 'abcdefgh', status: 'PICKED_UP' })).toBe("I'm delivering order abcdefgh (picked up)");
    });
});
//# sourceMappingURL=navigation-links.test.js.map