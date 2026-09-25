/**
 * Minimal rider-app i18n (EN + HI). No dependency: a flat dictionary, ICU-free
 * `{name}` interpolation, and a device-tag detector. Default locale is EN so
 * existing copy/assertions stay stable; Hindi is the primary India field locale.
 */

export const LOCALES = ['en', 'hi'] as const;
export type Locale = (typeof LOCALES)[number];

type Dict = Record<string, string>;

const EN: Dict = {
  'tab.home': 'Home',
  'tab.offers': 'Offers',
  'tab.deliver': 'Deliver',
  'tab.earnings': 'Earnings',
  'tab.inbox': 'Inbox',
  'tab.profile': 'Profile',

  'auth.title': 'Faltu Rider',
  'auth.subtitle': 'Delivery console — sign in to start taking deliveries.',
  'auth.devHeading': 'DEV SIGN IN',
  'auth.devHint': 'Mints a rider token from the local monolith. Needs `AUTH_DEV_LOGIN=1`; disabled in production.',
  'auth.devButton': 'Sign in as seed rider',
  'auth.tokenButton': 'Use a rider token instead',
  'auth.tokenLabel': 'Rider token',
  'auth.signIn': 'Sign in',

  'common.retry': 'Retry',
  'common.online': 'Online',
  'common.offline': 'Offline',
  'common.pendingSync': 'Pending sync',
  'common.pendingSyncHint': "Actions replay automatically when you're back online.",
  'common.cancel': 'Cancel',
  'common.back': 'Back',

  'home.availability': 'AVAILABILITY',
  'home.activeDelivery': 'ACTIVE DELIVERY',
  'home.available': 'AVAILABLE',
  'home.offlineCard': 'OFFLINE',
  'home.openDelivery': 'Open delivery',
  'home.inbox': 'Inbox',
  'home.thisWeek': 'THIS WEEK',
  'home.waiting': 'Waiting for offers',
  'home.waitingHint': 'Stay available — new delivery offers appear here.',
  'home.goOnline': 'Go online',
  'home.goOffline': 'Go offline',
  'home.offlineTitle': 'You are offline',
  'home.offlineHint': 'Go online to receive delivery offers.',
  'home.dispatch': 'Dispatch',
  'home.sync': 'Sync',
  'home.location': 'Location',
  'home.locationLive': 'Location live',
  'home.locationUnavailable': 'Location unavailable',
  'home.enableLocation': 'Enable location',
  'home.sendLocation': 'Send location',
  'home.netEarned': 'Net earned',
  'home.deliveries': 'Deliveries',
  'home.pendingPayout': 'Pending payout',

  'offers.heading': 'OFFERS',
  'offers.empty': 'No offers right now',
  'offers.emptyHint': 'New delivery requests appear here.',
  'offers.offlineHint': 'Offers are only sent to riders who are online.',
  'offers.accept': 'Accept',
  'offers.decline': 'Decline',
  'offers.toStore': 'To store',
  'offers.toCustomer': 'To customer',
  'offers.surge': 'Surge',
  'offers.items': '{count} items',
  'offers.item': '{count} item',
  'offers.pay': 'Order value',

  'deliver.title': 'Active delivery',
  'deliver.nextAction': 'NEXT ACTION',
  'deliver.destination': 'DESTINATION',
  'deliver.progress': 'PROGRESS',
  'deliver.reportProblem': 'Report a problem',
  'deliver.noActive': 'No active delivery',
  'deliver.noActiveHint': 'Accept an offer to start delivering.',
  'deliver.viewOffers': 'View offers',
  'deliver.openMaps': 'Open in Maps',
  'deliver.store': 'Store',
  'deliver.customer': 'Customer',
  'deliver.arrivedPickup': 'Arrived at pickup',
  'deliver.arrivedCustomer': 'Arrived at customer',

  'safety.sos': 'SOS',
  'safety.shareTrip': 'Share trip',
  'safety.heading': 'SAFETY',

  'earnings.heading': 'EARNINGS',
  'inbox.heading': 'Notifications',
  'earnings.empty': 'No settled earnings yet. Payouts are settled weekly.',
  'earnings.recent': 'RECENT DELIVERIES',
  'earnings.payout': 'PAYOUT',
  'earnings.payoutHint': 'Payouts are settled weekly and released by operations.',

  'profile.account': 'ACCOUNT',
  'profile.language': 'Language',
  'profile.signOut': 'Sign out',
  'profile.signedInAs': 'Signed in as rider {id}',
};

