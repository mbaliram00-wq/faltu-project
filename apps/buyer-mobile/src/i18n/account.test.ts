// @vitest-environment node
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { DICTS, LOCALES, t } from './account';
import { formatGeocode } from '../utils/addressDisplay';

describe('account i18n', () => {
  it('keeps Maestro English anchors', () => {
    expect(t('en', 'profile.account')).toBe('Account');
    expect(t('en', 'addr.add')).toBe('Add Address');
    expect(t('en', 'addr.line1')).toBe('Address line 1');
    expect(t('en', 'addr.gps')).toBe('Use current location');
    expect(t('en', 'addr.pinForAddress')).toBe('Pin this address with current location');
    expect(t('hi', 'addr.locality')).toBe('गाँव / टोला / मोहल्ला');
    expect(t('bho', 'addr.block')).toBe('प्रखंड / कस्बा');
    expect(t('en', 'addr.useMapPin')).toBe('Use this pin');
    expect(t('hi', 'addr.adjustPin')).toBe('मैप पर पिन ठीक करें');
    expect(t('bho', 'addr.pinAdjusted')).toBe('डिलीवरी पिन अपडेट हो गइल');
    expect(t('en', 'addr.removeTitle')).toBe('Remove address?');
    expect(t('en', 'addr.remove')).toBe('Remove');
    expect(t('hi', 'checkout.deliverTo')).toBe('यहाँ डिलीवरी करें');
    expect(t('bho', 'privacy.retry')).toBe('फेर कोशिश करीं');
    expect(t('en', 'edit.phoneNote')).toBe('Phone changes need OTP verification.');
    expect(t('en', 'settings.appearance')).toBe('Appearance');
    expect(t('en', 'settings.logoutBody')).toBe(
      'You will need to sign in again to order. Your cart and saved addresses stay on this device.',
    );
    expect(t('en', 'auth.legal')).toBe('By continuing, you agree to our Terms of Service and Privacy Policy.');
    expect(t('en', 'auth.resendInSeconds')).toContain('{seconds}');
    for (const locale of LOCALES) {
      expect(t(locale, 'auth.legal')).not.toContain('auth.legal');
      expect(t(locale, 'auth.resendInSeconds')).toContain('{seconds}');
    }
    expect(t('hi', 'auth.legal')).not.toBe(t('en', 'auth.legal'));
    expect(t('bho', 'auth.resendInSeconds')).not.toBe(t('en', 'auth.resendInSeconds'));
    expect(t('en', 'service.searchFood')).toBe('Search dishes and cuisines…');
    expect(t('hi', 'home.searchWhatNeed')).toBe('आज आपको क्या चाहिए?');
    expect(t('bho', 'home.searchWhatNeed')).toBe('आज रउरा का चाहीं?');
    expect(t('hi', 'search.voiceErrorMic')).not.toBe(t('en', 'search.voiceErrorMic'));
    expect(t('bho', 'search.reviewTranscript')).toContain('{text}');
    expect(t('en', 'cart.stockUnknown')).toContain('checkout');
    expect(t('hi', 'cart.stockUnknown')).toContain('चेकआउट');
    expect(t('bho', 'cart.stockUnknown')).toContain('चेकआउट');
    expect(t('en', 'checkout.waitingTotal')).toBe('Total not ready');
    for (const locale of LOCALES) {
      expect(DICTS[locale]['checkout.payment.cash']).toBeTruthy();
      expect(DICTS[locale]['checkout.payment.upiWarning']).toBeTruthy();
      expect(DICTS[locale]['checkout.payment.upiOpenFailed']).toBeTruthy();
      for (const key of ['checkout.payment.continueUpi', 'checkout.payment.placeCash']) {
        expect(t(locale, key).split('{amount}')).toHaveLength(2);
      }
    }
    expect(t('hi', 'checkout.payment.upiWarning')).not.toBe(t('en', 'checkout.payment.upiWarning'));
    expect(t('bho', 'checkout.payment.upiOpenFailed')).not.toBe(t('en', 'checkout.payment.upiOpenFailed'));
    expect(t('hi', 'checkout.checkingAddress')).toContain('डिलीवरी');
    expect(t('bho', 'checkout.quoteExpired')).toContain('भुगतान');
    expect(t('en', 'orders.emptyTitle')).toBe('No orders yet');
    expect(t('hi', 'orders.track')).toBe('ट्रैक करें');
    expect(t('bho', 'tracking.liveUnavailable')).toContain('लाइव अपडेट');
    expect(t('hi', 'product.notDeliverable')).toContain('डिलीवरी');
    expect(t('bho', 'detail.searchMenu')).toContain('मेन्यू');
    expect(t('hi', 'offers.apply')).toContain('चेकआउट');
    expect(t('bho', 'returns.reasons.damaged')).toContain('खराब');
    expect(t('hi', 'cart.title')).toBe('कार्ट ({count})');
    expect(t('en', 'favorites.emptyTitle')).toBe('Nothing saved yet');
    expect(t('hi', 'favorites.addAll')).toBe('सभी जोड़ें');
    expect(t('bho', 'favorites.remove')).toBe('हटाईं');
    expect(t('en', 'notifications.emptyTitle')).toBe('No notifications yet');
    expect(t('hi', 'notificationSettings.permissionIntro')).toContain('ऑपरेटिंग सिस्टम');
    expect(t('bho', 'notificationSettings.quietHours')).toBe('शांत समय');
    expect(t('en', 'cart.maxPerItem')).toBe('Maximum 99 per item');
    expect(t('hi', 'orders.cancelledRefund')).toContain('रिफंड');
    expect(t('bho', 'returns.reasonPrompt')).toContain('कारण');
    expect(t('hi', 'status.PAYMENT_CONFIRMED')).toBe('भुगतान मिल गया');
    expect(t('bho', 'tracking.progressInProgress')).toBe('चल रहल बा');
    expect(t('hi', 'tracking.vehicleScooter')).toBe('स्कूटर');
    expect(t('en', 'liveOrderStrip.runningLate')).toBe('Running late');
    expect(t('bho', 'liveOrderStrip.waitingStore')).toContain('स्टोर');
    expect(t('hi', 'edit.phone')).toBe('फ़ोन');
    expect(t('bho', 'orders.returnReference')).toContain('{status}');
    expect(t('hi', 'tracking.distanceAway')).toContain('{distance}');
    expect(t('hi', 'category.title')).toBe('श्रेणी के अनुसार खरीदें');
    expect(t('bho', 'orderSuccess.title')).toBe('ऑर्डर दे दिहल गइल');
    expect(t('hi', 'addr.locationUnavailable')).toContain('GPS');
    expect(t('bho', 'edit.invalidEmail')).toContain('ईमेल');
    expect(t('hi', 'settings.themeLight')).toBe('लाइट');
    expect(t('bho', 'settings.languageSuffix')).toBe('भाषा');
    expect(t('hi', 'filters.priceHighLow')).toContain('अधिक');
    expect(t('en', 'filters.underAmount')).toContain('{amount}');
    expect(t('en', 'search.deliveryAvailable')).toContain('available');
    expect(t('hi', 'search.deliveryUnavailable')).toContain('उपलब्ध');
    expect(t('bho', 'search.deliveryChecking')).toContain('जाँचल');
    expect(t('hi', 'search.deliveryUnknown')).toContain('पुष्टि');
    expect(t('bho', 'search.deliverySetAddress')).toContain('पता');

  });

  it('falls back to English, never the key', () => {
    expect(t('bho', 'settings.appearance')).not.toBe('settings.appearance');
    expect(t('hi', 'missing.key')).toBe('missing.key');
  });

  it('keeps each source dictionary free of duplicate keys', () => {
    const source = readFileSync(path.join(import.meta.dirname, './account.ts'), 'utf8');
    const lines = source.split('\\n');
    const keysFor = (name: 'EN' | 'HI' | 'BHO', end: string) => {
      const start = lines.findIndex((line) => line.startsWith(`const ${name}:`));
      const finish = lines.findIndex((line, index) => index > start && line.startsWith(end));
      return lines.slice(start + 1, finish).map((line) => line.match(/^\\s*['"]([^'"]+)['"]\\s*:/)?.[1]).filter(Boolean) as string[];
    };
    for (const [name, keys] of [
      ['EN', keysFor('EN', 'const HI:')],
      ['HI', keysFor('HI', 'const BHO:')],
      ['BHO', keysFor('BHO', 'export const DICTS')],
    ] as const) {
      expect(new Set(keys).size, name).toBe(keys.length);
    }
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
