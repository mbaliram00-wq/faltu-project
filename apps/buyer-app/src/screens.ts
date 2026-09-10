export type SearchMode = 'restaurants' | 'dishes';

export type ScreenId =
  | 'Home'
  | 'Search'
  | 'Cart'
  | 'Checkout'
  | 'OrderTracking'
  | 'Orders'
  | 'Returns'
  | 'Profile'
  | 'Help'
  | 'Notifications';

export const SCREENS: readonly ScreenId[] = [
  'Home',
  'Search',
  'Cart',
  'Checkout',
  'OrderTracking',
  'Orders',
  'Returns',
  'Profile',
  'Help',
  'Notifications',
] as const;
