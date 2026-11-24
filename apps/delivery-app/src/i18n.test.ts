import { describe, it, expect } from 'vitest';
import {
  LOCALES,
  detectLocale,
  dictionaryKeys,
  interpolationKeys,
  isLocale,
  t,
} from './i18n.js';

describe('rider i18n', () => {
  it('translates keys per locale', () => {
    expect(t('en', 'tab.home')).toBe('Home');
    expect(t('hi', 'tab.home')).toBe('होम');
  });

  it('interpolates named vars in both languages', () => {
    expect(t('en', 'offers.items', { count: 3 })).toBe('3 items');
    expect(t('hi', 'offers.items', { count: 3 })).toBe('3 आइटम');
    expect(t('en', 'profile.riderLabel', { id: 'bbbb' })).toBe('Rider bbbb…');
    expect(t('hi', 'common.orderLabel', { id: '1234' })).toBe('ऑर्डर 1234');
  });

  it('uses dedicated singular and plural offer-count messages', () => {
    expect(t('en', 'offers.viewCountOne', { count: 1 })).toBe('View 1 offer');
    expect(t('en', 'offers.viewCountMany', { count: 4 })).toBe('View 4 offers');
    expect(t('hi', 'offers.viewCountOne', { count: 1 })).toBe('1 ऑफ़र देखें');
    expect(t('hi', 'offers.viewCountMany', { count: 4 })).toBe('4 ऑफ़र देखें');
  });

  it('falls back to EN then the key', () => {
    expect(t('hi', 'common.retry')).toBe('फिर कोशिश करें');
    expect(t('en', 'no.such.key')).toBe('no.such.key');
  });

  it('leaves unknown vars visible rather than printing undefined', () => {
    expect(t('en', 'offers.items')).toBe('{count} items');
  });

  it('detects locale from a device tag and keeps Bhojpuri disabled pending review', () => {
    expect(detectLocale('hi-IN')).toBe('hi');
    expect(detectLocale('HI')).toBe('hi');
    expect(detectLocale('en-GB')).toBe('en');
    expect(detectLocale('bho-IN')).toBe('en');
    expect(detectLocale(undefined)).toBe('en');
    expect(isLocale('hi')).toBe(true);
    expect(isLocale('en')).toBe(true);
    expect(isLocale('bho')).toBe(false);
    expect(LOCALES).toEqual(['en', 'hi']);
  });

  it('has the same complete key set in EN and HI', () => {
    expect(dictionaryKeys('hi')).toEqual(dictionaryKeys('en'));
    expect(dictionaryKeys('en').length).toBeGreaterThan(250);
  });

  it('does not introduce interpolation tokens absent from the English source', () => {
    for (const key of dictionaryKeys('en')) {
      const englishTokens = new Set(interpolationKeys('en', key));
      for (const token of interpolationKeys('hi', key)) {
        expect(englishTokens.has(token), key + ' introduces an unknown Hindi interpolation token').toBe(true);
      }
    }
  });

  it('translates the sensitive rider recovery and accessibility copy', () => {
    expect(t('hi', 'common.back')).toBe('वापस');
    expect(t('hi', 'common.retryHint')).toContain('फिर से');
    expect(t('hi', 'profile.loading')).toContain('लोड');
    expect(t('hi', 'profile.loadFailed')).toContain('लोड');
    expect(t('hi', 'earnings.gross')).toContain('कमाई');
    expect(t('en', 'earnings.settled')).toBe('Settled');
    expect(t('hi', 'earnings.settled')).toBe('सेटल हो गया');
    expect(t('hi', 'earnings.lastSettled')).toContain('भुगतान');
    expect(t('hi', 'cod.collectDueHint')).toContain('भुगतान');
    expect(t('hi', 'verify.completeHint')).toContain('ग्राहक');
    expect(t('hi', 'home.locationHint')).toContain('अनुमति');
    expect(t('hi', 'profile.bhojpuriHint')).toContain('उपलब्ध नहीं');
    expect(t('en', 'safety.contactCustomer')).toBe('Call customer');
    expect(t('hi', 'safety.contactCustomer')).toBe('ग्राहक को कॉल करें');
    expect(t('hi', 'safety.contactCustomerUnavailable')).toContain('उपलब्ध नहीं');
    expect(t('hi', 'safety.contactCustomerUnavailableHint')).toContain('मंज़ूरी');
    expect(t('hi', 'safety.contactCustomerHint')).toContain('असली नंबर');
    expect(t('hi', 'verify.photoUpload')).toBe('फ़ोटो अपलोड करें');
    expect(t('hi', 'offerState.new')).toBe('नया');
    expect(t('hi', 'orderStatus.inTransit')).toBe('रास्ते में');
    expect(t('hi', 'timeline.arrivedCustomer')).toBe('ग्राहक के पास पहुँच गए');
    expect(t('hi', 'failedReason.customerUnavailable')).toBe('ग्राहक उपलब्ध नहीं');
  });
});

