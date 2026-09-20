/**
 * KDS UI strings (en / hi). Kitchen staff are not all English-first, and
 * translated labels are longer — every screen must lay out from the string,
 * never from a hardcoded width assumption.
 *
 * Dynamic values (order ids, dish names, times) are data, not strings, and are
 * not translated here.
 */

import type { KitchenAction, KdsBucket } from './kds-board';

export type Lang = 'en' | 'hi';

type Key =
  | 'appTitle'
  | 'connect'
  | 'connectHint'
  | 'connectAction'
  | 'connecting'
  | 'board'
  | 'inventory'
  | 'alerts'
  | 'laneNew'
  | 'lanePreparing'
  | 'laneReady'
  | 'laneOther'
  | 'showAll'
  | 'focusOpen'
  | 'accept'
  | 'startPrep'
  | 'markReady'
  | 'ready'
  | 'waiting'
  | 'updating'
  | 'updateFailed'
  | 'retry'
  | 'noOrders'
  | 'noOrdersSub'
  | 'queueClear'
  | 'nothingToHandoff'
  | 'noProducts'
  | 'noProductsSub'
  | 'noAlerts'
  | 'noAlertsSub'
  | 'restock'
  | 'available'
  | 'reserved'
  | 'low'
  | 'markAllRead'
  | 'markRead'
  | 'customerNote'
  | 'items'
  | 'orders'
  | 'live'
  | 'reconnecting'
  | 'stale'
  | 'offline'
  | 'updatedAgo'
  | 'orderUpdateFailed'
  | 'signInAgain'
  | 'mute'
  | 'unmute';

const en: Record<Key, string> = {
  appTitle: 'Kitchen',
  connect: 'Connect',
  connectHint: 'Paste the kitchen JWT (pnpm mint-token kitchen)',
  connectAction: 'Connect',
  connecting: 'Connecting…',
  board: 'Board',
  inventory: 'Stock',
  alerts: 'Alerts',
  laneNew: 'New',
  lanePreparing: 'Preparing',
  laneReady: 'Ready',
  laneOther: 'Other',
  showAll: 'Show all',
  focusOpen: 'Focus open',
  accept: 'Accept',
  startPrep: 'Start prep',
  markReady: 'Mark ready',
  ready: 'Ready',
  waiting: 'waiting',
  updating: 'Updating…',
  updateFailed: 'Update failed',
  retry: 'Retry',
  noOrders: 'Kitchen queue is clear',
  noOrdersSub: 'New orders appear here the moment payment confirms.',
  queueClear: 'Queue clear',
  nothingToHandoff: 'Nothing waiting for handoff',
  noProducts: 'No products',
  noProductsSub: 'This store has no catalogue loaded.',
  noAlerts: 'No alerts',
  noAlertsSub: 'Order and delay alerts appear here.',
  restock: 'Restock',
  available: 'avail',
  reserved: 'rsvd',
  low: 'LOW',
  markAllRead: 'Mark all read',
  markRead: 'Mark read',
  customerNote: 'Customer note',
  items: 'items',
  orders: 'orders',
  live: 'Live',
  reconnecting: 'Reconnecting…',
  stale: 'Stale',
  offline: 'Offline',
  updatedAgo: 'updated',
  orderUpdateFailed: 'Order update failed',
  signInAgain: 'Sign in again',
  mute: 'Mute alert',
  unmute: 'Unmute alert',
};

const hi: Record<Key, string> = {
  appTitle: 'किचन',
  connect: 'कनेक्ट',
  connectHint: 'किचन JWT पेस्ट करें (pnpm mint-token kitchen)',
  connectAction: 'कनेक्ट करें',
  connecting: 'कनेक्ट हो रहा है…',
  board: 'बोर्ड',
  inventory: 'स्टॉक',
  alerts: 'अलर्ट',
  laneNew: 'नए',
  lanePreparing: 'तैयारी',
  laneReady: 'तैयार',
  laneOther: 'अन्य',
  showAll: 'सभी दिखाएँ',
  focusOpen: 'खुले दिखाएँ',
  accept: 'स्वीकारें',
  startPrep: 'तैयारी शुरू',
  markReady: 'तैयार करें',
  ready: 'तैयार',
  waiting: 'प्रतीक्षा',
  updating: 'अपडेट हो रहा है…',
  updateFailed: 'अपडेट विफल',
  retry: 'फिर कोशिश करें',
  noOrders: 'किचन कतार खाली है',
  noOrdersSub: 'पेमेंट पक्का होते ही नया ऑर्डर यहाँ दिखेगा।',
  queueClear: 'कतार खाली',
  nothingToHandoff: 'हैंडऑफ़ के लिए कुछ नहीं',
  noProducts: 'कोई उत्पाद नहीं',
  noProductsSub: 'इस स्टोर का कैटलॉग लोड नहीं है।',
  noAlerts: 'कोई अलर्ट नहीं',
  noAlertsSub: 'ऑर्डर और देरी के अलर्ट यहाँ दिखेंगे।',
  restock: 'स्टॉक भरें',
  available: 'उपलब्ध',
  reserved: 'आरक्षित',
  low: 'कम',
  markAllRead: 'सभी पढ़ा हुआ',
  markRead: 'पढ़ा हुआ',
  customerNote: 'ग्राहक नोट',
  items: 'आइटम',
  orders: 'ऑर्डर',
  live: 'लाइव',
  reconnecting: 'दोबारा जुड़ रहा है…',
  stale: 'पुराना',
  offline: 'ऑफ़लाइन',
  updatedAgo: 'अपडेट',
  orderUpdateFailed: 'ऑर्डर अपडेट विफल',
  signInAgain: 'दोबारा साइन इन करें',
  mute: 'अलर्ट बंद',
  unmute: 'अलर्ट चालू',
};

const DICT: Record<Lang, Record<Key, string>> = { en, hi };

export function t(key: Key, lang: Lang = 'en'): string {
  return DICT[lang]?.[key] ?? DICT.en[key] ?? key;
}

/** Primary-action label for a kitchen-owned transition. */
export function actionLabel(action: KitchenAction, lang: Lang = 'en'): string {
  const key: Key = action === 'accept' ? 'accept' : action === 'startPrep' ? 'startPrep' : 'markReady';
  return t(key, lang);
}

/** Lane heading. */
export function laneLabel(bucket: KdsBucket, lang: Lang = 'en'): string {
  const key: Key =
    bucket === 'NEW' ? 'laneNew' : bucket === 'PREPARING' ? 'lanePreparing' : bucket === 'READY' ? 'laneReady' : 'laneOther';
  return t(key, lang);
}
