import { describe, expect, it } from 'vitest';
import { DICTS, LOCALES, t } from './account';
import { formatGeocode } from '../utils/addressDisplay';

describe('account i18n', () => {
  it('keeps Maestro English anchors', () => {
    expect(t('en', 'profile.account')).toBe('Account');
    expect(t('en', 'addr.add')).toBe('Add Address');
    expect(t('en', 'addr.line1')).toBe('Address line 1');
    expect(t('en', 'addr.gps')).toBe('Use current location');
    expect(t('en', 'addr.pinHelp')).toContain('not looked up or geocoded');
    expect(t('hi', 'addr.pinHelp')).toContain('नक्शे पर खोजा नहीं जाता');
    expect(t('bho', 'addr.pinHelp')).toContain('नक्शा पर खोजल ना जाला');
    expect(t('en', 'addr.removeTitle')).toBe('Remove address?');
    expect(t('en', 'addr.remove')).toBe('Remove');
    expect(t('hi', 'checkout.deliverTo')).toBe('यहाँ डिलीवरी करें');
    expect(t('bho', 'privacy.retry')).toBe('फेर कोशिश करीं');
    expect(t('en', 'edit.phoneNote')).toBe('Phone changes need OTP verification.');
    expect(t('en', 'settings.appearance')).toBe('Appearance');
    expect(t('en', 'settings.logoutBody')).toBe(
      'You will need to sign in again to order. Your cart and saved addresses stay on this device.',
    );
  });

  it('falls back to English, never the key', () => {
    expect(t('bho', 'settings.appearance')).not.toBe('settings.appearance');
    expect(t('hi', 'missing.key')).toBe('missing.key');
  });

  it('keeps every locale on the same key set', () => {
    const enKeys = Object.keys(DICTS.en).sort();
    for (const locale of LOCALES) {
      expect(Object.keys(DICTS[locale]).sort(), locale).toEqual(enKeys);
    }
  });
});

describe('formatGeocode', () => {
  it('joins device geocode parts and drops coordinates', () => {
    expect(formatGeocode({ street: 'Sector 14', city: 'Gurgaon', region: 'Haryana' })).toBe(
      'Sector 14, Gurgaon, Haryana',
    );
    expect(formatGeocode(null)).toBeNull();
    expect(formatGeocode({ street: 'Sector 14', name: 'Sector 14', city: 'Gurgaon' })).toBe(
      'Sector 14, Gurgaon',
    );
  });
});