const HI: Dict = {
  'tab.home': 'होम',
  'tab.offers': 'ऑफ़र',
  'tab.deliver': 'डिलीवरी',
  'tab.earnings': 'कमाई',
  'tab.inbox': 'इनबॉक्स',
  'tab.profile': 'प्रोफ़ाइल',

  'auth.title': 'फालतू राइडर',
  'auth.subtitle': 'डिलीवरी कंसोल — डिलीवरी शुरू करने के लिए साइन इन करें।',
  'auth.devHeading': 'डेव साइन इन',
  'auth.devHint': 'लोकल मोनोलिथ से राइडर टोकन बनाता है। `AUTH_DEV_LOGIN=1` चाहिए; प्रोडक्शन में बंद।',
  'auth.devButton': 'सीड राइडर से साइन इन करें',
  'auth.tokenButton': 'राइडर टोकन इस्तेमाल करें',
  'auth.tokenLabel': 'राइडर टोकन',
  'auth.signIn': 'साइन इन',

  'common.retry': 'फिर कोशिश करें',
  'common.online': 'ऑनलाइन',
  'common.offline': 'ऑफ़लाइन',
  'common.pendingSync': 'सिंक बाकी',
  'common.pendingSyncHint': 'ऑनलाइन आते ही कार्य अपने आप भेजे जाएँगे।',
  'common.cancel': 'रद्द करें',
  'common.back': 'वापस',

  'home.availability': 'उपलब्धता',
  'home.activeDelivery': 'सक्रिय डिलीवरी',
  'home.available': 'उपलब्ध',
  'home.offlineCard': 'ऑफ़लाइन',
  'home.openDelivery': 'डिलीवरी खोलें',
  'home.inbox': 'इनबॉक्स',
  'home.thisWeek': 'इस हफ़्ते',
  'home.waiting': 'ऑफ़र का इंतज़ार',
  'home.waitingHint': 'ऑनलाइन रहें — नए ऑफ़र यहाँ दिखेंगे।',
  'home.goOnline': 'ऑनलाइन जाएँ',
  'home.goOffline': 'ऑफ़लाइन जाएँ',
  'home.offlineTitle': 'आप ऑफ़लाइन हैं',
  'home.offlineHint': 'ऑफ़र पाने के लिए ऑनलाइन जाएँ।',
  'home.dispatch': 'डिस्पैच',
  'home.sync': 'सिंक',
  'home.location': 'लोकेशन',
  'home.locationLive': 'लोकेशन लाइव',
  'home.locationUnavailable': 'लोकेशन उपलब्ध नहीं',
  'home.enableLocation': 'लोकेशन चालू करें',
  'home.sendLocation': 'लोकेशन भेजें',
  'home.netEarned': 'कुल कमाई',
  'home.deliveries': 'डिलीवरी',
  'home.pendingPayout': 'बाकी भुगतान',

  'offers.heading': 'ऑफ़र',
  'offers.empty': 'अभी कोई ऑफ़र नहीं',
  'offers.emptyHint': 'नई डिलीवरी रिक्वेस्ट यहाँ दिखेंगी।',
  'offers.offlineHint': 'ऑफ़र सिर्फ़ ऑनलाइन राइडर्स को मिलते हैं।',
  'offers.accept': 'स्वीकारें',
  'offers.decline': 'अस्वीकारें',
  'offers.toStore': 'स्टोर तक',
  'offers.toCustomer': 'ग्राहक तक',
  'offers.surge': 'सर्ज',
  'offers.items': '{count} आइटम',
  'offers.item': '{count} आइटम',
  'offers.pay': 'ऑर्डर मूल्य',

  'deliver.title': 'सक्रिय डिलीवरी',
  'deliver.nextAction': 'अगला कदम',
  'deliver.destination': 'पता',
  'deliver.progress': 'प्रगति',
  'deliver.reportProblem': 'समस्या बताएँ',
  'deliver.noActive': 'कोई डिलीवरी नहीं',
  'deliver.noActiveHint': 'डिलीवरी शुरू करने के लिए ऑफ़र स्वीकारें।',
  'deliver.viewOffers': 'ऑफ़र देखें',
  'deliver.openMaps': 'मैप में खोलें',
  'deliver.store': 'स्टोर',
  'deliver.customer': 'ग्राहक',
  'deliver.arrivedPickup': 'पिकअप पर पहुँचे',
  'deliver.arrivedCustomer': 'ग्राहक के पास पहुँचे',

  'safety.sos': 'SOS',
  'safety.shareTrip': 'ट्रिप शेयर करें',
  'safety.heading': 'सुरक्षा',

  'earnings.heading': 'कमाई',
  'inbox.heading': 'सूचनाएँ',
  'earnings.empty': 'अभी कोई भुगतान तय नहीं। भुगतान हर हफ़्ते होता है।',
  'earnings.recent': 'हाल की डिलीवरी',
  'earnings.payout': 'भुगतान',
  'earnings.payoutHint': 'भुगतान हर हफ़्ते ऑपरेशंस द्वारा जारी किया जाता है।',

  'profile.account': 'खाता',
  'profile.language': 'भाषा',
  'profile.signOut': 'साइन आउट',
  'profile.signedInAs': 'राइडर {id} के रूप में साइन इन',
};

const DICTS: Record<Locale, Dict> = { en: EN, hi: HI };

/** Device language tag → supported locale (unknown → en). */
export function detectLocale(tag: string | null | undefined): Locale {
  const lower = (tag ?? '').toLowerCase();
  if (lower.startsWith('hi')) return 'hi';
  return 'en';
}

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

/** Translate a key with `{name}` interpolation; falls back to EN then the key. */
export function t(locale: Locale, key: string, vars?: Record<string, string | number>): string {
  const template = DICTS[locale][key] ?? EN[key] ?? key;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) =>
    vars[name] === undefined ? `{${name}}` : String(vars[name]),
  );
}