/** Import the EN dict through t() itself: a key is present iff t != key. */
const EN_KEYS: Record<string, true> = {
  'tab.home': true, 'tab.offers': true, 'tab.earnings': true, 'tab.profile': true,
  'auth.title': true, 'auth.subtitle': true, 'auth.devHeading': true, 'auth.devHint': true,
  'auth.devButton': true, 'auth.tokenButton': true, 'auth.tokenLabel': true, 'auth.signIn': true,
  'auth.mintHint': true,
  'auth.hideToken': true, 'auth.pasteToken': true,
  'auth.phoneHeading': true, 'auth.phoneHint': true, 'auth.phoneLabel': true,
  'auth.otpLabel': true, 'auth.otpPlaceholder': true, 'auth.sendOtp': true,
  'auth.verifySignIn': true, 'auth.changeNumber': true, 'auth.resend': true, 'auth.resendIn': true, 'auth.invalidPhone': true,
  'auth.otpSent': true, 'auth.otpNeeded': true, 'auth.sendFailed': true, 'auth.failed': true,
  'auth.requestHint': true, 'auth.verifyHint': true,
  'common.retry': true, 'common.online': true, 'common.offline': true, 'common.pendingSync': true,
  'common.pendingSyncHint': true, 'common.cancel': true, 'common.close': true,
  'home.availability': true, 'home.activeDelivery': true, 'home.available': true,
  'home.offlineCard': true, 'home.openDelivery': true, 'home.inbox': true, 'home.thisWeek': true,
  'home.waiting': true, 'home.waitingHint': true,
  'home.goOnline': true, 'home.goOffline': true, 'home.offlineTitle': true, 'home.offlineHint': true,
  'home.dispatch': true, 'home.sync': true, 'home.location': true, 'home.enableLocation': true, 'home.sendLocation': true,
  'home.openDeviceSettings': true, 'home.openDeviceSettingsHint': true,
  'home.netEarned': true, 'home.deliveries': true, 'home.pendingPayout': true,
  'home.settlementPending': true, 'home.settlementPendingHint': true,
  'offers.heading': true, 'offers.empty': true, 'offers.emptyHint': true, 'offers.offlineHint': true,
  'offers.accept': true, 'offers.decline': true, 'offers.toStore': true, 'offers.toCustomer': true,
  'offers.surge': true, 'offers.items': true, 'offers.item': true, 'offers.pay': true,
  'offers.viewCount': true, 'offers.newAnnouncement': true,
  'deliver.title': true, 'deliver.nextAction': true, 'deliver.destination': true, 'deliver.progress': true,
  'deliver.reportProblem': true, 'deliver.noActive': true, 'deliver.noActiveHint': true,
  'deliver.viewOffers': true, 'deliver.openMaps': true,
  'deliver.store': true, 'deliver.customer': true,
  'pickup.handoverCodeLabel': true, 'pickup.handoverCodePlaceholder': true, 'pickup.handoverCodeHint': true,
  'deliver.eta': true, 'deliver.noAddress': true, 'deliver.note': true,
  'deliver.stepCompleted': true, 'deliver.stepCurrent': true, 'deliver.stepPending': true,
  'bg.heading': true, 'bg.onHint': true, 'bg.offHint': true, 'bg.enabled': true,
  'bg.enable': true, 'bg.enableHint': true,
  'safety.sos': true, 'safety.shareTrip': true, 'safety.heading': true,
  'safety.contactCustomer': true, 'safety.contactCustomerUnavailable': true,
  'safety.contactCustomerUnavailableHint': true, 'safety.contactCustomerHint': true,
  'earnings.heading': true, 'inbox.heading': true, 'inbox.markAllRead': true,
  'inbox.empty': true, 'inbox.emptyHint': true,
  'earnings.empty': true, 'earnings.recent': true, 'earnings.payout': true,
  'earnings.settled': true, 'earnings.payoutHint': true, 'earnings.noHistory': true, 'earnings.noHistoryHint': true,
  'earnings.orderLabel': true, 'earnings.orderValue': true,
  'profile.account': true, 'profile.language': true, 'profile.signOut': true,
  'profile.riderInitials': true, 'profile.riderLabel': true, 'profile.riderId': true,
  'profile.availability': true, 'profile.availabilitySync': true, 'profile.location': true,
  'profile.realtime': true, 'profile.dispatchState': true, 'profile.unread': true,
  'profile.pendingSync': true, 'profile.session': true, 'profile.receiveOffers': true,
  'profile.english': true, 'profile.hindi': true, 'profile.bhojpuri': true,
  'profile.statusOnline': true, 'profile.statusOffline': true, 'profile.fallbackName': true, 'profile.statusGpsOff': true,
  'profile.statusLocationDenied': true, 'profile.statusLocationUnusable': true,
  'profile.manageAvailability': true, 'profile.manageAvailabilityHint': true,
  'profile.editProfile': true, 'profile.editName': true, 'profile.editEmail': true,
  'profile.editNamePlaceholder': true, 'profile.editEmailPlaceholder': true,
  'profile.save': true, 'profile.cancel': true, 'profile.nameHint': true, 'profile.emailHint': true,
  'profile.personalInfo': true, 'profile.mobile': true, 'profile.email': true,
  'profile.accountInfo': true, 'profile.accountInfoHint': true,
  'profile.earnings': true, 'profile.earningsHint': true,
  'profile.payoutSettings': true, 'profile.codSettlement': true,
  'profile.notifications': true, 'profile.pushNotifications': true,
  'profile.smsNotifications': true, 'profile.emailNotifications': true,
  'profile.quietHours': true, 'profile.quietHoursHint': true,
  'profile.osPermission': true, 'profile.osPermissionGranted': true,
  'profile.osPermissionDenied': true, 'profile.osPermissionHint': true,
  'profile.openSettings': true, 'profile.preferencesSaved': true, 'profile.preferencesFailed': true,
  'profile.helpCentre': true, 'profile.reportIssue': true,
  'profile.earningsSupport': true, 'profile.accountSupport': true,
  'profile.supportHistory': true, 'profile.safety': true, 'profile.safetyHint': true,
  'profile.safetyUnavailable': true,
  'profile.appVersion': true, 'profile.privacy': true, 'profile.terms': true,
  'profile.signOutConfirm': true, 'profile.signOutConfirmHint': true,
  'profile.signOutFailed': true, 'profile.signOutSuccess': true,
  'profile.sessionExpired': true, 'profile.retry': true, 'profile.offlineHint': true,
  'profile.loadFailed': true, 'profile.notAvailable': true,
  'support.heading': true, 'support.title': true, 'support.titleHint': true,
  'support.subjectPlaceholder': true, 'support.messagePlaceholder': true,
  'support.send': true, 'support.empty': true, 'support.emptyHint': true,
  'support.open': true, 'support.resolved': true, 'support.closed': true,
  'support.linkOrder': true,
  'socket.liveOn': true, 'socket.connecting': true, 'socket.liveOff': true,
  'phase.assigned': true, 'phase.goingToPickup': true, 'phase.atPickup': true,
  'phase.toCustomer': true, 'phase.atCustomer': true, 'phase.problem': true, 'phase.complete': true,
  'cod.heading': true, 'cod.collect': true, 'cod.collected': true, 'cod.outstanding': true,
  'cod.done': true, 'cod.tenderMethod': true, 'cod.cash': true, 'cod.upi': true,
  'cod.upiNote': true, 'cod.pendingRetryHint': true, 'cod.retryAmount': true,
  'cod.pendingAmountLocked': true, 'cod.pendingTitle': true, 'cod.pendingSafe': true,
  'cod.pendingNext': true, 'cod.recordTenderHint': true, 'cod.differentAmount': true,
  'cod.amountPlaceholder': true, 'cod.recordAmount': true, 'cod.paymentFailed': true,
  'verify.heading': true, 'verify.hint': true, 'verify.devCode': true,
  'verify.requestCode': true, 'verify.customerCode': true, 'verify.codePlaceholder': true,
  'verify.complete': true, 'verify.codeSent': true, 'verify.promptAction': true,
  'verify.noCode': true, 'verify.completeWithout': true, 'verify.confirmTitle': true,
  'verify.confirmMessage': true, 'verify.confirmYes': true,
  'report.heading': true,
  'app.loading': true, 'ui.working': true, 'ui.retry': true,
};

void LOCALES;


