/**
 * Picker console strings, externalized so layout never bakes in an English
 * width assumption and a new locale is a dictionary edit.
 *
 * Operational copy is short by design (§42): the picker reads while walking.
 */

export type Lang = 'en';

type Key =
  | 'appTitle'
  | 'packerTitle'
  | 'connectHint'
  | 'connectAction'
  | 'refresh'
  | 'retry'
  | 'live'
  | 'updating'
  | 'stale'
  | 'offline'
  | 'unknown'
  | 'updatedAgo'
  | 'queue'
  | 'stock'
  | 'alerts'
  | 'profile'
  | 'toStart'
  | 'picking'
  | 'packed'
  | 'other'
  | 'startPick'
  | 'starting'
  | 'markPacked'
  | 'packing'
  | 'lines'
  | 'line'
  | 'units'
  | 'unit'
  | 'short'
  | 'outOfStock'
  | 'substituted'
  | 'inStock'
  | 'needAttention'
  | 'blockedTitle'
  | 'blockedBody'
  | 'packAnyway'
  | 'substitute'
  | 'noSubstitute'
  | 'noSubstituteSub'
  | 'candidates'
  | 'noCandidates'
  | 'noCandidatesSub'
  | 'apply'
  | 'substitutionImpact'
  | 'orderDetail'
  | 'items'
  | 'stockOnHand'
  | 'need'
  | 'history'
  | 'noEvents'
  | 'noEventsSub'
  | 'emptyQueue'
  | 'emptyQueueSub'
  | 'emptyToStart'
  | 'emptyToStartSub'
  | 'emptyPicking'
  | 'emptyPickingSub'
  | 'emptyPacked'
  | 'emptyPackedSub'
  | 'searchStock'
  | 'allItems'
  | 'lowStock'
  | 'restock'
  | 'noStock'
  | 'noStockSub'
  | 'noSearchResults'
  | 'noSearchResultsSub'
  | 'noAlerts'
  | 'noAlertsSub'
  | 'markAllRead'
  | 'storeLabel'
  | 'role'
  | 'storeId'
  | 'userId'
  | 'totalStock'
  | 'disconnect'
  | 'actionFailed'
  | 'unknownOutcome'
  | 'picked'
  | 'left'
  | 'pickedShort'
  | 'pickedShortHint'
  | 'pickAll'
  | 'pickLocalOnly'
  | 'scanUnavailable'
  | 'scanUnavailableSub'
  | 'locationUnavailable'
  | 'locationUnavailableSub'
  | 'cancel'
  | 'close'
  | 'back';

const en: Record<Key, string> = {
  appTitle: 'Picker',
  packerTitle: 'Packer',
  connectHint: 'Paste a store token (pnpm mint-token picker)',
  connectAction: 'Connect',
  refresh: 'Refresh',
  retry: 'Retry',
  live: 'Live',
  updating: 'Updating…',
  stale: 'Stale',
  offline: 'Offline',
  unknown: 'Unknown',
  updatedAgo: 'updated',
  queue: 'Queue',
  stock: 'Stock',
  alerts: 'Alerts',
  profile: 'Profile',
  toStart: 'To start',
  picking: 'Picking',
  packed: 'Packed',
  other: 'Other',
  startPick: 'Start picking',
  starting: 'Starting…',
  markPacked: 'Mark packed',
  packing: 'Packing…',
  lines: 'lines',
  line: 'line',
  units: 'units',
  unit: 'unit',
  short: 'Short',
  outOfStock: 'Out of stock',
  substituted: 'Substituted',
  inStock: 'In stock',
  needAttention: 'Need attention',
  blockedTitle: 'Cannot pack yet',
  blockedBody: 'Some lines cannot be fulfilled. Substitute them, or pack anyway and the customer will not receive them.',
  packAnyway: 'Pack anyway',
  substitute: 'Substitute',
  noSubstitute: 'No substitute available',
  noSubstituteSub: 'Nothing in this store can replace the item. Escalate to a supervisor.',
  candidates: 'Replacements',
  noCandidates: 'No replacements found',
  noCandidatesSub: 'This store has no matching item in stock.',
  apply: 'Apply',
  substitutionImpact: 'Price change',
  orderDetail: 'Order',
  items: 'Items',
  stockOnHand: 'On hand',
  need: 'Need',
  history: 'History',
  noEvents: 'No history yet',
  noEventsSub: 'This order has no recorded transitions.',
  emptyQueue: 'Queue is clear',
  emptyQueueSub: 'Orders appear here the moment a store accepts them.',
  emptyToStart: 'Nothing waiting to start',
  emptyToStartSub: 'Accepted orders appear here.',
  emptyPicking: 'Nothing being picked',
  emptyPickingSub: 'Orders you start appear here.',
  emptyPacked: 'Nothing packed',
  emptyPackedSub: 'Packed orders wait here for a rider.',
  searchStock: 'Search item or category',
  allItems: 'All',
  lowStock: 'Low',
  restock: 'Restock',
  noStock: 'No items',
  noStockSub: 'This store has no catalogue loaded.',
  noSearchResults: 'Nothing matched',
  noSearchResultsSub: 'Try a different name or category.',
  noAlerts: 'No alerts',
  noAlertsSub: 'Order and stock alerts appear here.',
  markAllRead: 'Mark all read',
  storeLabel: 'Store',
  role: 'Role',
  storeId: 'Store id',
  userId: 'User id',
  totalStock: 'Total stock',
  disconnect: 'Disconnect',
  actionFailed: 'Action failed',
  unknownOutcome: 'Request timed out. Current state is being verified.',
  picked: 'Picked',
  left: 'Left',
  pickedShort: 'Short pick',
  pickedShortHint: 'Fewer on the shelf than the system showed.',
  pickAll: 'All',
  pickLocalOnly: 'Counted on this device',
  scanUnavailable: 'Scanning not available',
  scanUnavailableSub: 'Products carry no barcode in this catalogue, so items are confirmed from the list.',
  locationUnavailable: 'No shelf locations',
  locationUnavailableSub: 'This store does not record aisle or shelf, so pick from the stock list.',
  cancel: 'Cancel',
  close: 'Close',
  back: 'Queue',
};

const DICT: Record<Lang, Record<Key, string>> = { en };

export function t(key: Key, lang: Lang = 'en'): string {
  return DICT[lang]?.[key] ?? DICT.en[key] ?? key;
}

/** Turn a backend SCREAMING_SNAKE enum into readable text. Never invent labels. */
export function humanizeEnum(value: string): string {
  return String(value).replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}
