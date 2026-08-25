export type SearchMode = 'restaurants' | 'dishes';

export type ScreenId =
  | 'Home'
  | 'Cart'
  | 'Checkout'
  | 'OrderTracking'
  | 'Orders'
  | 'Profile';

export const SCREENS: readonly ScreenId[] = [
  'Home',
  'Cart',
  'Checkout',
  'OrderTracking',
  'Orders',
  'Profile',
] as const;
