/**
 * Partner console strings, externalized so layout never bakes in an English
 * width assumption and a new locale is a dictionary edit.
 *
 * Dynamic values (ids, counts, timestamps, backend enums) are data, not
 * strings, and are not translated here.
 */

export type Lang = 'en';

type Key =
  | 'appTitle'
  | 'connect'
  | 'connectHint'
  | 'connectAction'
  | 'storeLabel'
  | 'refresh'
  | 'retry'
  | 'live'
  | 'updating'
  | 'stale'
  | 'offline'
  | 'unknown'
  | 'updatedAgo'
  | 'today'
  | 'orders'
  | 'sales'
  | 'avgOrder'
  | 'active'
  | 'delayed'
  | 'awaitingAcceptance'
  | 'completed'
  | 'actionRequired'
  | 'allClear'
  | 'allClearSub'
  | 'recentOrders'
  | 'viewAll'
  | 'home'
  | 'menu'
  | 'analytics'
  | 'account'
  | 'new'
  | 'completedLane'
  | 'orderRef'
  | 'items'
  | 'status'
  | 'total'
  | 'placed'
  | 'accept'
  | 'accepting'
  | 'completeReturn'
  | 'customerNote'
  | 'noNote'
  | 'modifiers'
  | 'preparation'
  | 'notStarted'
  | 'started'
  | 'handoff'
  | 'rider'
  | 'notAssigned'
  | 'timeline'
  | 'noEvents'
  | 'noEventsSub'
  | 'backToOrders'
  | 'emptyNew'
  | 'emptyNewSub'
  | 'emptyActive'
  | 'emptyActiveSub'
  | 'emptyCompleted'
  | 'emptyCompletedSub'
  | 'emptyOrders'
  | 'emptyOrdersSub'
  | 'searchMenu'
  | 'allItems'
  | 'outOfStock'
  | 'lowStock'
  | 'inStock'
  | 'restock'
  | 'noMenu'
  | 'noMenuSub'
  | 'noSearchResults'
  | 'noSearchResultsSub'
  | 'catalogReadOnly'
  | 'catalogReadOnlySub'
  | 'analyticsTitle'
  | 'analyticsDerived'
  | 'storeFacts'
  | 'storeName'
  | 'location'
  | 'rating'
  | 'noAnalytics'
  | 'noAnalyticsSub'
  | 'accountTitle'
  | 'storeId'
  | 'role'
  | 'userId'
  | 'notifications'
  | 'noNotifications'
  | 'noNotificationsSub'
  | 'support'
  | 'supportHint'
  | 'disconnect'
  | 'actionFailed'
  | 'actionDone'
  | 'unknownOutcome'
  | 'conflict'
  | 'sessionExpired'
  | 'offlineNote'
  | 'cancel'
  | 'selected'
  | 'restockSeveral';

const en: Record<Key, string> = {
  appTitle: 'Partner',
  connect: 'Connect',
  connectHint: 'Paste a store token (pnpm mint-token partner)',
  connectAction: 'Connect',
  storeLabel: 'Store',
  refresh: 'Refresh',
  retry: 'Retry',
  live: 'Live',
  updating: 'Updating…',
  stale: 'Stale',
  offline: 'Offline',
  unknown: 'Unknown',
  updatedAgo: 'updated',
  today: 'Today',
  orders: 'Orders',
  sales: 'Sales',
  avgOrder: 'Avg order',
  active: 'Active',
  delayed: 'Delayed',
  awaitingAcceptance: 'Awaiting acceptance',
  completed: 'Completed',
  actionRequired: 'Action required',
  allClear: 'Everything is running smoothly',
  allClearSub: 'No orders need your attention right now.',
  recentOrders: 'Recent orders',
  viewAll: 'View all',
  home: 'Home',
  menu: 'Menu',
  analytics: 'Analytics',
  account: 'Account',
  new: 'New',
  completedLane: 'Completed',
  orderRef: 'Order',
  items: 'items',
  status: 'Status',
  total: 'Total',
  placed: 'Placed',
  accept: 'Accept order',
  accepting: 'Accepting…',
  completeReturn: 'Complete return',
  customerNote: 'Customer note',
  noNote: 'No note',
  modifiers: 'Modifiers',
  preparation: 'Preparation',
  notStarted: 'Not started',
  started: 'Started',
  handoff: 'Handoff',
  rider: 'Rider',
  notAssigned: 'Not assigned',
  timeline: 'History',
  noEvents: 'No history yet',
  noEventsSub: 'This order has no recorded transitions.',
  backToOrders: 'Orders',
  emptyNew: 'Nothing to accept',
  emptyNewSub: 'New orders appear here the moment a customer pays.',
  emptyActive: 'No orders in progress',
  emptyActiveSub: 'Accepted orders stay here until they are delivered.',
  emptyCompleted: 'Nothing completed yet',
  emptyCompletedSub: 'Delivered and cancelled orders are archived here.',
  emptyOrders: 'No orders yet',
  emptyOrdersSub: 'Incoming orders will appear here.',
  searchMenu: 'Search items or categories',
  allItems: 'All',
  outOfStock: 'Out of stock',
  lowStock: 'Low stock',
  inStock: 'In stock',
  restock: 'Restock',
  noMenu: 'No menu items',
  noMenuSub: 'This store has no catalogue loaded.',
  noSearchResults: 'Nothing matched',
  noSearchResultsSub: 'Try a different name, category or item id.',
  catalogReadOnly: 'Catalogue is read-only here',
  catalogReadOnlySub: 'This console manages stock. Item and price editing is not available in the partner API.',
  analyticsTitle: 'Analytics',
  analyticsDerived: 'Derived from the orders loaded on this device — not a reporting endpoint.',
  storeFacts: 'Store facts',
  storeName: 'Name',
  location: 'Location',
  rating: 'Rating',
  noAnalytics: 'Not enough data yet',
  noAnalyticsSub: 'Analytics appear once orders start flowing.',
  accountTitle: 'Account',
  storeId: 'Store id',
  role: 'Role',
  userId: 'User id',
  notifications: 'Notifications',
  noNotifications: 'No notifications',
  noNotificationsSub: 'Order and store alerts appear here.',
  support: 'Support',
  supportHint: 'Quote the order reference below so support can find it instantly.',
  disconnect: 'Disconnect',
  actionFailed: 'Action failed',
  actionDone: 'Done',
  unknownOutcome: 'Request timed out. Current state is being verified.',
  conflict: 'This order changed while you were looking at it',
  sessionExpired: 'Session expired',
  offlineNote: 'Changes are only confirmed once the connection returns.',
  cancel: 'Cancel',
  selected: 'selected',
  restockSeveral: 'Restock several',
};

const DICT: Record<Lang, Record<Key, string>> = { en };

export function t(key: Key, lang: Lang = 'en'): string {
  return DICT[lang]?.[key] ?? DICT.en[key] ?? key;
}

/** Turn a backend SCREAMING_SNAKE enum into readable text. Never invent labels. */
export function humanizeEnum(value: string): string {
  return String(value).replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}
