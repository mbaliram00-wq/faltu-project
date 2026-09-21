/**
 * Rider app strings, externalized so layout never bakes in an English width
 * assumption and a new locale (Hindi, Bhojpuri) is a dictionary edit.
 *
 * Operational copy is short by design (§34): the rider may be reading this
 * while stationary at a light, not while riding.
 */

export type Lang = 'en';

type Key =
  | 'appTitle'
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
  | 'available'
  | 'notAvailable'
  | 'goOnline'
  | 'goOffline'
  | 'acceptingDeliveries'
  | 'notAccepting'
  | 'offers'
  | 'delivery'
  | 'earnings'
  | 'history'
  | 'profile'
  | 'activeDelivery'
  | 'noActiveDelivery'
  | 'noActiveDeliverySub'
  | 'waitingForOffers'
  | 'waitingForOffersSub'
  | 'accept'
  | 'accepting'
  | 'decline'
  | 'expiresIn'
  | 'expired'
  | 'open'
  | 'closing'
  | 'expiring'
  | 'store'
  | 'customer'
  | 'items'
  | 'lines'
  | 'line'
  | 'units'
  | 'unit'
  | 'orderTotal'
  | 'navigatePickup'
  | 'navigateCustomer'
  | 'arrivedPickup'
  | 'confirmPickup'
  | 'startTransit'
  | 'arrivedCustomer'
  | 'confirmDelivery'
  | 'reportFailed'
  | 'atStore'
  | 'atCustomer'
  | 'goingToStore'
  | 'pickedUp'
  | 'inTransit'
  | 'delivered'
  | 'assigned'
  | 'elapsed'
  | 'timeline'
  | 'location'
  | 'locationLive'
  | 'locationUpdating'
  | 'locationStale'
  | 'locationOff'
  | 'locationDenied'
  | 'locationUnavailable'
  | 'locationIdle'
  | 'enableLocation'
  | 'retryLocation'
  | 'locationWhy'
  | 'navigate'
  | 'noCoords'
  | 'noCoordsSub'
  | 'contact'
  | 'contactUnavailable'
  | 'contactUnavailableSub'
  | 'support'
  | 'supportHint'
  | 'deliveries'
  | 'deliveredCount'
  | 'earningsUnavailable'
  | 'earningsUnavailableSub'
  | 'history'
  | 'noHistory'
  | 'noHistorySub'
  | 'noOffers'
  | 'noOffersSub'
  | 'noAlerts'
  | 'noAlertsSub'
  | 'alerts'
  | 'welfare'
  | 'riderId'
  | 'role'
  | 'vehicle'
  | 'disconnect'
  | 'actionFailed'
  | 'unknownOutcome'
  | 'offlineNote'
  | 'capabilityNote'
  | 'cancel'
  | 'close'
  | 'done'
  | 'failed'
  | 'returned'
  | 'cancelled';

const en: Record<Key, string> = {
  appTitle: 'Rider',
  connectHint: 'Paste a rider token (pnpm mint-token rider)',
  connectAction: 'Connect',
  refresh: 'Refresh',
  retry: 'Retry',
  live: 'Live',
  updating: 'Updating…',
  stale: 'Stale',
  offline: 'Offline',
  unknown: 'Unknown',
  updatedAgo: 'updated',
  available: 'Available',
  notAvailable: 'Offline',
  goOnline: 'Go online',
  goOffline: 'Go offline',
  acceptingDeliveries: 'Accepting deliveries',
  notAccepting: 'Not accepting deliveries',
  offers: 'Offers',
  delivery: 'Delivery',
  earnings: 'Earnings',
  history: 'History',
  profile: 'Profile',
  activeDelivery: 'Active delivery',
  noActiveDelivery: 'No active delivery',
  noActiveDeliverySub: 'Accept an offer to start a delivery.',
  waitingForOffers: 'Waiting for offers',
  waitingForOffersSub: 'New deliveries appear here the moment dispatch sends one.',
  accept: 'Accept',
  accepting: 'Accepting…',
  decline: 'Decline',
  expiresIn: 'expires in',
  expired: 'Expired',
  open: 'Open',
  closing: 'Closing',
  expiring: 'Expiring',
  store: 'Store',
  customer: 'Customer',
  items: 'Items',
  lines: 'lines',
  line: 'line',
  units: 'units',
  unit: 'unit',
  orderTotal: 'Order total',
  navigatePickup: 'Navigate to store',
  navigateCustomer: 'Navigate to customer',
  arrivedPickup: "I'm at the store",
  confirmPickup: 'Confirm pickup',
  startTransit: 'Start delivery',
  arrivedCustomer: "I'm at the customer",
  confirmDelivery: 'Confirm delivery',
  reportFailed: 'Report problem',
  atStore: 'At store',
  atCustomer: 'At customer',
  goingToStore: 'Going to store',
  pickedUp: 'Picked up',
  inTransit: 'In transit',
  delivered: 'Delivered',
  assigned: 'Assigned',
  elapsed: 'elapsed',
  timeline: 'Progress',
  location: 'Location',
  locationLive: 'Location live',
  locationUpdating: 'Locating…',
  locationStale: 'Location stale',
  locationOff: 'Location off',
  locationDenied: 'Location permission denied',
  locationUnavailable: 'No location',
  locationIdle: 'Location idle',
  enableLocation: 'Enable location',
  retryLocation: 'Retry',
  locationWhy: 'Dispatch needs your position to send you nearby deliveries.',
  navigate: 'Navigate',
  noCoords: 'Navigation unavailable',
  noCoordsSub: 'This delivery carries no coordinates, so the app opens a map search for the address instead.',
  contact: 'Contact',
  contactUnavailable: 'Customer contact not available',
  contactUnavailableSub: 'The rider view does not carry a customer phone number. Use support if you cannot reach them.',
  support: 'Support',
  supportHint: 'Quote the order reference so support can find it instantly.',
  deliveries: 'Deliveries',
  deliveredCount: 'Delivered',
  earningsUnavailable: 'Earnings unavailable',
  earningsUnavailableSub: 'The payout API is not exposed to this app, so no rupee figure is shown. Order totals are not rider earnings.',
  noHistory: 'No completed deliveries yet',
  noHistorySub: 'Deliveries you complete appear here.',
  noOffers: 'No offers right now',
  noOffersSub: 'Stay online — dispatch sends offers as stores pack orders.',
  noAlerts: 'No alerts',
  noAlertsSub: 'Dispatch and support messages appear here.',
  alerts: 'Alerts',
  welfare: 'Welfare',
  riderId: 'Rider id',
  role: 'Role',
  vehicle: 'Vehicle',
  disconnect: 'Disconnect',
  actionFailed: 'Action failed',
  unknownOutcome: 'Request timed out. Current state is being verified.',
  offlineNote: 'Changes are only confirmed once the connection returns.',
  capabilityNote: 'This app records the delivery transitions the rider role owns. Pricing, payout and proof-of-delivery live on the server.',
  cancel: 'Cancel',
  close: 'Close',
  done: 'Done',
  failed: 'Failed',
  returned: 'Returned',
  cancelled: 'Cancelled',
};

const DICT: Record<Lang, Record<Key, string>> = { en };

export function t(key: Key, lang: Lang = 'en'): string {
  return DICT[lang]?.[key] ?? DICT.en[key] ?? key;
}

/** Turn a backend SCREAMING_SNAKE enum into readable text. Never invent labels. */
export function humanizeEnum(value: string): string {
  return String(value).replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}
