import { describe, it, expect } from 'vitest';
import { maskPhone, riderDisplayName, shortId, riderInitials, availabilitySummary, } from './profile-utils.js';
const t = (key) => key;
describe('maskPhone', () => {
    it('masks an Indian mobile number keeping last 2 digits', () => {
        expect(maskPhone('+919876543210')).toBe('+••••••••••10');
    });
    it('handles numbers without country code', () => {
        expect(maskPhone('9876543210')).toBe('••••••••10');
    });
    it('returns empty for null/undefined/empty', () => {
        expect(maskPhone(null)).toBe('');
        expect(maskPhone(undefined)).toBe('');
        expect(maskPhone('')).toBe('');
    });
    it('returns •••• for very short input', () => {
        expect(maskPhone('12')).toBe('••••');
    });
});
describe('riderDisplayName', () => {
    it('prefers the verified display name', () => {
        expect(riderDisplayName('Ravi Kumar', 'abc123', 'Rider')).toBe('Ravi Kumar');
    });
    it('trims whitespace from name', () => {
        expect(riderDisplayName('  Ravi  ', 'abc123', 'Rider')).toBe('Ravi');
    });
    it('falls back to Rider + short id when name missing', () => {
        expect(riderDisplayName(null, 'abcd1234efgh', 'Rider')).toBe('Rider abcd1234');
    });
    it('uses bare fallback when both missing', () => {
        expect(riderDisplayName('', '', 'Rider')).toBe('Rider');
    });
});
describe('shortId', () => {
    it('truncates long ids to 8 chars', () => {
        expect(shortId('abcd1234efgh5678')).toBe('abcd1234');
    });
    it('returns short ids as-is', () => {
        expect(shortId('abc123')).toBe('abc123');
    });
    it('handles empty', () => {
        expect(shortId('')).toBe('');
    });
});
describe('riderInitials', () => {
    it('takes first letters of first two words', () => {
        expect(riderInitials('Ravi Kumar')).toBe('RK');
    });
    it('handles single-word names', () => {
        expect(riderInitials('Ravi')).toBe('RA');
    });
    it('falls back to FR for missing name', () => {
        expect(riderInitials(null)).toBe('FR');
        expect(riderInitials('')).toBe('FR');
        expect(riderInitials('   ')).toBe('FR');
    });
});
describe('availabilitySummary', () => {
    const base = {
        online: false,
        confirmedOnline: null,
        locationUsable: true,
        locationPermission: 'granted',
        gpsEnabled: true,
        t,
    };
    it('reports online when confirmed online', () => {
        const s = availabilitySummary({ ...base, online: true, confirmedOnline: true });
        expect(s.label).toBe('profile.statusOnline');
        expect(s.tone).toBe('success');
        expect(s.needsAttention).toBe(false);
    });
    it('reports offline when not online', () => {
        const s = availabilitySummary(base);
        expect(s.label).toBe('profile.statusOffline');
        expect(s.tone).toBe('muted');
        expect(s.needsAttention).toBe(false);
    });
    it('flags GPS off as needing attention', () => {
        const s = availabilitySummary({ ...base, gpsEnabled: false });
        expect(s.label).toBe('profile.statusGpsOff');
        expect(s.tone).toBe('warning');
        expect(s.needsAttention).toBe(true);
    });
    it('flags denied location permission as needing attention', () => {
        const s = availabilitySummary({ ...base, locationPermission: 'undetermined' });
        expect(s.label).toBe('profile.statusLocationDenied');
        expect(s.needsAttention).toBe(true);
    });
    it('flags unusable location as needing attention', () => {
        const s = availabilitySummary({ ...base, locationUsable: false });
        expect(s.label).toBe('profile.statusLocationUnusable');
        expect(s.needsAttention).toBe(true);
    });
});
//# sourceMappingURL=profile-utils.test.js.map