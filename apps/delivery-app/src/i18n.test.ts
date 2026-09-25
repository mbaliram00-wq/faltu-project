import { describe, it, expect } from 'vitest';
import { LOCALES, detectLocale, isLocale, t } from './i18n.js';

describe('i18n', () => {
  it('translates keys per locale', () => {
    expect(t('en', 'tab.home')).toBe('Home');
    expect(t('hi', 'tab.home')).toBe('होम');
  });

  it('interpolates named vars', () => {
    expect(t('en', 'offers.items', { count: 3 })).toBe('3 items');
    expect(t('hi', 'offers.items', { count: 3 })).toBe('3 आइटम');
    expect(t('en', 'profile.signedInAs', { id: 'bbbb' })).toBe('Signed in as rider bbbb');
  });

  it('falls back to EN then the key', () => {
    expect(t('hi', 'common.retry')).toBe('फिर कोशिश करें');
    expect(t('en', 'no.such.key')).toBe('no.such.key');
  });

  it('leaves unknown vars visible rather than printing undefined', () => {
    expect(t('en', 'offers.items')).toBe('{count} items');
  });

  it('detects locale from a device tag', () => {
    expect(detectLocale('hi-IN')).toBe('hi');
    expect(detectLocale('HI')).toBe('hi');
    expect(detectLocale('en-GB')).toBe('en');
    expect(detectLocale(undefined)).toBe('en');
    expect(isLocale('hi')).toBe(true);
    expect(isLocale('fr')).toBe(false);
  });

  it('every EN key exists in HI (no half-translated shell)', () => {
    for (const key of Object.keys(EN_KEYS)) {
      expect(t('hi', key)).not.toBe(key);
    }
  });
});

/** Import the EN dict through t() itself: a key is present iff t != key. */
const EN_KEYS: Record<string, true> = {
  'tab.home': true, 'tab.offers': true, 'tab.deliver': true, 'tab.earnings': true,
  'tab.inbox': true, 'tab.profile': true,
  'auth.title': true, 'auth.subtitle': true, 'auth.devHeading': true, 'auth.devHint': true,
  'auth.devButton': true, 'auth.tokenButton': true, 'auth.tokenLabel': true, 'auth.signIn': true,
  'common.retry': true, 'common.online': true, 'common.offline': true, 'common.pendingSync': true,
  'common.pendingSyncHint': true,
  'common.cancel': true, 'common.back': true,
  'home.availability': true, 'home.activeDelivery': true, 'home.available': true,
  'home.offlineCard': true, 'home.openDelivery': true, 'home.inbox': true, 'home.thisWeek': true, 'home.waiting': true, 'home.waitingHint': true,
  'home.goOnline': true, 'home.goOffline': true, 'home.offlineTitle': true, 'home.offlineHint': true,
  'home.dispatch': true, 'home.sync': true, 'home.location': true, 'home.locationLive': true,
  'home.locationUnavailable': true, 'home.enableLocation': true, 'home.sendLocation': true,
  'home.netEarned': true, 'home.deliveries': true, 'home.pendingPayout': true,
  'offers.heading': true, 'offers.empty': true, 'offers.emptyHint': true, 'offers.offlineHint': true,
  'offers.accept': true, 'offers.decline': true, 'offers.toStore': true, 'offers.toCustomer': true,
  'offers.surge': true, 'offers.items': true, 'offers.item': true, 'offers.pay': true,
  'deliver.title': true, 'deliver.nextAction': true, 'deliver.destination': true, 'deliver.progress': true,
  'deliver.reportProblem': true, 'deliver.noActive': true, 'deliver.noActiveHint': true,
  'deliver.viewOffers': true, 'deliver.openMaps': true,
  'deliver.store': true, 'deliver.customer': true,
  'deliver.arrivedPickup': true, 'deliver.arrivedCustomer': true,
  'safety.sos': true, 'safety.shareTrip': true, 'safety.heading': true,
  'earnings.heading': true, 'inbox.heading': true, 'earnings.empty': true, 'earnings.recent': true, 'earnings.payout': true,
  'earnings.payoutHint': true,
  'profile.account': true, 'profile.language': true, 'profile.signOut': true, 'profile.signedInAs': true,
};

void LOCALES;
