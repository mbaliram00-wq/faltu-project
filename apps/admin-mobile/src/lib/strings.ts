/**
 * Admin console strings, externalized so layout never bakes in an English
 * width assumption and a new locale is a dictionary edit, not a code change.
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
  | 'phoneHint'
  | 'sendOtp'
  | 'verifyOtp'
  | 'pasteToken'
  | 'scopeGlobal'
  | 'scopeLabel'
  | 'refresh'
  | 'retry'
  | 'loading'
  | 'live'
  | 'updating'
  | 'stale'
  | 'offline'
  | 'unknown'
  | 'updatedAgo'
  | 'systemHealth'
  | 'critical'
  | 'high'
  | 'medium'
  | 'healthy'
  | 'degraded'
  | 'unavailable'
  | 'noIncidents'
  | 'noIncidentsSub'
  | 'requiresAction'
  | 'noAction'
  | 'noActionSub'
  | 'operations'
  | 'incident'
  | 'incidents'
  | 'open'
  | 'nextAction'
  | 'affected'
  | 'orders'
  | 'dispatch'
  | 'config'
  | 'ops'
  | 'system'
  | 'search'
  | 'searchPlaceholder'
  | 'noResults'
  | 'noResultsSub'
  | 'filterStatus'
  | 'clearFilters'
  | 'all'
  | 'timeline'
  | 'currentState'
  | 'eventHistory'
  | 'noEvents'
  | 'noEventsSub'
  | 'actor'
  | 'transition'
  | 'reason'
  | 'impact'
  | 'confirm'
  | 'cancel'
  | 'close'
  | 'actionFailed'
  | 'actionDone'
  | 'unknownOutcome'
  | 'emptyOrders'
  | 'emptyOrdersSub'
  | 'emptyDispatch'
  | 'emptyDispatchSub'
  | 'emptyReturns'
  | 'emptyReturnsSub'
  | 'emptyPayments'
  | 'emptyPaymentsSub'
  | 'emptyAlerts'
  | 'emptyAlertsSub'
  | 'emptyFlags'
  | 'emptyFlagsSub'
  | 'permissionDenied'
  | 'sessionExpired'
  | 'conflict'
  | 'timeout'
  | 'serviceUnavailable'
  | 'settings'
  | 'mute'
  | 'unmute'
  | 'disconnect'
  | 'compact'
  | 'comfortable'
  | 'density';

const en: Record<Key, string> = {
  appTitle: 'Admin',
  connect: 'Connect',
  connectHint: 'Paste an admin JWT (pnpm mint-token admin)',
  connectAction: 'Connect',
  phoneHint: 'Admin phone. There is no public admin registration.',
  sendOtp: 'Send code',
  verifyOtp: 'Verify',
  pasteToken: 'Paste a token instead',
  scopeGlobal: 'Global',
  scopeLabel: 'Scope',
  refresh: 'Refresh',
  retry: 'Retry',
  loading: 'Loading…',
  live: 'Live',
  updating: 'Updating…',
  stale: 'Stale',
  offline: 'Offline',
  unknown: 'Unknown',
  updatedAgo: 'updated',
  systemHealth: 'System health',
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  healthy: 'Healthy',
  degraded: 'Degraded',
  unavailable: 'Unavailable',
  noIncidents: 'No active incidents',
  noIncidentsSub: 'Every monitored system is reporting normally.',
  requiresAction: 'Requires action',
  noAction: 'Nothing needs you right now',
  noActionSub: 'Queues are clear. New work appears here as it arrives.',
  operations: 'Operations',
  incident: 'incident',
  incidents: 'incidents',
  open: 'Open',
  nextAction: 'Next',
  affected: 'Affected',
  orders: 'Orders',
  dispatch: 'Dispatch',
  config: 'Config',
  ops: 'Queues',
  system: 'System',
  search: 'Search',
  searchPlaceholder: 'Order id, store name…',
  noResults: 'Nothing matched',
  noResultsSub: 'Try a different id, or clear the filters.',
  filterStatus: 'Status',
  clearFilters: 'Clear',
  all: 'All',
  timeline: 'Event timeline',
  currentState: 'Current state',
  eventHistory: 'History',
  noEvents: 'No events recorded',
  noEventsSub: 'This order has no transition history yet.',
  actor: 'Actor',
  transition: 'Transition',
  reason: 'Reason',
  impact: 'Impact',
  confirm: 'Confirm',
  cancel: 'Cancel',
  close: 'Close',
  actionFailed: 'Action failed',
  actionDone: 'Done',
  unknownOutcome: 'Request timed out. Current state is being verified.',
  emptyOrders: 'No orders match',
  emptyOrdersSub: 'Adjust the status filter or clear it to see everything.',
  emptyDispatch: 'Dispatch queue is clear',
  emptyDispatchSub: 'No packed order is waiting for a rider.',
  emptyReturns: 'No returns need review',
  emptyReturnsSub: 'Buyer return requests appear here.',
  emptyPayments: 'No payments loaded',
  emptyPaymentsSub: 'Payment records appear once orders are paid.',
  emptyAlerts: 'No alerts',
  emptyAlertsSub: 'System notifications appear here.',
  emptyFlags: 'No flags loaded',
  emptyFlagsSub: 'Feature flags are fetched on demand.',
  permissionDenied: 'Permission denied',
  sessionExpired: 'Session expired',
  conflict: 'Someone else changed this first',
  timeout: 'The request timed out',
  serviceUnavailable: 'Service unavailable',
  settings: 'Settings',
  mute: 'Mute',
  unmute: 'Unmute',
  disconnect: 'Disconnect',
  compact: 'Compact',
  comfortable: 'Comfortable',
  density: 'Density',
};

const DICT: Record<Lang, Record<Key, string>> = { en };

export function t(key: Key, lang: Lang = 'en'): string {
  return DICT[lang]?.[key] ?? DICT.en[key] ?? key;
}

/** Turn a backend SCREAMING_SNAKE enum into readable text. Never invent labels. */
export function humanizeEnum(value: string): string {
  return String(value).replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}
